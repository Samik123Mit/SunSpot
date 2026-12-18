// Sun-hours grid for one day (geometric sun). Used by the web worker and as fallback when the
// nightly Lambda heat map isn't available.
import { City } from './city'
import { sunPosition, atMinute } from './solar'

export interface Grid { date: string; nx: number; ny: number; bounds: [number, number, number, number]; hours: number[] }

export function sunHoursGrid(city: City, dateStr: string, cell = 15, step = 10, onProgress?: (f: number) => void): Grid {
  const xs = city.buildings.flatMap(b => b.ring.map(r => r[0])), ys = city.buildings.flatMap(b => b.ring.map(r => r[1]))
  const pad = 120
  const x0 = Math.min(...xs) - pad, x1 = Math.max(...xs) + pad, y0 = Math.min(...ys) - pad, y1 = Math.max(...ys) + pad
  const nx = Math.floor((x1 - x0) / cell), ny = Math.floor((y1 - y0) / cell)
  const N = nx * ny
  const PX = new Float64Array(N), PY = new Float64Array(N)
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { PX[j * nx + i] = x0 + (i + 0.5) * cell; PY[j * nx + i] = y1 - (j + 0.5) * cell }
  const inside = new Uint8Array(N)
  for (let k = 0; k < N; k++) for (const b of city.buildings) {
    if (Math.hypot(PX[k] - b.cx, PY[k] - b.cy) <= b.r && City.inside(PX[k], PY[k], b.ring)) { inside[k] = 1; break }
  }
  const minutes = new Float32Array(N)
  const steps: number[] = []
  for (let m = 300; m <= 1110; m += step) steps.push(m)
  steps.forEach((m, si) => {
    const { alt, az } = sunPosition(atMinute(dateStr, m), city.lat0, city.lon0)
    if (alt > 0.5) {
      const ux = Math.sin(az * Math.PI / 180), uy = Math.cos(az * Math.PI / 180), tanAlt = Math.tan(alt * Math.PI / 180)
      for (let k = 0; k < N; k++) {
        if (inside[k]) continue
        let lit = true
        for (const b of city.buildings) {
          const dx = b.cx - PX[k], dy = b.cy - PY[k]
          const along = dx * ux + dy * uy
          if (along < -b.r || along > b.height / tanAlt + b.r) continue
          if (Math.abs(dx * uy - dy * ux) > b.r) continue
          const t = City.firstHit(PX[k], PY[k], ux, uy, b.ring)
          if (t < Infinity && t * tanAlt < b.height) { lit = false; break }
        }
        if (lit) minutes[k] += step
      }
    }
    onProgress?.((si + 1) / steps.length)
  })
  const sw = city.toLonLat(x0, y0), ne = city.toLonLat(x0 + nx * cell, y1)
  return { date: dateStr, nx, ny, bounds: [sw[0], sw[1], ne[0], ne[1]],
    hours: Array.from(minutes, (v, k) => inside[k] ? -1 : Math.round(v / 6) / 10) }
}

/** paint grid to a canvas: deep blue (0 h) -> amber -> bright yellow (max h) */
export function paintGrid(g: Grid, canvas: HTMLCanvasElement) {
  canvas.width = g.nx; canvas.height = g.ny
  const ctx = canvas.getContext('2d')!
  const img = ctx.createImageData(g.nx, g.ny)
  const max = Math.max(...g.hours, 1)
  const stops: [number, [number, number, number]][] = [[0, [30, 41, 99]], [0.35, [99, 102, 241]], [0.6, [236, 72, 153]], [0.8, [249, 115, 22]], [1, [253, 224, 71]]]
  g.hours.forEach((h, k) => {
    const o = k * 4
    if (h < 0) { img.data[o + 3] = 0; return }
    const f = h / max
    let c = stops[stops.length - 1][1]
    for (let i = 1; i < stops.length; i++) if (f <= stops[i][0]) {
      const [f0, c0] = stops[i - 1], [f1, c1] = stops[i], u = (f - f0) / (f1 - f0)
      c = [0, 1, 2].map(j => c0[j] + (c1[j] - c0[j]) * u) as [number, number, number]; break
    }
    img.data[o] = c[0]; img.data[o + 1] = c[1]; img.data[o + 2] = c[2]; img.data[o + 3] = 200
  })
  ctx.putImageData(img, 0, 0)
  return max
}
