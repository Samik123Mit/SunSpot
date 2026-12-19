import { useEffect, useRef, useState } from 'react'
import type { AppState } from '../App'
import { api, AWS_MODE, type AgentReply } from '../lib/api'
import { localAgent } from '../lib/localAgent'
import { load, save } from '../lib/storage'
import { Icon } from './ui'

interface Msg { role: 'user' | 'assistant'; text: string; reply?: AgentReply }
const SUGGEST = [
  'Find me a sunny spot to study 2pm to 4pm within 10 min',
  'When does my balcony get sun tomorrow? Remind me',
  'Which side of Lohit hostel is best to dry clothes today?',
  'Will fog block the sun tomorrow morning?',
]
const TOOL_LABEL: Record<string, string> = {
  find_sunny_spots: 'Ranked open spots by sun minutes', get_sun_windows: 'Ray-cast sun windows', weather_outlook: 'Checked fog/cloud forecast',
  schedule_sun_alert: 'Scheduled alert (EventBridge)', compare_balconies: 'Compared every balcony (side × floor)', list_my_spots: 'Read your saved spots',
}

interface Props { state: AppState; onPlaces: (p: { name: string; lat: number; lng: number }[], go?: boolean) => void
  iitg: () => Promise<{ city: import('../engine/city').City; spots: import('../engine/planner').Spot[]; wx: import('../engine/weather').Wx | null }>; onSwitchIitg: () => void
  scheduleAlert: (atMin: number, d: string, title: string, body: string, lat: number, lng: number) => Promise<any> }

export default function AskView({ state, onPlaces, scheduleAlert, iitg, onSwitchIitg }: Props) {
  const [msgs, setMsgs] = useState<Msg[]>(() => load('chat', []))
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const end = useRef<HTMLDivElement>(null)
  useEffect(() => { save('chat', msgs.slice(-30)); end.current?.scrollIntoView({ behavior: 'smooth' }) }, [msgs])

  const ask = async (text: string) => {
    if (!text.trim() || busy) return
    const history = msgs.slice(-6).map(m => ({ role: m.role, text: m.text }))
    setMsgs(m => [...m, { role: 'user', text }]); setInput(''); setBusy(true)
    const ctx = { city: state.city, wx: state.wx, lat: state.loc.lat, lng: state.loc.lng, spots: state.spots, mySpots: state.mySpots, schedule: scheduleAlert, areaId: state.campus.id, iitg, onSwitchIitg }
    const aboutCampus = /iitg|iit guwahati|campus|barak|brahmaputra|dhansiri|dibang|dihing|disang|gaurang|kameng|kapili|lohit|manas|siang|subansiri|umiam/.test(text.toLowerCase())
    let reply: AgentReply
    const remote = AWS_MODE && (state.campus.id === 'iitg' || aboutCampus)
    if (remote && state.campus.id !== 'iitg') onSwitchIitg()
    try { reply = remote ? await api.agent(text, state.loc.lat, state.loc.lng, history) : await localAgent(text, ctx) }
    catch { reply = await localAgent(text, ctx); reply.engine = 'on-device planner (backend unreachable)' }
    setMsgs(m => [...m, { role: 'assistant', text: reply.reply, reply }]); setBusy(false)
    if (reply.places?.length) onPlaces(reply.places)
  }

  return (
    <div className="sheet ask">
      <div className="sheet-head"><div><h2>Ask SunSpot</h2><small>{AWS_MODE ? 'Strands Agents + Amazon Bedrock (campus) · on-device planner elsewhere' : 'On-device planner'} · area: {state.campus.campus}</small></div>
        {msgs.length > 0 && <button className="link" onClick={() => setMsgs([])}>Clear</button>}</div>
      <div className="chat">
        {msgs.length === 0 && <div className="suggest">{SUGGEST.map(s => <button key={s} onClick={() => ask(s)}>{s}</button>)}</div>}
        {msgs.map((m, i) => <div key={i} className={`msg ${m.role}`}>
          <div className="bubble">{m.text}</div>
          {m.reply && <div className="trace">
            {m.reply.trace.map((t, j) => <details key={j}><summary><i>⚙</i>{TOOL_LABEL[t.tool] || t.tool} <code>{Object.entries(t.input || {}).map(([k, v]) => `${k}=${v}`).join(' ')}</code></summary><pre>{JSON.stringify(t.output, null, 1).slice(0, 1400)}</pre></details>)}
            <div className="trace-foot">
              <span className="pill">{m.reply.engine === 'bedrock' ? `Bedrock · ${m.reply.model}` : m.reply.engine}</span>
              {m.reply.places?.length > 0 && <button className="link" onClick={() => onPlaces(m.reply!.places, true)}><Icon name="pin" size={14} /> Show on map</button>}
              {m.reply.actions?.some(a => a.type === 'alert') && <span className="pill pill-sun"><Icon name="bell" size={13} /> alert scheduled</span>}
            </div>
          </div>}
        </div>)}
        {busy && <div className="msg assistant"><div className="bubble typing"><i /><i /><i /></div></div>}
        <div ref={end} />
      </div>
      <form className="composer" onSubmit={e => { e.preventDefault(); ask(input) }}>
        <input value={input} onChange={e => setInput(e.target.value)} placeholder="Where can I sit in the sun near my hostel?" />
        <button className="btn sun" disabled={busy || !input.trim()} aria-label="Send"><Icon name="send" /></button>
      </form>
    </div>
  )
}
