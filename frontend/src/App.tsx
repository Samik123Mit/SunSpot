import { useCallback, useEffect, useMemo, useState } from 'react'
import { City, applyReport, type Correction } from './engine/city'
import { istDateStr, minutesOfDayIST, atMinute, setTzOffset, TZ_OFFSET_MIN } from './engine/solar'
import { fetchWeather, type Wx } from './engine/weather'
import type { Spot } from './engine/planner'
import { api, AWS_MODE, type Alert } from './lib/api'
import { load, save } from './lib/storage'
import MapView from './components/MapView'
import TimeBar from './components/TimeBar'
import PointSheet from './components/PointSheet'
import ScanView from './components/ScanView'
import AskView from './components/AskView'
import FieldView from './components/FieldView'
import { Logo, Icon } from './components/ui'
import Onboarding from './components/Onboarding'
import Explore from './components/Explore'
import type { Area } from './lib/area'
import { distM } from './engine/planner'

export type Tab = 'map' | 'scan' | 'ask' | 'field'
export interface Obs { id: string; time: string; lat: number; lng: number; observed: 'sunny' | 'shady'; predicted: 'sunny' | 'shady'; agree: boolean; kind: string; change?: string }
export interface LocalAlert extends Alert { local?: boolean }
export interface Campus { campus: string; center: [number, number]; bbox: [number, number, number, number]; id?: string; validated?: boolean; geojson?: any; stats?: Area['stats'] }

export interface AppState {
  city: City; cityVersion: number; campus: Campus; spots: Spot[]; mySpots: Spot[]; wx: Wx | null
  date: string; minute: number; loc: { lat: number; lng: number; real: boolean; acc?: number; manual?: boolean }
}

