// "Explore anywhere": load buildings (OpenStreetMap via Overpass), open spaces and terrain (Open-Meteo elevation)
// for any place on Earth, in the browser. Cached in localStorage per area.
import type { Dem } from '../engine/city'
import type { Spot } from '../engine/planner'
import { load, save } from './storage'

export interface Area {
  id: string; name: string; center: [number, number]; bbox: [number, number, number, number]
  geojson: any; spots: Spot[]; dem: Dem | null; validated?: boolean; stats?: { buildings: number; tagged: number }
}

const OVERPASS = ['https://overpass-api.de/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter', 'https://overpass.kumi.systems/api/interpreter']
const LEVEL_M = 3.2
const TYPE_LEVELS: Record<string, number> = {
  house: 2, detached: 2, semidetached_house: 2, terrace: 2, bungalow: 1, hut: 1, shed: 1, garage: 1, garages: 1, roof: 1, kiosk: 1,
  apartments: 5, residential: 3, dormitory: 4, hotel: 5, office: 5, commercial: 3, retail: 2, school: 3, university: 4, college: 4,
  hospital: 4, church: 2, temple: 2, mosque: 2, industrial: 2, warehouse: 2, yes: 2,
}

async function overpass(q: string, onProgress?: (s: string) => void) {
  let last = ''
  for (const u of OVERPASS) {
    try {
      onProgress?.(`Loading buildings from OpenStreetMap (${new URL(u).host})…`)
      const r = await fetch(u, { method: 'POST', body: 'data=' + encodeURIComponent(q) })
      const t = await r.text()
      if (t.trim().startsWith('{')) return JSON.parse(t)
      last = t.slice(0, 120)
    } catch (e) { last = String(e) }
  }
  throw new Error('OpenStreetMap servers are busy. Try again in a minute. ' + last)
}

function heightOf(tags: Record<string, string>) {
  const h = parseFloat((tags.height || '').replace('m', ''))
  if (h > 0) return { h: Math.round(h * 10) / 10, src: 'osm_height' }
  const lv = parseFloat(tags['building:levels'] || '')
  if (lv > 0) return { h: Math.round((lv * LEVEL_M + 1.5) * 10) / 10, src: 'osm_levels' }
  return { h: Math.round(((TYPE_LEVELS[tags.building] ?? 2) * LEVEL_M + 1.5) * 10) / 10, src: 'estimated' }
}

export async function loadDem(lat: number, lng: number, onProgress?: (s: string) => void): Promise<Dem | null> {
  const step = 0.004, half = 0.06
  const lat0 = +(lat - half).toFixed(4), lon0 = +(lng - half).toFixed(4)
  const n = Math.round(2 * half / step) + 1
  const pts: [number, number][] = []
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) pts.push([+(lat0 + j * step).toFixed(4), +(lon0 + i * step).toFixed(4)])
  const elev: (number | null)[] = new Array(pts.length).fill(null)
  for (let k = 0; k < pts.length; k += 100) {
    onProgress?.(`Loading terrain ${Math.round(k / pts.length * 100)}%…`)
    const ch = pts.slice(k, k + 100)
    for (let t = 0; t < 4; t++) {
      try {
        const r = await fetch(`https://api.open-meteo.com/v1/elevation?latitude=${ch.map(p => p[0]).join(',')}&longitude=${ch.map(p => p[1]).join(',')}`)
        const j = await r.json()
        if (j.elevation) { j.elevation.forEach((v: number, i: number) => { elev[k + i] = Math.round(v) }); break }
      } catch { /* retry */ }
      await new Promise(r => setTimeout(r, 1500 * (t + 1)))
    }
  }
  if (elev.filter(v => v == null).length > pts.length * 0.2) return null
  return { lat0, lon0, step, nx: n, ny: n, elev }
}

