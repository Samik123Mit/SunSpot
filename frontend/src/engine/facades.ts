// "Which side and floor of this building gets winter sun?" for any building: balcony points 1.5 m outside each facade.
import { City, type Building } from './city'
import { timeline, windows } from './planner'
import type { Wx } from './weather'

export const SIDES: [string, number][] = [['North', 0], ['East', 90], ['South', 180], ['West', 270]]

export function facadePoint(city: City, b: Building, bearing: number) {
  const ux = Math.sin(bearing * Math.PI / 180), uy = Math.cos(bearing * Math.PI / 180)
  let t = 0
  while (City.inside(b.cx + ux * t, b.cy + uy * t, b.ring) && t < 600) t += 0.5
  if (t === 0) { // centroid outside a concave footprint: march from the far side instead
    t = b.r
    while (t > 0 && !City.inside(b.cx + ux * t, b.cy + uy * t, b.ring)) t -= 0.5
    t += 0.5
  }
  const [lng, lat] = city.toLonLat(b.cx + ux * (t + 1.5), b.cy + uy * (t + 1.5))
  return { lat, lng }
}

export function floorsOf(b: Building) {
  const levels = Math.max(1, Math.round((b.height - 1.5) / 3.2))
  return levels <= 4 ? Array.from({ length: levels }, (_, i) => i + 1) : [1, Math.round(levels / 2), levels]
}

export function facadeTable(city: City, b: Building, date: string, wx: Wx | null) {
  const floors = floorsOf(b)
  const rows = SIDES.map(([side, brg]) => {
    const p = facadePoint(city, b, brg)
    const cells = floors.map(f => {
      const z = f * 3.2 + 1.2
      const tl = timeline(city, p.lat, p.lng, date, 300, 1110, 10, wx, null, z)
      const w = windows(tl, 'real', 10)
      return { floor: f, minutes: w.reduce((a, x) => a + x.minutes, 0), windows: w }
    })
    return { side, ...p, cells }
  })
  const all = rows.flatMap(r => r.cells.map(c => ({ side: r.side, ...c })))
  const best = all.reduce((a, c) => (c.minutes > a.minutes ? c : a), all[0])
  return { floors, rows, best }
}
