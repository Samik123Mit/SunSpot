// 2.5D shadow engine (mirror of backend/engine/sunspot/shadow.py + correction.py)
import { sunPosition } from './solar'

export type LngLat = [number, number]
export interface Building {
  id: string; name: string; type: string; height: number; baseHeight: number; heightSource: string
  ring: [number, number][]; lonlat: LngLat[]; cx: number; cy: number; r: number
}
export type Horizon = [number, number][] // [azimuth, altitude] obstacle tops
const M_LAT = 110540

export class City {
  buildings: Building[] = []
  lat0: number; lon0: number; mLon: number
  constructor(geojson: any, overrides: Record<string, number> = {}) {
    const feats = geojson.features as any[]
    const all = feats.flatMap(f => f.geometry.coordinates[0] as LngLat[])
    const lats = all.map(c => c[1]); const lons = all.map(c => c[0])
    this.lat0 = (Math.min(...lats) + Math.max(...lats)) / 2
    this.lon0 = (Math.min(...lons) + Math.max(...lons)) / 2
    this.mLon = 111320 * Math.cos(this.lat0 * Math.PI / 180)
    for (const f of feats) {
      const p = f.properties
      const lonlat = f.geometry.coordinates[0] as LngLat[]
      const ring = lonlat.map(([lo, la]) => this.toXY(lo, la))
      const xs = ring.map(r => r[0]); const ys = ring.map(r => r[1])
      const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2
      const r = Math.max(...ring.map(([x, y]) => Math.hypot(x - cx, y - cy)))
      this.buildings.push({ id: p.id, name: p.name || '', type: p.type, height: overrides[p.id] ?? p.height, baseHeight: p.height,
        heightSource: p.height_source, ring, lonlat, cx, cy, r })
    }
  }
  toXY(lon: number, lat: number): [number, number] { return [(lon - this.lon0) * this.mLon, (lat - this.lat0) * M_LAT] }
  toLonLat(x: number, y: number): LngLat { return [this.lon0 + x / this.mLon, this.lat0 + y / M_LAT] }
  byId(id: string) { return this.buildings.find(b => b.id === id) }

  static inside(x: number, y: number, ring: [number, number][]) {
    let ins = false
    for (let i = 0; i < ring.length - 1; i++) {
      const [x1, y1] = ring[i], [x2, y2] = ring[i + 1]
      if ((y1 > y) !== (y2 > y) && x < (x2 - x1) * (y - y1) / (y2 - y1) + x1) ins = !ins
    }
    return ins
  }
  buildingAt(lon: number, lat: number) {
    const [x, y] = this.toXY(lon, lat)
    return this.buildings.find(b => Math.hypot(x - b.cx, y - b.cy) <= b.r && City.inside(x, y, b.ring))
  }
  static firstHit(px: number, py: number, ux: number, uy: number, ring: [number, number][]) {
    let best = Infinity
    for (let i = 0; i < ring.length - 1; i++) {
      const [ax, ay] = ring[i], [bx, by] = ring[i + 1]
      const ex = bx - ax, ey = by - ay
      const den = ux * ey - uy * ex
      if (Math.abs(den) < 1e-12) continue
      const wx = ax - px, wy = ay - py
      const t = (wx * ey - wy * ex) / den
      const s = (wx * uy - wy * ux) / den
      if (t > 1e-6 && s >= 0 && s <= 1 && t < best) best = t
    }
    return best
  }
  /** first building blocking the sun from this point, if any */
  blocker(lon: number, lat: number, alt: number, az: number, skipId?: string): { b: Building; t: number } | null {
    const [x, y] = this.toXY(lon, lat)
    const ux = Math.sin(az * Math.PI / 180), uy = Math.cos(az * Math.PI / 180)
    const tanAlt = Math.tan(alt * Math.PI / 180)
    let hit: { b: Building; t: number } | null = null
    for (const b of this.buildings) {
      if (b.id === skipId) continue
      const dx = b.cx - x, dy = b.cy - y
      const along = dx * ux + dy * uy
      if (along < -b.r) continue
      if (Math.abs(dx * uy - dy * ux) > b.r) continue
      if (Math.max(0, along - b.r) * tanAlt >= b.height) continue
      const t = City.firstHit(x, y, ux, uy, b.ring)
      if (t < Infinity && t * tanAlt < b.height && (!hit || t < hit.t)) hit = { b, t }
    }
    return hit
  }
  inSun(lon: number, lat: number, alt: number, az: number, horizon?: Horizon | null) {
    if (alt <= 0) return false
    if (horizon && horizon.length && alt <= horizonAlt(horizon, az)) return false
    const inside = this.buildingAt(lon, lat)
    return this.blocker(lon, lat, alt, az, inside?.id) === null
  }
  /** shadow geometry in local metres: per-building translated footprint + edge sweep quads */
  shadowShapes(alt: number, az: number) {
    if (alt <= 0) return []
    const L = 1 / Math.tan(alt * Math.PI / 180)
    const sx = -Math.sin(az * Math.PI / 180) * L, sy = -Math.cos(az * Math.PI / 180) * L
    const out: [number, number][][] = []
    for (const b of this.buildings) {
      const dx = sx * b.height, dy = sy * b.height
      out.push(b.ring.map(([x, y]) => [x + dx, y + dy]))
      for (let i = 0; i < b.ring.length - 1; i++) {
        const [ax, ay] = b.ring[i], [bx, by] = b.ring[i + 1]
        out.push([[ax, ay], [bx, by], [bx + dx, by + dy], [ax + dx, ay + dy]])
      }
    }
    return out
  }
  toGeoJSON() {
    return { type: 'FeatureCollection', features: this.buildings.map(b => ({ type: 'Feature', id: b.id,
      properties: { id: b.id, name: b.name, height: b.height, changed: Math.abs(b.height - b.baseHeight) > 0.05 ? 1 : 0, source: b.heightSource },
      geometry: { type: 'Polygon', coordinates: [b.lonlat] } })) }
  }
}

