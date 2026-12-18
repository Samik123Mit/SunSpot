import { useEffect, useMemo, useState } from 'react'
import type { AppState } from '../App'
import { sunPosition, atMinute, fmtMin, istDateStr, minutesOfDayIST, sunTimes } from '../engine/solar'
import { wxAt, wxSunny, wxReason } from '../engine/weather'
import { Icon } from './ui'

const FROM = 330, TO = 1080

export default function TimeBar({ state, setDate, setMinute }: { state: AppState; setDate: (d: string) => void; setMinute: (m: number | ((x: number) => number)) => void }) {
  const { date, minute, city, wx } = state
  const [playing, setPlaying] = useState(false)
  const today = istDateStr(), tomorrow = istDateStr(new Date(Date.now() + 86400000))
  const { alt, az } = sunPosition(atMinute(date, minute), city.lat0, city.lon0)
  const st = useMemo(() => sunTimes(date, city.lat0, city.lon0), [date, city.lat0, city.lon0])
  const row = wxAt(wx, date, minute)

  useEffect(() => {
    if (!playing) return
    const id = setInterval(() => setMinute(m => (m >= TO ? FROM : m + 4)), 90)
    return () => clearInterval(id)
  }, [playing, setMinute])

  const hours = []
  for (let h = Math.floor(FROM / 60); h < TO / 60; h++) {
    const r = wxAt(wx, date, h * 60 + 30)
    hours.push({ h, cls: !r ? 'wx-none' : wxSunny(r) ? 'wx-sun' : wxReason(r) === 'fog' ? 'wx-fog' : 'wx-cloud', title: r ? `${h}:00 · DNI ${Math.round(r.dni)} W/m² · cloud ${r.cloud}% · vis ${(r.vis / 1000).toFixed(1)} km` : '' })
  }
  const compass = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(az / 45) % 8]

  return (
    <div className="timebar">
      <div className="tb-row">
        <div className="chips">
          {[[today, 'Today'], [tomorrow, 'Tomorrow'], city.lat0 >= 0 ? ['2026-12-21', 'Dec 21 (shortest day)'] : ['2027-06-21', 'Jun 21 (shortest day)']].map(([d, l]) =>
            <button key={d} className={date === d ? 'on' : ''} onClick={() => setDate(d)}>{l}</button>)}
          <input type="date" value={date} onChange={e => e.target.value && setDate(e.target.value)} aria-label="Pick date" />
        </div>
        <div className="sunread">
          <div className="sun-compass" title={`Sun azimuth ${az.toFixed(0)}°`}>
            <i style={{ transform: `rotate(${az}deg)` }} />
          </div>
          <div>
            <b>{fmtMin(minute)}</b>
            <small>{alt > 0 ? `Sun ${alt.toFixed(0)}° high, ${compass}` : 'Sun below horizon'}{row ? ` · ${wxSunny(row) ? 'clear' : wxReason(row)} ${Math.round(row.temp)}°C` : !wx ? ' · weather offline' : ''}</small>
          </div>
        </div>
      </div>
      <div className="tb-slider">
        <button className="play" onClick={() => setPlaying(p => !p)} aria-label={playing ? 'Pause' : 'Play day'}><Icon name={playing ? 'pause' : 'play'} size={18} /></button>
        <div className="slider-wrap">
          <div className="wx-strip">{hours.map(h => <i key={h.h} className={h.cls} title={h.title} />)}</div>
          <input type="range" min={FROM} max={TO} step={1} value={minute} onChange={e => { setPlaying(false); setMinute(+e.target.value) }} aria-label="Time of day" />
          <div className="ticks">
            <span style={{ left: `${(st.rise - FROM) / (TO - FROM) * 100}%` }}>☀↑ {fmtMin(st.rise)}</span>
            <span style={{ left: `${(st.noon - FROM) / (TO - FROM) * 100}%` }}>noon {fmtMin(st.noon)}</span>
            <span style={{ left: `${(st.set - FROM) / (TO - FROM) * 100}%` }}>☀↓ {fmtMin(st.set)}</span>
          </div>
        </div>
        <button className="now" onClick={() => { setDate(today); setMinute(Math.min(TO, Math.max(FROM, minutesOfDayIST(new Date())))) }}>Now</button>
      </div>
    </div>
  )
}