/** Load ~1.4 km x 1.4 km of buildings + parks around a point (radius in metres). */
export async function loadArea(name: string, lat: number, lng: number, onProgress?: (s: string) => void, radius = 700): Promise<Area> {
  const id = `${lat.toFixed(3)},${lng.toFixed(3)}`
  const cached = load<Area | null>('area.' + id, null)
  if (cached) return cached
  const dLat = radius / 110540, dLng = radius / (111320 * Math.cos(lat * Math.PI / 180))
  const s = lat - dLat, w = lng - dLng, n = lat + dLat, e = lng + dLng
  const q = `[out:json][timeout:60];(way["building"](${s},${w},${n},${e}););out tags geom 4000;` +
    `(way["leisure"~"park|garden|pitch|playground|common"]["name"](${s},${w},${n},${e});way["landuse"~"grass|recreation_ground|village_green"](${s},${w},${n},${e});way["natural"="water"]["name"](${s},${w},${n},${e}););out tags center 120;`
  const j = await overpass(q, onProgress)
  const feats: any[] = []
  const spots: Spot[] = []
  let tagged = 0
  for (const el of j.elements) {
    const t = el.tags || {}
    if (t.building && el.geometry?.length >= 4) {
      const ring = el.geometry.map((p: any) => [+p.lon.toFixed(7), +p.lat.toFixed(7)])
      if (ring[0][0] !== ring[ring.length - 1][0] || ring[0][1] !== ring[ring.length - 1][1]) ring.push(ring[0])
      const { h, src } = heightOf(t)
      if (src !== 'estimated') tagged++
      feats.push({ type: 'Feature', id: 'w' + el.id, properties: { id: 'w' + el.id, name: t.name || '', type: t.building, height: h, height_source: src }, geometry: { type: 'Polygon', coordinates: [ring] } })
    } else if (el.center) {
      const label = t.name || (t.leisure ? t.leisure.replace('_', ' ') : t.landuse ? 'Open green' : 'Open space')
      if (t.natural === 'water') spots.push({ id: 'p' + el.id, name: `${label}, bank`, lat: el.center.lat, lng: el.center.lon, kind: 'open', near: label })
      else spots.push({ id: 'p' + el.id, name: label.charAt(0).toUpperCase() + label.slice(1), lat: el.center.lat, lng: el.center.lon, kind: 'open', near: label })
    }
  }
  if (!feats.length) throw new Error('No buildings mapped here on OpenStreetMap yet. Try a nearby city centre, or use Scan (works anywhere).')
  onProgress?.(`${feats.length} buildings loaded. Loading terrain…`)
  const dem = await loadDem(lat, lng, onProgress)
  const area: Area = { id, name, center: [lng, lat], bbox: [w, s, e, n], geojson: { type: 'FeatureCollection', features: feats }, spots, dem, stats: { buildings: feats.length, tagged } }
  try { save('area.' + id, area) } catch { /* quota */ }
  return area
}

export async function geocode(q: string): Promise<{ name: string; lat: number; lng: number }[]> {
  const r = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=5&q=${encodeURIComponent(q)}`, { headers: { 'Accept-Language': 'en' } })
  const j = await r.json()
  return j.map((x: any) => ({ name: x.display_name.split(',').slice(0, 3).join(','), lat: +x.lat, lng: +x.lon }))
}

export const FEATURED = [
  { name: 'New Delhi, Connaught Place', lat: 28.6315, lng: 77.2167, why: 'fog + smog winters' },
  { name: 'Mumbai, Bandra West', lat: 19.0596, lng: 72.8295, why: 'dense towers' },
  { name: 'Bengaluru, Koramangala', lat: 12.9352, lng: 77.6245, why: 'apartment blocks' },
  { name: 'Shimla, Mall Road', lat: 31.1048, lng: 77.1734, why: 'hills + snow' },
  { name: 'London, Soho', lat: 51.5136, lng: -0.1365, why: '8-hour winter days' },
  { name: 'Toronto, Downtown', lat: 43.6487, lng: -79.3817, why: 'deep winter, tall shadows' },
]
