// Solar position (SunCalc algorithm, identical to backend/engine/sunspot/solar.py).
const RAD = Math.PI / 180
const DAY_MS = 86400000
const J1970 = 2440588
const J2000 = 2451545
const E = RAD * 23.4397

const toDays = (d: Date) => d.getTime() / DAY_MS - 0.5 + J1970 - J2000

function sunCoords(d: number) {
  const m = RAD * (357.5291 + 0.98560028 * d)
  const c = RAD * (1.9148 * Math.sin(m) + 0.02 * Math.sin(2 * m) + 0.0003 * Math.sin(3 * m))
  const l = m + c + RAD * 102.9372 + Math.PI
  return { dec: Math.asin(Math.sin(E) * Math.sin(l)), ra: Math.atan2(Math.sin(l) * Math.cos(E), Math.cos(l)) }
}

/** altitude (deg above horizon) and azimuth (deg clockwise from north) */
export function sunPosition(date: Date, lat: number, lng: number) {
  const lw = RAD * -lng
  const phi = RAD * lat
  const d = toDays(date)
  const { dec, ra } = sunCoords(d)
  const h = RAD * (280.16 + 360.9856235 * d) - lw - ra
  const az = Math.atan2(Math.sin(h), Math.cos(h) * Math.sin(phi) - Math.tan(dec) * Math.cos(phi))
  const alt = Math.asin(Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(h))
  return { alt: alt / RAD, az: ((az / RAD + 180) % 360 + 360) % 360 }
}

/** UTC offset (minutes) of the area being viewed. Default IST; set from the weather API's utc_offset for other places. */
export let TZ_OFFSET_MIN = 330
export function setTzOffset(min: number) { TZ_OFFSET_MIN = min }

/** local midnight (area time zone) of the given YYYY-MM-DD (or today) as a Date */
export function istMidnight(dateStr?: string) {
  let y: number, mo: number, d: number
  if (dateStr) {
    ;[y, mo, d] = dateStr.split('-').map(Number)
  } else {
    const n = new Date(Date.now() + TZ_OFFSET_MIN * 60000)
    y = n.getUTCFullYear(); mo = n.getUTCMonth() + 1; d = n.getUTCDate()
  }
  return new Date(Date.UTC(y, mo - 1, d) - TZ_OFFSET_MIN * 60000)
}

export const istDateStr = (t: Date = new Date()) => new Date(t.getTime() + TZ_OFFSET_MIN * 60000).toISOString().slice(0, 10)
export const istHM = (t: Date) => new Date(t.getTime() + TZ_OFFSET_MIN * 60000).toISOString().slice(11, 16)
export const minutesOfDayIST = (t: Date) => {
  const s = istHM(t)
  return +s.slice(0, 2) * 60 + +s.slice(3)
}
export const atMinute = (dateStr: string, minute: number) => new Date(istMidnight(dateStr).getTime() + minute * 60000)
export const fmtMin = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(Math.round(m % 60)).padStart(2, '0')}`

/** sunrise/sunset minute-of-day (IST) by sampling */
export function sunTimes(dateStr: string, lat: number, lng: number) {
  let rise = -1, set = -1, noon = 0, maxAlt = -90
  for (let m = 240; m <= 1200; m += 1) {
    const { alt } = sunPosition(atMinute(dateStr, m), lat, lng)
    if (alt > -0.833 && rise < 0) rise = m
    if (alt > -0.833) set = m
    if (alt > maxAlt) { maxAlt = alt; noon = m }
  }
  return { rise, set, noon, maxAlt }
}
