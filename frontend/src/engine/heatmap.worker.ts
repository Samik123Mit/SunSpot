import { City } from './city'
import { sunHoursGrid } from './heatmap'

self.onmessage = (e: MessageEvent) => {
  const { geojson, overrides, date } = e.data
  const city = new City(geojson, overrides)
  const grid = sunHoursGrid(city, date, 15, 10, f => (self as any).postMessage({ progress: f }))
  ;(self as any).postMessage({ grid })
}
