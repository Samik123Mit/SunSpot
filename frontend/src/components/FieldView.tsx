import { useEffect, useState } from 'react'
import type { AppState, Obs, LocalAlert } from '../App'
import type { Correction } from '../engine/city'
import { timeline } from '../engine/planner'
import { istDateStr, minutesOfDayIST, fmtMin, istHM } from '../engine/solar'
import type { Spot } from '../engine/planner'
import { Icon } from './ui'
import MySun from './MySun'
import type { SunSession, LiveSession } from '../lib/sunlog'

interface Props {
  state: AppState; obs: (Obs & { errMin?: number })[]; setObs: (f: (o: Obs[]) => Obs[]) => void; alerts: LocalAlert[]
  report: (lat: number, lng: number, o: 'sunny' | 'shady', kind?: string, when?: Date, z?: number) => Promise<Correction | null>
  overrides: Record<string, number>; resetHeights: () => void; mySpots: Spot[]; removeSpot: (id: string) => void
  sessions: SunSession[]; setSessions: (f: (s: SunSession[]) => SunSession[]) => void; live: LiveSession | null; startLive: () => void; stopLive: () => void
  notify: (t: string, tone?: 'sun' | 'info') => void; user: { email: string } | null; onSignIn: () => void; onSignOut: () => void; onDelete: () => void
}

