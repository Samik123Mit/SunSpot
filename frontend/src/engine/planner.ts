import { City, type Horizon, horizonAlt } from './city'
import { sunPosition, atMinute, fmtMin } from './solar'
import { type Wx, wxAt, wxSunny, wxReason } from './weather'

export interface Sample { m: number; geo: boolean; real: boolean; why: string | null; alt: number; az: number }
export interface Win { start: string; end: string; minutes: number; s: number; e: number }

export function timeline(city: City, lat: number, lng: number, dateStr: string, from = 300, to = 1110, step = 5,
  wx: Wx | null = null, horizon: Horizon | null = null, z = 0, terrain = true): Sample[] {
  const out: Sample[] = []
  const inside = city.buildingAt(lng, lat)
  const terr = terrain && city.dem ? city.terrainHorizon(lng, lat, z) : null
  for (let m = from; m <= to; m += step) {
    const { alt, az } = sunPosition(atMinute(dateStr, m), lat, lng)
    let geo = false, why: string | null = null
    if (alt <= 0) why = 'night'
    else if (horizon && horizon.length && alt <= horizonAlt(horizon, az)) why = 'obstacle on your horizon'
    else if (terr && alt <= City.terrainAlt(terr, az)) why = 'behind the hills'
    else {
      const b = city.blocker(lng, lat, alt, az, inside?.id, z)
      if (b) why = `shadow of ${b.b.name || 'a building'}`
      else geo = true
    }
    const row = wxAt(wx, dateStr, m)
    const real = geo && wxSunny(row)
    if (geo && !real) why = wxReason(row)
    out.push({ m, geo, real, why, alt, az })
  }
  return out
}

export function windows(samples: Sample[], key: 'geo' | 'real' = 'real', step = 5): Win[] {
  const res: Win[] = []
  let s = -1, e = -1
  for (const x of samples) {
    if (x[key]) { if (s < 0) s = x.m; e = x.m }
    else if (s >= 0) { res.push(mk(s, e + step)); s = -1 }
  }
  if (s >= 0) res.push(mk(s, e + step))
  return res
  function mk(a: number, b: number): Win { return { start: fmtMin(a), end: fmtMin(b), minutes: b - a, s: a, e: b } }
}

export function dryingScore(samples: Sample[], wx: Wx | null, dateStr: string) {
  const day = samples.filter(s => s.m >= 540 && s.m < 960)
  if (!day.length) return { score: 0, label: 'No daylight', sun: 0, rh: 0, wind: 0 }
  const sun = day.filter(s => s.real).length / day.length
  const rows = day.map(s => wxAt(wx, dateStr, s.m)).filter(Boolean) as NonNullable<ReturnType<typeof wxAt>>[]
  const rh = rows.length ? rows.reduce((a, r) => a + r.rh, 0) / rows.length : 75
  const wind = rows.length ? rows.reduce((a, r) => a + r.wind, 0) / rows.length : 5
  const score = Math.round(60 * sun + 25 * Math.max(0, Math.min(1, (95 - rh) / 55)) + 15 * Math.min(1, wind / 15))
  return { score, label: score >= 70 ? 'Great' : score >= 45 ? 'Okay' : 'Poor', sun, rh: Math.round(rh), wind: Math.round(wind) }
}

export function lostBy(samples: Sample[], step = 5) {
  const o: Record<string, number> = {}
  for (const s of samples) if (s.why && s.why !== 'night' && !s.real) o[s.why] = (o[s.why] || 0) + step
  return Object.entries(o).sort((a, b) => b[1] - a[1])
}

export function distM(lat1: number, lng1: number, lat2: number, lng2: number) {
  const R = 6371000, p1 = lat1 * Math.PI / 180, p2 = lat2 * Math.PI / 180
  const a = Math.sin((p2 - p1) / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin((lng2 - lng1) * Math.PI / 360) ** 2
  return 2 * R * Math.asin(Math.sqrt(a))
}

export interface Spot { id: string; name: string; lat: number; lng: number; kind?: string; near?: string; horizon?: Horizon; z?: number; floor?: number; facing?: string }
export function rankSpots(city: City, spots: Spot[], lat: number, lng: number, dateStr: string, from: number, to: number,
  wx: Wx | null, maxWalk = 15, limit = 5) {
  const out = []
  for (const sp of spots) {
    if (city.buildingAt(sp.lng, sp.lat)) continue
    const walk = distM(lat, lng, sp.lat, sp.lng) * 1.3 / 75
    if (walk > maxWalk) continue
    const s = timeline(city, sp.lat, sp.lng, dateStr, from, to - 10, 10, wx, sp.horizon ?? null, sp.z ?? 0)
    const sunMin = s.filter(x => x.real).length * 10
    if (!sunMin) continue
    out.push({ ...sp, walk: Math.round(walk * 10) / 10, sunMin, windows: windows(s, 'real', 10), score: sunMin - 2 * walk })
  }
  return out.sort((a, b) => b.score - a.score).slice(0, limit)
}