export default function App() {
  const [geo, setGeo] = useState<any>(null)
  const [dem, setDem] = useState<any>(null)
  const [campus, setCampus] = useState<Campus | null>(null)
  const [spots, setSpots] = useState<Spot[]>([])
  const [overrides, setOverrides] = useState<Record<string, number>>(() => AWS_MODE ? {} : load('overrides.iitg', load('overrides', {})))
  const [explore, setExplore] = useState(false)
  const [date, setDate] = useState(istDateStr())
  const [minute, setMinute] = useState(() => Math.min(1080, Math.max(420, minutesOfDayIST(new Date()))))
  const [wx, setWx] = useState<Wx | null>(null)
  const [loc, setLoc] = useState<AppState['loc'] | null>(null)
  const [tab, setTab] = useState<Tab>('map')
  const [picked, setPicked] = useState<{ lat: number; lng: number } | null>(null)
  const [highlights, setHighlights] = useState<{ name: string; lat: number; lng: number }[]>([])
  const [mySpots, setMySpots] = useState<Spot[]>(() => load('mySpots', []))
  const [alerts, setAlerts] = useState<LocalAlert[]>(() => load('alerts', []))
  const [obs, setObs] = useState<Obs[]>(() => load('obs', []))
  const [toast, setToast] = useState<{ text: string; tone?: 'sun' | 'info' } | null>(null)
  const [flash, setFlash] = useState<string | null>(null)
  const [onb, setOnb] = useState(() => !load('onboarded', false))

  useEffect(() => {
    Promise.all([fetch('/data/buildings.geojson').then(r => r.json()), fetch('/data/campus.json').then(r => r.json()), fetch('/data/spots.json').then(r => r.json())])
      .then(([g, c, s]) => { setGeo(g); setCampus({ ...c, id: 'iitg', validated: true, geojson: g }); setSpots(s) })
    fetch('/data/dem.json').then(r => r.ok ? r.json() : null).then(setDem).catch(() => {})
  }, [])

  const city = useMemo(() => geo ? new City(geo, overrides, dem) : null, [geo, overrides, dem])
  const cityVersion = useMemo(() => Object.values(overrides).reduce((a, b) => a + b, 0) + Object.keys(overrides).length, [overrides])

  const notify = useCallback((text: string, tone: 'sun' | 'info' = 'info') => {
    setToast({ text, tone }); setTimeout(() => setToast(null), 4200)
  }, [])

  // location: live GPS anywhere (watch), else campus demo point; can be set manually from the map
  const [manualLoc, setManualLoc] = useState(false)
  useEffect(() => {
    if (!campus) return
    setLoc(l => l ?? { lat: 26.1915, lng: 91.6946, real: false })
    if (!navigator.geolocation) return
    const id = navigator.geolocation.watchPosition(p => {
      if (manualLoc) return
      setLoc({ lat: p.coords.latitude, lng: p.coords.longitude, real: true, acc: Math.round(p.coords.accuracy) })
    }, e => notify(`Location: ${e.message || 'permission denied'}. Tap the map and "Set as my location".`), { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 })
    return () => navigator.geolocation.clearWatch(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [campus, manualLoc])

  const areaId = campus?.id ?? 'iitg'
  const awsArea = AWS_MODE && areaId === 'iitg'
  useEffect(() => {
    if (!campus) return
    setWx(null)
    fetchWeather(campus.center[1], campus.center[0]).then(w => {
      setWx(w)
      if (w?.__offsetMin != null && w.__offsetMin !== TZ_OFFSET_MIN) {
        setTzOffset(w.__offsetMin)
        setDate(istDateStr()); setMinute(Math.min(1080, Math.max(420, minutesOfDayIST(new Date()))))
      }
    })
  }, [campus])
  useEffect(() => { if (!awsArea) save('overrides.' + areaId, overrides) }, [overrides, areaId, awsArea])

  const switchArea = useCallback((a: Area | 'iitg') => {
    setPicked(null); setHighlights([])
    if (a === 'iitg') {
      Promise.all([fetch('/data/buildings.geojson').then(r => r.json()), fetch('/data/campus.json').then(r => r.json()), fetch('/data/spots.json').then(r => r.json()), fetch('/data/dem.json').then(r => r.json())])
        .then(([g, c, sp, d]) => {
          setGeo(g); setDem(d); setSpots(sp); setCampus({ ...c, id: 'iitg', validated: true, geojson: g })
          if (AWS_MODE) api.overrides().then(r => setOverrides(r.overrides)).catch(() => setOverrides({})); else setOverrides(load('overrides.iitg', {}))
        })
      return
    }
    setGeo(a.geojson); setDem(a.dem); setSpots(a.spots); setOverrides(load('overrides.' + a.id, {}))
    setCampus({ campus: a.name, center: a.center, bbox: a.bbox, id: a.id, validated: false, geojson: a.geojson, stats: a.stats })
    notify(`${a.name}: ${a.stats?.buildings ?? 0} buildings, ${a.spots.length} open spaces loaded`, 'sun')
  }, [notify])
  useEffect(() => save('mySpots', mySpots), [mySpots])
  useEffect(() => save('alerts', alerts), [alerts])
  useEffect(() => save('obs', obs), [obs])
  useEffect(() => { if (AWS_MODE) api.overrides().then(r => setOverrides(r.overrides)).catch(() => {}) }, [])


  // alerts: AWS = EventBridge Scheduler -> SNS, polled here; demo = local timers
  useEffect(() => {
    const tick = async () => {
      let list = alerts
      if (AWS_MODE) { try { const remote = await api.alerts(); list = mergeAlerts(alerts, remote) } catch { /* offline */ } }
      const now = Date.now()
      let changed = false
      list = list.map(a => {
        const due = new Date(a.at).getTime() <= now
        if ((a.status === 'fired' && !(a as any).shown) || (a.local && a.status === 'scheduled' && due)) {
          changed = true
          fireNotification(a.title, a.body)
          notify(`☀ ${a.title}`, 'sun')
          return { ...a, status: 'fired', shown: true } as LocalAlert
        }
        return a
      })
      if (changed || list.length !== alerts.length) setAlerts(list)
    }
    const id = setInterval(tick, 20000)
    return () => clearInterval(id)
  }, [alerts, notify])

  const scheduleAlert = useCallback(async (atMin: number, d: string, title: string, body: string, lat: number, lng: number) => {
    const at = atMinute(d, atMin).toISOString()
    if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission()
    let a: LocalAlert
    if (AWS_MODE) {
      try { a = await api.createAlert({ at, title, body, lat, lng }) } catch { a = { id: 'l' + Date.now(), at, title, body, status: 'scheduled', lat, lng, local: true } }
    } else a = { id: 'l' + Date.now(), at, title, body, status: 'scheduled', lat, lng, local: true }
    setAlerts(x => [...x, a])
    return a
  }, [])

  const report = useCallback(async (lat: number, lng: number, observed: 'sunny' | 'shady', kind = 'report', when = new Date(), z = 0) => {
    if (!city) return null
    const clone = new City(geo, overrides, dem)
    let res: Correction = applyReport(clone, lng, lat, when, observed, z)
    if (awsArea) {
      try {
        if (!awsArea) throw new Error('local area')
        const r = await api.report({ lat, lng, time: when.toISOString(), observed, kind, z })
        const ch = r.change ? (r.change.type === 'height'
          ? { type: 'height' as const, buildingId: r.change.building_id, building: r.change.building, oldHeight: r.change.old_height, newHeight: r.change.new_height }
          : { type: 'unmodelled' as const, note: r.change.note }) : null
        res = { ...res, predicted: r.predicted, agree: r.agree, change: ch }
        const o = await api.overrides(); setOverrides(o.overrides)
      } catch { /* fall back to local learning */ if (res.change?.type === 'height') setOverrides(o => ({ ...o, [(res.change as any).buildingId]: (res.change as any).newHeight })) }
    } else if (res.change?.type === 'height') {
      const ch = res.change
      setOverrides(o => ({ ...o, [ch.buildingId]: ch.newHeight }))
    }
    if (res.change?.type === 'height') { setFlash(res.change.buildingId); setTimeout(() => setFlash(null), 3500) }
    const entry: Obs = { id: 'o' + Date.now(), time: when.toISOString(), lat, lng, observed, predicted: res.predicted, agree: res.agree, kind,
      change: res.change?.type === 'height' ? `${res.change.building}: ${res.change.oldHeight} → ${res.change.newHeight} m` : res.change?.type === 'unmodelled' ? 'unmodelled obstacle' : undefined }
    setObs(x => [entry, ...x])
    return res
  }, [city, geo, overrides, dem, awsArea])

  if (!city || !campus || !loc) return <div className="boot"><Logo /><p>Loading campus model…</p></div>

  const state: AppState = { city, cityVersion, campus, spots, mySpots, wx, date, minute, loc }

  return (
    <div className={`app tab-${tab}`}>
      <header className="topbar">
        <Logo />
        <div className="topbar-right">
          <span className={`pill ${AWS_MODE ? 'pill-aws' : ''}`} title={AWS_MODE ? 'Connected to AWS backend' : 'Running fully on-device'}>
            {AWS_MODE ? 'AWS live' : 'Demo mode'}
          </span>
          <button className="pill pill-area" onClick={() => setExplore(true)} title="Explore anywhere"><Icon name="pin" size={12} /> {campus.campus.length > 22 ? campus.campus.slice(0, 22) + '…' : campus.campus} ▾</button>
        </div>
      </header>

      <main className="stage">
        <section className="map-wrap" hidden={tab !== 'map' && window.innerWidth < 900}>
          <MapView state={state} picked={picked} onPick={p => { setPicked(p); setTab('map') }} highlights={highlights} flash={flash} />
          <TimeBar state={state} setDate={setDate} setMinute={setMinute} />
        </section>
        <aside className="panel">
          {tab === 'map' && <PointSheet state={state} picked={picked} setMyLocation={p => { setManualLoc(true); setLoc({ ...p, real: true, manual: true }); setPicked(null); notify('Location set. Your GPS is paused (tap "Use GPS" to resume).') }}
            useGps={manualLoc ? () => { setManualLoc(false); notify('Using live GPS again') } : undefined}
            farAway={loc.real && distM(loc.lat, loc.lng, campus.center[1], campus.center[0]) > 2500 ? () => setExplore(true) : undefined} onClose={() => setPicked(null)} report={report} scheduleAlert={scheduleAlert}
            notify={notify} onSave={s => { setMySpots(x => [...x, s]); if (AWS_MODE) api.saveSpot(s).catch(() => {}); notify(`Saved “${s.name}”`) }}
            onAsk={() => setTab('ask')} />}
          {tab === 'scan' && <ScanView state={state} notify={notify} scheduleAlert={scheduleAlert}
            onSave={s => { setMySpots(x => [...x.filter(y => y.id !== s.id), s]); if (AWS_MODE) api.saveSpot(s).catch(() => {}); notify(`Saved “${s.name}” with horizon scan`) }} />}
          {tab === 'ask' && <AskView state={state} scheduleAlert={scheduleAlert} onPlaces={p => { setHighlights(p); if (window.innerWidth < 900) setTab('map') }} />}
          {tab === 'field' && <FieldView state={state} obs={obs} setObs={setObs} alerts={alerts} report={report} overrides={overrides}
            resetHeights={async () => { if (AWS_MODE) await api.resetHeights().catch(() => {}); setOverrides({}); notify('Heights reset to OSM baseline') }}
            mySpots={mySpots} removeSpot={id => setMySpots(x => x.filter(s => s.id !== id))} />}
        </aside>
      </main>

      <nav className="tabs">
        {([['map', 'map', 'Map'], ['scan', 'scan', 'Scan'], ['ask', 'spark', 'Ask'], ['field', 'check', 'Field']] as const).map(([k, ic, label]) =>
          <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}><Icon name={ic} /><span>{label}</span></button>)}
      </nav>
      {toast && <div className={`toast toast-${toast.tone}`}>{toast.text}</div>}
      {explore && <Explore current={campus} loc={loc} onClose={() => setExplore(false)} onPick={a => { setExplore(false); switchArea(a) }} />}
      {onb && <Onboarding onDone={() => { setOnb(false); save('onboarded', true) }} />}
    </div>
  )
}

function mergeAlerts(local: LocalAlert[], remote: Alert[]): LocalAlert[] {
  const byId = new Map(local.map(a => [a.id, a]))
  for (const r of remote) byId.set(r.id, { ...(byId.get(r.id) || {}), ...r, shown: (byId.get(r.id) as any)?.shown } as LocalAlert)
  return [...byId.values()].sort((a, b) => a.at.localeCompare(b.at))
}

function fireNotification(title: string, body: string) {
  try { if ('Notification' in window && Notification.permission === 'granted') new Notification(title, { body, icon: '/icon.svg' }) } catch { /* ignore */ }
  try { navigator.vibrate?.([120, 60, 120]) } catch { /* ignore */ }
}
