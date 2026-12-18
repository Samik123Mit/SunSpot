// Offline planner with the same tools as the Strands agent. Used in demo mode or if Bedrock fails.
import { City } from '../engine/city'
import { timeline, windows, rankSpots, dryingScore, type Spot } from '../engine/planner'
import { istDateStr, minutesOfDayIST, fmtMin, setTzOffset } from '../engine/solar'
import { facadeTable } from '../engine/facades'
import { type Wx, wxAt, SUNSHINE_DNI } from '../engine/weather'
import type { AgentReply, TraceStep } from './api'

export interface AgentCtx { city: City; wx: Wx | null; lat: number; lng: number; spots: Spot[]; mySpots: Spot[]; areaId?: string
  schedule: (atMinute: number, date: string, title: string, body: string, lat: number, lng: number) => Promise<any>
  /** load the IIT Guwahati pilot data when the question is about campus but another area is open */
  iitg?: () => Promise<{ city: City; spots: Spot[]; wx: Wx | null }>; onSwitchIitg?: () => void }
const HOSTELS = ['barak', 'brahmaputra', 'dhansiri', 'dibang', 'dihing', 'disang', 'gaurang', 'kameng', 'kapili', 'lohit', 'manas', 'siang', 'subansiri', 'umiam']

const to24 = (h: string, mi: string | undefined, ap: string) => (Number(h) % 12 + (ap === 'pm' ? 12 : 0)) * 60 + Number(mi || 0)

