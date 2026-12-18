// Open-Meteo (free, no key). Direct sunshine = direct normal irradiance >= 120 W/m2 (WMO definition).
export interface WxRow { dni: number; cloud: number; vis: number; temp: number; rh: number; wind: number; uv: number }
export type Wx = Record<string, WxRow> & { __offsetMin?: number } // key "YYYY-MM-DDTHH:00" (area local time)
export const SUNSHINE_DNI = 120

let cache: { key: string; at: number; data: Wx } | null = null

export async function fetchWeather(lat: number, lng: number): Promise<Wx | null> {
  const key = `${lat.toFixed(2)},${lng.toFixed(2)}`
  if (cache && cache.key === key && Date.now() - cache.at < 30 * 60000) return cache.data
  const vars = 'direct_normal_irradiance,cloud_cover,visibility,temperature_2m,relative_humidity_2m,wind_speed_10m,uv_index'
  try {
    const r = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}&hourly=${vars}&timezone=auto&forecast_days=3&past_days=1`)
    const j = await r.json()
    const h = j.hourly
    const data: Wx = {}
    data.__offsetMin = Math.round((j.utc_offset_seconds ?? 19800) / 60)
    h.time.forEach((t: string, i: number) => {
      data[t] = { dni: h.direct_normal_irradiance[i], cloud: h.cloud_cover[i], vis: h.visibility[i], temp: h.temperature_2m[i],
        rh: h.relative_humidity_2m[i], wind: h.wind_speed_10m[i], uv: h.uv_index[i] }
    })
    cache = { key, at: Date.now(), data }
    return data
  } catch {
    return null
  }
}

/** weather row covering minute-of-day m (IST) on date: radiation is the mean of the preceding hour */
export function wxAt(wx: Wx | null, dateStr: string, minute: number): WxRow | null {
  if (!wx) return null
  const hr = Math.min(23, Math.floor(minute / 60) + 1)
  const r = wx[`${dateStr}T${String(hr).padStart(2, '0')}:00`]
  return r && typeof r === 'object' ? r : null
}
export const wxSunny = (r: WxRow | null) => !r || r.dni == null || r.dni >= SUNSHINE_DNI
export function wxReason(r: WxRow | null) {
  if (!r) return 'no forecast'
  if (r.vis != null && r.vis < 1000) return 'fog'
  if (r.cloud > 70) return 'cloud'
  return 'haze'
}