export default function FieldView({ state, obs, setObs, alerts, report, overrides, resetHeights, mySpots, removeSpot, sessions, setSessions, live, startLive, stopLive, notify, user, onSignIn, onSignOut, onDelete }: Props) {
  const { city, wx } = state
  const [gps, setGps] = useState<{ lat: number; lng: number; acc: number } | null>(null)
  const [last, setLast] = useState<string>('')
  useEffect(() => {
    const id = navigator.geolocation?.watchPosition(p => setGps({ lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy }), () => {}, { enableHighAccuracy: true })
    return () => { if (id != null) navigator.geolocation.clearWatch(id) }
  }, [])
  const here = gps ?? { ...state.loc, acc: NaN }

  const logState = async (o: 'sunny' | 'shady') => {
    const r = await report(here.lat, here.lng, o, 'field')
    setLast(r ? (r.agree ? `✓ Model agreed (${r.predicted})` : `✗ Model said ${r.predicted}${r.change?.type === 'height' ? `; learned ${r.change.building} → ${r.change.newHeight} m` : ''}`) : '')
  }
  const logTransition = (kind: 'arrive' | 'leave') => {
    const today = istDateStr(), now = minutesOfDayIST(new Date())
    const s = timeline(city, here.lat, here.lng, today, now - 120, now + 120, 1, wx)
    let best: number | null = null
    for (let i = 1; i < s.length; i++) {
      const flip = kind === 'arrive' ? (!s[i - 1].geo && s[i].geo) : (s[i - 1].geo && !s[i].geo)
      if (flip && (best == null || Math.abs(s[i].m - now) < Math.abs(best - now))) best = s[i].m
    }
    const err = best == null ? undefined : now - best
    const e: Obs & { errMin?: number } = { id: 'o' + Date.now(), time: new Date().toISOString(), lat: here.lat, lng: here.lng, observed: kind === 'arrive' ? 'sunny' : 'shady',
      predicted: best == null ? (kind === 'arrive' ? 'shady' : 'sunny') : (kind === 'arrive' ? 'sunny' : 'shady'), agree: best != null && Math.abs(err!) <= 10, kind: `sun ${kind}`,
      change: best == null ? 'no predicted transition within ±2 h' : `predicted ${fmtMin(best)}, error ${err! > 0 ? '+' : ''}${err} min`, errMin: err }
    setObs(o => [e, ...o])
    setLast(best == null ? 'No predicted transition within 2 h: likely an unmapped obstacle. Scan here.' : `Predicted ${kind === 'arrive' ? 'arrival' : 'exit'} ${fmtMin(best)} · error ${err} min`)
  }

  const states = obs.filter(o => !o.kind.startsWith('sun '))
  const trans = obs.filter(o => o.kind.startsWith('sun ') && o.errMin != null)
  const agree = states.length ? states.filter(o => o.agree).length / states.length : null
  const mae = trans.length ? trans.reduce((a, o) => a + Math.abs(o.errMin!), 0) / trans.length : null
  const learned = Object.entries(overrides).map(([id, h]) => ({ id, h, b: city.byId(id) })).filter(x => x.b && Math.abs(x.b.baseHeight - x.h) > 0.05)

  const csv = () => {
    const head = 'time_ist,lat,lng,kind,observed,predicted,agree,detail\n'
    const rows = obs.map(o => [istDateStr(new Date(o.time)) + ' ' + istHM(new Date(o.time)), o.lat.toFixed(6), o.lng.toFixed(6), o.kind, o.observed, o.predicted, o.agree, `"${o.change || ''}"`].join(','))
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([head + rows.join('\n')], { type: 'text/csv' })); a.download = `sunspot-validation-${istDateStr()}.csv`; a.click()
  }

  return (
    <div className="sheet field">
      <MySun state={state} sessions={sessions} setSessions={setSessions} live={live} startLive={startLive} stopLive={stopLive} notify={notify} user={user} onSignIn={onSignIn} />

      <div className="quick-q">
        <b>Is your spot in direct sun right now?</b>
        <small>One tap helps SunSpot get more accurate for everyone.</small>
        <div className="btn-row">
          <button className="btn sun" onClick={() => logState('sunny')}>☀ Yes</button>
          <button className="btn shade" onClick={() => logState('shady')}>☁ No</button>
        </div>
        {last && <div className="learn">{last}</div>}
      </div>

      <details className="block adv"><summary><h4>Field validation (for testers)</h4></summary>
      <div className="gps">{gps ? <>GPS ±{Math.round(gps.acc)} m · {gps.lat.toFixed(5)}, {gps.lng.toFixed(5)}</> : <>No GPS fix: using {state.loc.real ? 'last location' : 'demo location'}</>}</div>
      <div className="btn-grid">
        <button className="btn" onClick={() => logTransition('arrive')}>☀ Sun just arrived</button>
        <button className="btn" onClick={() => logTransition('leave')}>⛅ Sun just left</button>
      </div>
      <div className="scorecard">
        <div><b>{states.length}</b><span>observations</span></div>
        <div><b>{agree == null ? '–' : `${Math.round(agree * 100)}%`}</b><span>sun/shade agreement</span></div>
        <div><b>{mae == null ? '–' : `±${mae.toFixed(1)}`}</b><span>min timing error ({trans.length})</span></div>
      </div>

      {learned.length > 0 && <div className="block"><h4>Learned building heights <button className="link" onClick={resetHeights}>reset</button></h4>
        {learned.map(x => <div key={x.id} className="row"><span>{x.b!.name || x.id}</span><b>{x.b!.baseHeight} → {x.h} m</b></div>)}</div>}

      <div className="block"><h4>Log <button className="link" disabled={!obs.length} onClick={csv}><Icon name="download" size={14} /> CSV</button> <button className="link" onClick={() => setObs(() => [])}>clear</button></h4>
        {obs.length === 0 && <p className="muted">No observations yet. Visit 5+ spots at 3–4 times of day (e.g. 10:00, 12:00, 14:00, 15:30).</p>}
        <div className="log">{obs.slice(0, 40).map(o => <div key={o.id} className={`row ${o.agree ? 'ok' : 'bad'}`}>
          <span>{istHM(new Date(o.time))} · {o.kind === 'field' || o.kind === 'report' ? (o.observed === 'sunny' ? 'said Yes (sun)' : 'said No (shade)') : o.kind}</span><span>model said {o.predicted}</span>{o.change && <small>{o.change}</small>}</div>)}</div>
      </div>

      </details>

      <div className="block"><h4>Alerts</h4>
        {alerts.length === 0 ? <p className="muted">None yet. Set one from the map or ask the assistant.</p> :
          alerts.slice(-6).reverse().map(a => <div key={a.id} className="row"><span>{istHM(new Date(a.at))} · {a.title}</span><b className={a.status === 'fired' ? 'ok' : ''}>{a.status}</b></div>)}
      </div>
      {user && <div className="block"><h4>Account</h4><div className="row"><span>{user.email}</span><button className="link" onClick={onSignOut}>Sign out</button></div>
        <button className="link danger" onClick={() => { if (window.confirm('Delete your SunSpot account and all synced data? Data on this phone stays.')) onDelete() }}>Delete account</button></div>}
      <div className="block"><h4>Saved spots</h4>
        {mySpots.length === 0 ? <p className="muted">Save a spot from the map or the scan.</p> :
          mySpots.map(s => <div key={s.id} className="row"><span>{s.name}{s.horizon ? ' · scanned' : ''}</span><button className="link" onClick={() => removeSpot(s.id)}>remove</button></div>)}
      </div>
    </div>
  )
}