export async function localAgent(msg: string, c0: AgentCtx): Promise<AgentReply> {
  const m = msg.toLowerCase()
  const trace: TraceStep[] = []
  const actions: any[] = []
  const hostel = HOSTELS.find(h => m.includes(h))
  let c = c0
  // campus question while another area is open: answer from the IIT Guwahati pilot data
  if ((hostel || m.match(/iitg|iit guwahati|campus/)) && c0.areaId !== 'iitg' && c0.iitg) {
    const d = await c0.iitg()
    setTzOffset(d.wx?.__offsetMin ?? 330)
    c = { ...c0, city: d.city, spots: d.spots, wx: d.wx ?? c0.wx, areaId: 'iitg' }
    c0.onSwitchIitg?.()
  }
  const today = istDateStr()
  const nowM = minutesOfDayIST(new Date())
  const times = [...m.matchAll(/(\d{1,2})(?::(\d{2}))?\s*(am|pm)/g)].map(x => to24(x[1], x[2], x[3]))
  // after ~15:45 (or before dawn) with no explicit day/time, plan for the next daylight
  const late = !times.length && !m.includes('today') && (nowM > 945 || nowM < 330)
  const tomorrowAsked = m.includes('tomorrow') || (late && nowM > 945)
  const date = tomorrowAsked ? istDateStr(new Date(Date.now() + 86400000)) : today
  const dayWord = date === today ? 'today' : 'tomorrow'
  const walk = Number(m.match(/(\d+)\s*min/)?.[1] || 15)
  const hostelSpot = hostel ? c.spots.find(s => s.kind === 'open' && s.near?.toLowerCase().startsWith(hostel)) : undefined
  const origin = hostelSpot ? { lat: hostelSpot.lat, lng: hostelSpot.lng } : { lat: c.lat, lng: c.lng }
  const lateNote = late ? `The sun has set now, so here is ${dayWord}. ` : ''

  // "where/when to sit (in the sun) near X" incl. drying hair, warming up, studying
  if (m.match(/sit|hair|warm|bask|study|read|relax|where.*sun|sunny spot|when.*sun/) && !m.match(/clothes|laundry|balcon/)) {
    const from = times[0] ?? (date === today ? Math.max(nowM, 480) : 480)
    const to = times[1] ?? (date === today && !times.length ? Math.min(1000, from + 180) : from + 300)
    let pool: Spot[] = [...c.spots.filter(s => s.kind === 'open'), ...c.mySpots]
    if (pool.length < 4) pool = pool.concat(probes(c.city, origin.lat, origin.lng))
    const res = rankSpots(c.city, pool, origin.lat, origin.lng, date, from, to, c.wx, walk)
    trace.push({ tool: 'find_sunny_spots', input: { near: hostel ? cap(hostel) + ' Hostel' : 'you', start: fmtMin(from), end: fmtMin(to), date }, output: res.map(r => ({ name: r.name, walk_min: r.walk, sun_minutes: r.sunMin, windows: r.windows.map(w => `${w.start}-${w.end}`) })) })
    if (!res.length) return done(`${lateNote}No open spot within ${walk} min gets direct sun between ${fmtMin(from)} and ${fmtMin(to)} ${dayWord}. Try a rooftop or a wider window.`)
    const best = res[0]
    const purpose = m.includes('hair') ? 'to dry your hair' : m.match(/study|read/) ? 'to study' : 'to sit in the sun'
    return done(`${lateNote}Best place ${purpose}${hostel ? ` near ${cap(hostel)}` : ''}: ${best.name} (${best.walk < 1 ? 'right there' : `${Math.round(best.walk)} min walk`}), direct sun ${best.windows.map(w => `${w.start}-${w.end}`).join(', ')} ${dayWord}.` +
      (res.length > 1 ? `\nAlso good: ${res.slice(1, 3).map(r => `${r.name} (${r.windows[0]?.start}-${r.windows[r.windows.length - 1]?.end})`).join('; ')}.` : '') +
      (m.includes('hair') ? '\nTip: late morning (10-12) is warmest with low fog risk; face away from the sun to protect your eyes.' : ''),
    res.slice(0, 3).map(r => ({ name: r.name, lat: r.lat, lng: r.lng })))
  }

  if (hostel && m.match(/clothes|dry|laundry|which side|balconies|balcony/)) {
    const rows = c.spots.filter(s => s.kind === 'balcony' && s.near?.toLowerCase().startsWith(hostel)).map(s => {
      const tl = timeline(c.city, s.lat, s.lng, date, 300, 1110, 5, c.wx, null, s.z ?? 0)
      const w = windows(tl)
      return { spot: s.name, sun_minutes: w.reduce((a, x) => a + x.minutes, 0), windows: w.map(x => `${x.start}-${x.end}`), drying_score: dryingScore(tl, c.wx, date).score, s }
    }).sort((a, b) => b.sun_minutes - a.sun_minutes)
    trace.push({ tool: 'compare_balconies', input: { hostel, date }, output: rows.map(({ s: _s, ...r }) => r) })
    if (!rows.length) return done(`I don't have balcony data for ${hostel} yet.`)
    const best = rows[0], worst = rows[rows.length - 1]
    return done(`${lateNote}${cap(hostel)} (${dayWord}): best for drying is ${best.spot} (${best.sun_minutes} min direct sun, score ${best.drying_score}/100). Worst: ${worst.spot} (${worst.sun_minutes} min). South-side balconies win in winter; north side barely sees the sun.`,
      [best.s, worst.s].map(s => ({ name: s.name, lat: s.lat, lng: s.lng })))
  }
  // any building by name (or the one you are in): which side & floor gets sun
  if (m.match(/which side|which floor|which flat|which balcony|best side|best floor/)) {
    const named = c.city.buildings.filter(b => b.name).find(b => m.includes(b.name.toLowerCase().replace(/ (hostel|building|tower|block)$/, '')))
    const b = named || c.city.buildingAt(c.lng, c.lat)
    if (b) {
      const t = facadeTable(c.city, b, date, c.wx)
      trace.push({ tool: 'compare_facades', input: { building: b.name || 'your building', date }, output: t.rows.map(r => ({ side: r.side, floors: r.cells.map(x => `${x.floor}: ${x.minutes} min`) })) })
      const sideMin = t.rows.map(r => ({ side: r.side, avg: Math.round(r.cells.reduce((a, x) => a + x.minutes, 0) / r.cells.length) })).sort((a, b2) => b2.avg - a.avg)
      return done(`${b.name || 'Your building'}: best is the ${t.best.side} side, floor ${t.best.floor} (${Math.floor(t.best.minutes / 60)}h ${t.best.minutes % 60}m of direct sun). Side ranking: ${sideMin.map(x => `${x.side} ${Math.floor(x.avg / 60)}h${x.avg % 60}m`).join(', ')}.`,
        t.rows.map(r => ({ name: `${r.side} side`, lat: r.lat, lng: r.lng })))
    }
  }
  const mine = c.mySpots.find(s => m.includes(s.name.toLowerCase())) || (m.match(/balcony|room|terrace|window|my spot/) ? c.mySpots[0] : undefined)

  if (m.match(/weather|fog|cloud|uv/)) {
    const hours = []
    for (let h = 6; h <= 17; h++) { const r = wxAt(c.wx, date, h * 60 - 1); if (r) hours.push({ hour: `${h}:00`, sunshine: r.dni >= SUNSHINE_DNI, cloud: r.cloud, vis: r.vis, uv: r.uv }) }
    trace.push({ tool: 'weather_outlook', input: { date }, output: { hours } })
    const sunny = hours.filter(h => h.sunshine).map(h => h.hour)
    return done(sunny.length ? `Direct sunshine expected ${date === today ? 'today' : 'tomorrow'} around ${sunny[0]} to ${sunny[sunny.length - 1]}. Fog/cloud hours are excluded.` : 'No direct sunshine forecast (fog or cloud) for that day.')
  }

  if (mine || m.match(/balcony|room|terrace|clothes|dry|here|my location/)) {
    const p = mine || { name: 'your location', lat: c.lat, lng: c.lng, horizon: undefined } as any
    const s = timeline(c.city, p.lat, p.lng, date, 300, 1110, 5, c.wx, p.horizon ?? null, p.z ?? 0)
    const w = windows(s)
    const d = dryingScore(s, c.wx, date)
    trace.push({ tool: 'get_sun_windows', input: { place: p.name, date }, output: { sun_windows: w, drying: d } })
    let txt = w.length ? `${cap(p.name)} gets direct sun ${date === today ? 'today' : 'tomorrow'}: ${w.map(x => `${x.start}-${x.end}`).join(', ')}.` : `No direct sun at ${p.name} ${date === today ? 'today' : 'tomorrow'}.`
    if (m.match(/clothes|dry/)) txt += ` Drying score ${d.score}/100 (${d.label}).${d.score < 45 ? ' Try a rooftop or south lawn instead.' : ''}`
    if (m.match(/remind|alert|notify|tell me/)) {
      const next = w.find(x => x.s > (date === today ? nowM + 10 : 0))
      if (next) {
        const a = await c.schedule(next.s - 10, date, `Sun at ${p.name} in 10 min`, `Direct sun ${next.start}-${next.end}.`, p.lat, p.lng)
        trace.push({ tool: 'schedule_sun_alert', input: { at_time: fmtMin(next.s - 10), place: p.name }, output: a })
        actions.push({ type: 'alert', ...a })
        txt += ` Alert set for ${fmtMin(next.s - 10)}.`
      }
    }
    return done(txt, [{ name: p.name, lat: p.lat, lng: p.lng }])
  }

  const from = times[0] ?? (date === today ? Math.max(nowM, 540) : 540)
  const to = times[1] ?? from + 120
  let pool: Spot[] = [...c.spots.filter(s => s.kind === 'open'), ...c.mySpots]
  if (pool.length < 4) pool = pool.concat(probes(c.city, c.lat, c.lng))
  const res = rankSpots(c.city, pool, c.lat, c.lng, date, from, to, c.wx, walk)
  trace.push({ tool: 'find_sunny_spots', input: { start: fmtMin(from), end: fmtMin(to), max_walk_min: walk, date }, output: res.map(r => ({ name: r.name, walk_min: r.walk, sun_minutes: r.sunMin, windows: r.windows.map(w => `${w.start}-${w.end}`) })) })
  if (!res.length) return done(`No open spot within ${walk} min gets direct sun between ${fmtMin(from)} and ${fmtMin(to)}.`)
  return done(`Best sunny spots ${fmtMin(from)}-${fmtMin(to)}:\n` + res.slice(0, 3).map((r, i) =>
    `${i + 1}. ${r.name}, ${Math.round(r.walk)} min walk, sun ${r.windows.map(w => `${w.start}-${w.end}`).join(', ')}`).join('\n'),
  res.slice(0, 3).map(r => ({ name: r.name, lat: r.lat, lng: r.lng })))

  function done(reply: string, places: AgentReply['places'] = []): AgentReply {
    return { reply, trace, actions, places, engine: 'on-device planner' }
  }
}
function probes(city: City, lat0: number, lng0: number): Spot[] {
  const dirs = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'], out: Spot[] = []
  for (const d of [60, 140, 260]) dirs.forEach((nm, i) => {
    const a = i * Math.PI / 4
    const lat = lat0 + d * Math.cos(a) / 110540, lng = lng0 + d * Math.sin(a) / (111320 * Math.cos(lat0 * Math.PI / 180))
    if (!city.buildingAt(lng, lat)) out.push({ id: `probe-${d}-${i}`, name: `Open ground ~${d} m ${nm}`, lat, lng, kind: 'open' })
  })
  return out
}
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
