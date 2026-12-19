import { useMemo, useState } from 'react'
import type { AppState } from '../App'
import { timeline, windows } from '../engine/planner'
import { istDateStr, minutesOfDayIST, istHM } from '../engine/solar'
import { type SunSession, type LiveSession, dayTotals, lastDays, streak, getGoal, setGoal as storeGoal, manualSession, sunAt } from '../lib/sunlog'
import { shareSunCard } from '../lib/shareCard'
import { Icon } from './ui'

interface Props {
  state: AppState; sessions: SunSession[]; setSessions: (f: (s: SunSession[]) => SunSession[]) => void
  live: LiveSession | null; startLive: () => void; stopLive: () => void; notify: (t: string, tone?: 'sun' | 'info') => void
  user?: { email: string } | null; onSignIn: () => void
}

export default function MySun({ state, sessions, setSessions, live, startLive, stopLive, notify, user, onSignIn }: Props) {
  const { city, wx, loc } = state
  const [goal, setGoalS] = useState(getGoal())
  const [from, setFrom] = useState('10:30'), [to, setTo] = useState('11:00')
  const [place, setPlace] = useState('here')
  const today = istDateStr()
  const tot = dayTotals(sessions, today)
  const liveDirect = live ? live.directMin : 0
  const direct = Math.round(tot.directMin + liveDirect)
  const pct = Math.min(1, direct / goal)
  const st = streak(sessions, goal)
  const week = lastDays(sessions)
  const maxW = Math.max(goal * 1.4, ...week.map(w => w.directMin)) || 1
  const nowM = minutesOfDayIST(new Date())
  const avail = useMemo(() => {
    const tl = timeline(city, loc.lat, loc.lng, today, 300, 1110, 10, wx)
    const w = windows(tl, 'real', 10)
    return { total: w.reduce((a, x) => a + x.minutes, 0), next: w.find(x => x.e > nowM) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [city, loc.lat, loc.lng, wx, today, state.cityVersion])
  const now = sunAt(city, wx, loc.lat, loc.lng, new Date())
  const R = 62, C = 2 * Math.PI * R

  const addManual = () => {
    const [fh, fm] = from.split(':').map(Number), [th, tm] = to.split(':').map(Number)
    const a = fh * 60 + fm, b = th * 60 + tm
    if (b <= a) { notify('End time must be after start'); return }
    const sp = place === 'here' ? { name: loc.real ? 'My location' : 'Map location', lat: loc.lat, lng: loc.lng, z: 0 } : state.mySpots.find(s => s.id === place)
    if (!sp) return
    const s = manualSession(city, wx, today, a, b, sp.name, sp.lat, sp.lng, (sp as any).z ?? 0)
    setSessions(x => [...x, s])
    notify(`Logged: ${s.directMin} of ${s.outdoorMin} min were in direct sun`, 'sun')
  }

  return (
    <div className="mysun">
      <div className="sheet-head"><div><h2>My winter sun</h2><small>Today · {state.campus.campus}</small></div>
        {user ? <span className="pill">{user.email}</span> : <button className="link" onClick={onSignIn}><Icon name="save" size={14} /> Sign in to sync</button>}</div>

      <div className="ring-card">
        <svg viewBox="0 0 160 160" className="ring" aria-label={`${direct} of ${goal} minutes`}>
          <circle cx="80" cy="80" r={R} className="ring-bg" />
          <circle cx="80" cy="80" r={R} className="ring-fg" strokeDasharray={`${C * pct} ${C}`} transform="rotate(-90 80 80)" />
          <text x="80" y="76" className="ring-num">{direct}</text>
          <text x="80" y="98" className="ring-sub">of {goal} min</text>
        </svg>
        <div className="ring-side">
          <div><b>{pct >= 1 ? 'Goal reached ☀️' : `${goal - direct} min to go`}</b><span>direct sun today</span></div>
          <div><b>🔥 {st}</b><span>day streak</span></div>
          <div><b>{Math.round(tot.energyWh + (live?.energyWh ?? 0))}</b><span>Wh/m² sunlight received</span></div>
          <div><b>{Math.round(tot.outdoorMin + (live?.outdoorMin ?? 0))}</b><span>min outdoors</span></div>
        </div>
      </div>

      {live ? (
        <div className={`live ${now.direct ? 'live-sun' : 'live-shade'}`}>
          <div><b>{now.direct ? '☀ In direct sun now' : now.alt <= 0 ? '🌙 Sun is down' : '☁ In shade right now'}</b>
            <span>Session since {istHM(new Date(live.start))} · {Math.round(live.directMin)} min sun / {Math.round(live.outdoorMin)} min out{now.direct ? ` · ${Math.round(now.dni)} W/m², UV ${now.uv.toFixed(1)}` : ''}</span></div>
          <button className="btn shade" onClick={stopLive}>■ Stop</button>
        </div>
      ) : (
        <button className="btn sun big" onClick={startLive} disabled={now.alt <= 0}><Icon name="play" /> {now.alt <= 0 ? 'Sun is down: start a session tomorrow' : 'Start sun session'}</button>
      )}
      <p className="note">{avail.total ? <>Your spot gets <b>{Math.floor(avail.total / 60)}h {avail.total % 60}m</b> of direct sun today{avail.next ? <>; next window <b>{avail.next.start}–{avail.next.end}</b></> : ''}.</> : 'No direct sun at your spot today: ask for a sunny spot nearby.'} Keep the app open during a session; the shadow engine + forecast check every minute if you are really in the sun.</p>

      <div className="block">
        <h4>This week</h4>
        <div className="week">{week.map(w => <div key={w.date} className={w.date === today ? 'today' : ''}>
          <i style={{ height: `${Math.max(3, w.directMin / maxW * 100)}%` }} className={w.directMin >= goal ? 'hit' : ''} />
          <span>{w.label}</span><small>{w.directMin}</small></div>)}
          <b className="goal-line" style={{ bottom: `${goal / maxW * 100}%` }} />
        </div>
        <label className="goal">Daily goal <input type="range" min={10} max={60} step={5} value={goal} onChange={e => { setGoalS(+e.target.value); storeGoal(+e.target.value) }} /> <b>{goal} min</b></label>
      </div>

      <div className="block">
        <h4>Log time you spent outside</h4>
        <div className="manual">
          <input type="time" value={from} onChange={e => setFrom(e.target.value)} aria-label="From" />
          <span>to</span>
          <input type="time" value={to} onChange={e => setTo(e.target.value)} aria-label="To" />
          <select value={place} onChange={e => setPlace(e.target.value)}>
            <option value="here">at my location</option>
            {state.mySpots.map(s => <option key={s.id} value={s.id}>at {s.name}</option>)}
          </select>
          <button className="btn" onClick={addManual}>Add</button>
        </div>
        {sessions.filter(s => s.date === today).slice(-5).reverse().map(s => <div key={s.id} className="row"><span>{istHM(new Date(s.start))}–{istHM(new Date(s.end))} · {s.place}</span><b>☀ {s.directMin}/{s.outdoorMin} min</b></div>)}
      </div>

      <div className="btn-row">
        <button className="btn ghost" onClick={async () => {
          const tl = timeline(city, loc.lat, loc.lng, today, 300, 1110, 5, wx)
          await shareSunCard({ title: `I got ${direct} min of winter sun today`, subtitle: `Goal ${goal} min · 🔥 ${st}-day streak`, date: 'Today', samples: tl, windows: windows(tl), drying: Math.round(pct * 100), dryLabel: pct >= 1 ? 'Goal ✓' : 'Keep going' })
        }}><Icon name="download" /> Share my sun</button>
      </div>
      <small className="muted">For general wellbeing awareness only, not medical advice. Sunlight helps the body make vitamin D, but needs vary; protect your skin and eyes and ask a doctor about deficiency.</small>
    </div>
  )
}
