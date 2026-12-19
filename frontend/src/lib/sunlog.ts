// Personal sunlight log ("Strava for winter sun"). Minutes in direct sun are verified by the shadow engine + weather,
// intensity comes from the forecast's direct normal irradiance (DNI) and UV index. Wellness awareness only, not medical advice.
import { City } from '../engine/city'
import { sunPosition, istDateStr, atMinute, minutesOfDayIST } from '../engine/solar'
import { type Wx, wxAt, SUNSHINE_DNI } from '../engine/weather'
import { load, save } from './storage'

export interface SunSession {
  id: string; date: string; start: string; end: string; place: string; lat: number; lng: number
  directMin: number; outdoorMin: number; energyWh: number; uvMin: number; source: 'live' | 'manual'
}
export interface LiveSession { id: string; start: string; last: string; place: string; directMin: number; outdoorMin: number; energyWh: number; uvMin: number; lat: number; lng: number }

export const getSessions = () => load<SunSession[]>('sunlog', [])
export const saveSessions = (s: SunSession[]) => save('sunlog', s)
export const getGoal = () => load<number>('sungoal', 20)
export const setGoal = (g: number) => save('sungoal', g)
export const getLive = () => load<LiveSession | null>('sunlive', null)
export const setLive = (l: LiveSession | null) => save('sunlive', l)

/** is this exact place in direct sun at time t, and how strong is it? */
export function sunAt(city: City, wx: Wx | null, lat: number, lng: number, t: Date, z = 0) {
  const { alt, az } = sunPosition(t, lat, lng)
  const d = istDateStr(t), m = minutesOfDayIST(t)
  const row = wxAt(wx, d, m)
  const geo = alt > 0 && city.inSun(lng, lat, alt, az, null, z)
  const dni = row?.dni ?? (alt > 0 ? 600 * Math.sin(alt * Math.PI / 180) : 0)
  const direct = geo && (row ? dni >= SUNSHINE_DNI : true)
  return { direct, dni: direct ? dni : 0, uv: row?.uv ?? 0, alt }
}

/** advance a live session to now (handles the phone sleeping: attributes the gap, capped at 10 min) */
export function tick(live: LiveSession, city: City, wx: Wx | null, lat: number, lng: number, now = new Date()): LiveSession {
  const dt = Math.min(10, Math.max(0, (now.getTime() - new Date(live.last).getTime()) / 60000))
  if (dt < 0.05) return live
  const s = sunAt(city, wx, lat, lng, now)
  return { ...live, last: now.toISOString(), lat, lng, outdoorMin: live.outdoorMin + dt,
    directMin: live.directMin + (s.direct ? dt : 0), energyWh: live.energyWh + s.dni * dt / 60, uvMin: live.uvMin + (s.direct ? s.uv * dt : 0) }
}

export function finish(live: LiveSession): SunSession {
  return { id: live.id, date: istDateStr(new Date(live.start)), start: live.start, end: live.last, place: live.place, lat: live.lat, lng: live.lng,
    directMin: Math.round(live.directMin), outdoorMin: Math.round(live.outdoorMin), energyWh: Math.round(live.energyWh), uvMin: Math.round(live.uvMin), source: 'live' }
}

/** manual entry: "I was outside 10:30-11:15 at <place>" -> verified with the model, minute by minute */
export function manualSession(city: City, wx: Wx | null, date: string, fromMin: number, toMin: number, place: string, lat: number, lng: number, z = 0): SunSession {
  let direct = 0, energy = 0, uvm = 0
  for (let m = fromMin; m < toMin; m += 1) {
    const s = sunAt(city, wx, lat, lng, atMinute(date, m), z)
    if (s.direct) { direct += 1; energy += s.dni / 60; uvm += s.uv }
  }
  return { id: 'm' + Date.now(), date, start: atMinute(date, fromMin).toISOString(), end: atMinute(date, toMin).toISOString(), place, lat, lng,
    directMin: direct, outdoorMin: toMin - fromMin, energyWh: Math.round(energy), uvMin: Math.round(uvm), source: 'manual' }
}

export function dayTotals(sessions: SunSession[], date: string) {
  const d = sessions.filter(s => s.date === date)
  return { directMin: d.reduce((a, s) => a + s.directMin, 0), outdoorMin: d.reduce((a, s) => a + s.outdoorMin, 0),
    energyWh: d.reduce((a, s) => a + s.energyWh, 0), uvMin: d.reduce((a, s) => a + s.uvMin, 0), n: d.length }
}

export function lastDays(sessions: SunSession[], n = 7) {
  const out: { date: string; label: string; directMin: number }[] = []
  for (let i = n - 1; i >= 0; i--) {
    const t = new Date(Date.now() - i * 86400000)
    const d = istDateStr(t)
    out.push({ date: d, label: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][new Date(d + 'T12:00:00Z').getUTCDay()], directMin: dayTotals(sessions, d).directMin })
  }
  return out
}

export function streak(sessions: SunSession[], goal: number) {
  let n = 0
  for (let i = 0; i < 365; i++) {
    const d = istDateStr(new Date(Date.now() - i * 86400000))
    const ok = dayTotals(sessions, d).directMin >= goal
    if (ok) n++
    else if (i > 0) break // today not done yet doesn't break the streak
  }
  return n
}
