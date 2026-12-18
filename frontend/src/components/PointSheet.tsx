import { useMemo, useState } from 'react'
import type { AppState } from '../App'
import type { Correction } from '../engine/city'
import { timeline, windows, dryingScore, lostBy, distM, type Spot } from '../engine/planner'
import { atMinute, fmtMin, istDateStr, minutesOfDayIST } from '../engine/solar'
import { DayRibbon, Icon } from './ui'
import { shareSunCard } from '../lib/shareCard'
import { facadeTable } from '../engine/facades'

interface Props {
  state: AppState; picked: { lat: number; lng: number } | null; onClose: () => void
  report: (lat: number, lng: number, o: 'sunny' | 'shady', kind?: string, when?: Date, z?: number) => Promise<Correction | null>
  scheduleAlert: (atMin: number, d: string, title: string, body: string, lat: number, lng: number) => Promise<any>
  notify: (t: string, tone?: 'sun' | 'info') => void; onSave: (s: Spot) => void; onAsk: () => void
  setMyLocation: (p: { lat: number; lng: number }) => void; useGps?: () => void; farAway?: () => void
}

export default function PointSheet({ state, picked, onClose, report, scheduleAlert, notify, onSave, onAsk, setMyLocation, useGps, farAway }: Props) {
  const { city, date, minute, wx, loc } = state
  const p = picked ?? loc
  const [result, setResult] = useState<Correction | null>(null)
  const [busy, setBusy] = useState(false)
  const [name, setName] = useState('')
  const [floor, setFloor] = useState(0)
  const inside = city.buildingAt(p.lng, p.lat)
  const z = inside ? inside.height + 1 : floor * 3.3 + 1.2 * (floor > 0 ? 1 : 0)
  const near = useMemo(() => {
    let best: { n: string; d: number } | null = null
    for (const b of city.buildings) if (b.name) {
      const d = Math.min(...b.lonlat.map(([lo, la]) => distM(p.lat, p.lng, la, lo)))
      if (!best || d < best.d) best = { n: b.name, d }
    }
    return best
  }, [city, p.lat, p.lng])

  const facades = useMemo(() => inside ? facadeTable(city, inside, date, wx) : null, [inside, city, date, wx, state.cityVersion])
  const samples = useMemo(() => timeline(city, p.lat, p.lng, date, 300, 1110, 5, wx, null, z), [city, p.lat, p.lng, date, wx, state.cityVersion, z])
  const win = windows(samples), geo = windows(samples, 'geo')
  const total = win.reduce((a, w) => a + w.minutes, 0), geoTotal = geo.reduce((a, w) => a + w.minutes, 0)
  const lost = lostBy(samples).slice(0, 3)
  const dry = dryingScore(samples, wx, date)
  const cur = samples.find(s => s.m >= minute)
  const isToday = date === istDateStr()
  const nowM = isToday ? minutesOfDayIST(new Date()) : 0
  const next = win.find(w => w.s > nowM + 10)
  const title = picked ? (inside ? `Rooftop of ${inside.name || 'a building'}` : near && near.d < 250 ? `Near ${near.n}` : 'Selected spot') : loc.manual ? 'Your location (set on map)' : loc.real ? `Your location (GPS ±${loc.acc ?? '?'} m)` : 'Campus demo location (no GPS yet)'

  const doReport = async (o: 'sunny' | 'shady') => {
    setBusy(true)
    const r = await report(p.lat, p.lng, o, 'report', atMinute(date, minute), z)
    setResult(r); setBusy(false)
  }

  return (
    <div className="sheet">
      <div className="sheet-head">
        <div>
          <h2>{title}</h2>
          <small>{p.lat.toFixed(5)}, {p.lng.toFixed(5)}{inside ? ` · model height ${inside.height} m (${inside.heightSource.replace('_', ' ')})` : ''}</small>
        </div>
        {picked && <button className="icon-btn" onClick={onClose} aria-label="Close"><Icon name="close" /></button>}
      </div>
      {!picked && farAway && <div className="banner"><b>You're not near {state.campus.campus}.</b> Load the buildings around you to see your own shadows. <button className="btn sun" onClick={farAway}><Icon name="pin" /> Explore my area</button></div>}
      {picked && <button className="link" onClick={() => setMyLocation(picked)}><Icon name="pin" size={14} /> Set as my location</button>}
      {!picked && useGps && <button className="link" onClick={useGps}><Icon name="locate" size={14} /> Use GPS again</button>}
      {!picked && !loc.real && <p className="note">No GPS fix yet. Allow location, go outdoors, or tap your spot on the map and choose "Set as my location".</p>}
      {!picked && loc.real && (loc.acc ?? 0) > 60 && <p className="note">GPS is rough (±{loc.acc} m, common indoors). Step outside, or tap your exact spot and "Set as my location".</p>}

      {!inside && <div className="floor-row"><span>Height</span>{['Ground', 'Floor 1', 'Floor 2', 'Floor 3'].map((l, i) =>
        <button key={l} className={floor === i ? 'on' : ''} onClick={() => setFloor(i)}>{l}</button>)}</div>}
      <div className="stat-row">
        <div className="stat big"><b>{Math.floor(total / 60)}h {total % 60}m</b><span>direct sun {isToday ? 'today' : date}</span></div>
        <div className={`stat badge ${cur?.real ? 'b-sun' : 'b-shade'}`}><b>{cur?.real ? '☀ Sun' : '☁ Shade'}</b><span>at {fmtMin(minute)}{cur?.why && !cur.real ? `, ${cur.why}` : ''}</span></div>
      </div>
      <DayRibbon samples={samples} nowMin={minute} />
      <div className="windows">{win.length ? win.map(w => <span key={w.s} className="win">{w.start}–{w.end}</span>) : <span className="muted">No direct sun on this day</span>}</div>
      {geoTotal > total && <p className="note">Buildings alone allow {Math.floor(geoTotal / 60)}h {geoTotal % 60}m; fog/cloud forecast removes {geoTotal - total} min.</p>}
      {lost.length > 0 && <div className="lost"><h4>Where the sun goes</h4>{lost.map(([why, m]) => <div key={why}><span>{why}</span><b>{m} min</b></div>)}</div>}

      {facades && <div className="block">
        <h4>Which side & floor gets sun? <small>({inside!.name || 'this building'}, {date === istDateStr() ? 'today' : date})</small></h4>
        <table className="facades"><thead><tr><th></th>{facades.floors.map(f => <th key={f}>Floor {f}</th>)}</tr></thead>
          <tbody>{facades.rows.map(r => <tr key={r.side}><th>{r.side} side</th>{r.cells.map(c => {
            const best = facades.best.side === r.side && facades.best.floor === c.floor
            return <td key={c.floor} className={best ? 'best' : ''} style={{ background: `rgba(251,191,36,${Math.min(1, c.minutes / 600) * 0.85 + 0.05})` }}>{Math.floor(c.minutes / 60)}h {c.minutes % 60}m</td>
          })}</tr>)}</tbody></table>
        <small>Best: {facades.best.side} side, floor {facades.best.floor} ({Math.floor(facades.best.minutes / 60)}h {facades.best.minutes % 60}m of direct sun). Balconies 1.5 m outside each wall, with hills, other buildings and the fog/cloud forecast.</small>
      </div>}
      <div className="dry">
        <div className="dry-head"><h4>Clothes-drying score</h4><b className={`dry-${dry.label.toLowerCase().replace(' ', '')}`}>{dry.score}/100 · {dry.label}</b></div>
        <div className="meter"><i style={{ width: `${dry.score}%` }} /></div>
        <small>9 AM–4 PM: {Math.round(dry.sun * 100)}% direct sun · humidity {dry.rh}% · wind {dry.wind} km/h</small>
      </div>

      <div className="block">
        <h4>Is the model right? <small>(teaches it, at {fmtMin(minute)})</small></h4>
        <div className="btn-row">
          <button className="btn sun" disabled={busy} onClick={() => doReport('sunny')}><Icon name="sun" /> Sunny here</button>
          <button className="btn shade" disabled={busy} onClick={() => doReport('shady')}><Icon name="cloud" /> Shady here</button>
        </div>
        {result && <div className={`learn ${result.agree ? 'ok' : 'fix'}`}>
          {result.agree ? <>✓ Matches prediction ({result.predicted}). Logged as validation.</> :
            result.change?.type === 'height' ? <>Model said <b>{result.predicted}</b>. Learned: <b>{result.change.building}</b> {result.change.oldHeight} → <b>{result.change.newHeight} m</b>. Map updated.</> :
              <>Model said <b>{result.predicted}</b>. {result.change?.type === 'unmodelled' ? result.change.note : ''}</>}
        </div>}
      </div>

      <div className="block">
        <div className="btn-row">
          <button className="btn" disabled={!isToday || !next} onClick={async () => {
            if (!next) return
            await scheduleAlert(next.s - 10, date, `Sun ${picked ? 'at your spot' : 'near you'} in 10 min`, `Direct sun ${next.start}–${next.end} ${title.toLowerCase()}.`, p.lat, p.lng)
            notify(`Alert set for ${fmtMin(next.s - 10)}`, 'sun')
          }}><Icon name="bell" /> {next && isToday ? `Alert me at ${fmtMin(next.s - 10)}` : 'No upcoming window'}</button>
          <button className="btn ghost" onClick={onAsk}><Icon name="spark" /> Ask</button>
          <button className="btn ghost" onClick={async () => { const r = await shareSunCard({ title: name.trim() || title, subtitle: floor ? `Floor ${floor}` : (inside ? 'Rooftop' : 'Ground level'), date: isToday ? 'Today' : date, samples, windows: win, drying: dry.score, dryLabel: dry.label }); if (r === 'downloaded') notify('Card saved, share it!') }}><Icon name="download" /> Share card</button>
        </div>
        <div className="save-row">
          <input placeholder="Name this spot (e.g. My balcony)" value={name} onChange={e => setName(e.target.value)} />
          <button className="btn" disabled={!name.trim()} onClick={() => { onSave({ id: 's' + Date.now(), name: name.trim(), lat: p.lat, lng: p.lng, z, floor }); setName('') }}><Icon name="save" /></button>
        </div>
      </div>
    </div>
  )
}