export function horizonAlt(h: Horizon, az: number) {
  if (!h.length) return 0
  const pts = [...h].map(([a, v]) => [((a % 360) + 360) % 360, v] as [number, number]).sort((p, q) => p[0] - q[0])
  az = ((az % 360) + 360) % 360
  if (pts.length === 1) return Math.abs(((az - pts[0][0] + 540) % 360) - 180) < 15 ? pts[0][1] : 0
  for (let i = 0; i < pts.length; i++) {
    const [a1, h1] = pts[i], [a2, h2] = pts[(i + 1) % pts.length]
    const span = ((a2 - a1) % 360 + 360) % 360 || 360
    const off = ((az - a1) % 360 + 360) % 360
    if (off <= span) return span > 120 ? 0 : h1 + (h2 - h1) * off / span
  }
  return 0
}

// ---------- self-correction (mirror of correction.py) ----------
export interface Correction {
  predicted: 'sunny' | 'shady'; observed: 'sunny' | 'shady'; agree: boolean; alt: number; az: number
  change: null | { type: 'height'; buildingId: string; building: string; oldHeight: number; newHeight: number } | { type: 'unmodelled'; note: string }
}
export function applyReport(city: City, lon: number, lat: number, when: Date, observed: 'sunny' | 'shady'): Correction {
  const { alt, az } = sunPosition(when, lat, lon)
  const inside = city.buildingAt(lon, lat)
  const predSun = alt > 0 && city.blocker(lon, lat, alt, az, inside?.id) === null
  const res: Correction = { predicted: predSun ? 'sunny' : 'shady', observed, agree: predSun === (observed === 'sunny'), alt, az, change: null }
  if (res.agree || alt <= 0) return res
  const tanAlt = Math.tan(alt * Math.PI / 180)
  let b: Building | undefined, target = 0
  if (observed === 'sunny') {
    const hit = city.blocker(lon, lat, alt, az, inside?.id)!
    b = hit.b; target = Math.max(3, b.height * 0.5, hit.t * tanAlt - 1)
  } else {
    const [x, y] = city.toXY(lon, lat)
    const ux = Math.sin(az * Math.PI / 180), uy = Math.cos(az * Math.PI / 180)
    const crossings = city.buildings.filter(c => c.id !== inside?.id)
      .map(c => ({ c, t: City.firstHit(x, y, ux, uy, c.ring) })).filter(h => h.t < 600).sort((p, q) => p.t - q.t)
    for (const { c, t } of crossings) {
      const need = t * tanAlt + 1
      if (need <= c.height * 1.8 + 6) { b = c; target = Math.min(120, need); break }
    }
    if (!b) {
      res.change = { type: 'unmodelled', note: 'No mapped building can plausibly cast this shade: likely a tree, hill or new structure. Scan this spot to record its horizon.' }
      return res
    }
  }
  const old = b.height
  const lr = b.heightSource === 'estimated' ? 1 : 0.5
  b.height = Math.round(Math.max(3, Math.min(120, old + lr * (target - old))) * 10) / 10
  res.change = { type: 'height', buildingId: b.id, building: b.name || 'Unnamed building', oldHeight: old, newHeight: b.height }
  return res
}
