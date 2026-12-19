import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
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
import AuthSheet from './components/AuthSheet'
import { currentUser, signOut, me, deleteAccount, AUTH_ENABLED, type AuthUser } from './lib/auth'
import { getGoal, setGoal as storeGoal2 } from './lib/sunlog'
import { type SunSession, type LiveSession, getSessions, saveSessions, getLive, setLive as storeLive, tick, finish } from './lib/sunlog'
import Explore from './components/Explore'
import { loadDem, type Area } from './lib/area'
import type { ViewData } from './components/MapView'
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
  const [flyTarget, setFlyTarget] = useState<{ lat: number; lng: number; zoom?: number; n: number } | null>(null)
  const demCache = useRef<Record<string, any>>({})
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
  const [sessions, setSessions] = useState<SunSession[]>(getSessions)
  const [live, setLive] = useState<LiveSession | null>(getLive)
  const [user, setUser] = useState<AuthUser | null>(null)
  const [authOpen, setAuthOpen] = useState(false)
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

  // location: quick coarse fix, then live high-accuracy GPS; can be set manually from the map
  const [manualLoc, setManualLoc] = useState(false)
  const manualRef = useRef(false)
  manualRef.current = manualLoc
  const firstFix = useRef(true)
  const onFix = useCallback((p: GeolocationPosition) => {
    if (manualRef.current) return
    setLoc({ lat: p.coords.latitude, lng: p.coords.longitude, real: true, acc: Math.round(p.coords.accuracy) })
    if (firstFix.current) { firstFix.current = false; setFlyTarget({ lat: p.coords.latitude, lng: p.coords.longitude, zoom: 16.6, n: Date.now() }) }
  }, [])
  const locate = useCallback((fly = true) => {
    if (!navigator.geolocation) { notify('This browser has no location access. Tap your spot and "Set as my location".'); return }
    setManualLoc(false)
    navigator.geolocation.getCurrentPosition(p => { onFix(p); if (fly) setFlyTarget({ lat: p.coords.latitude, lng: p.coords.longitude, zoom: 16.8, n: Date.now() }) },
      e => notify(e.code === 1 ? 'Location blocked. Allow location for this site in browser settings (lock icon / aA), then tap 📍 again.' : 'Could not get location yet. Go near a window or outdoors, or tap your spot and "Set as my location".'),
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 120000 })
  }, [notify, onFix])
  useEffect(() => {
    if (!campus) return
    setLoc(l => l ?? { lat: 26.1915, lng: 91.6946, real: false })
    if (!navigator.geolocation) return
    navigator.geolocation.getCurrentPosition(onFix, () => {}, { enableHighAccuracy: false, timeout: 10000, maximumAge: 120000 })
    const id = navigator.geolocation.watchPosition(onFix, () => {}, { enableHighAccuracy: true, maximumAge: 10000, timeout: 30000 })
    return () => navigator.geolocation.clearWatch(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [campus == null])

  const areaId = campus?.id ?? 'iitg'
  const awsArea = AWS_MODE && areaId === 'iitg'
  const wxKey = campus ? `${campus.center[1].toFixed(1)},${campus.center[0].toFixed(1)}` : ''
  useEffect(() => {
    if (!campus) return
    fetchWeather(campus.center[1], campus.center[0]).then(w => {
      setWx(w)
      if (w?.__offsetMin != null && w.__offsetMin !== TZ_OFFSET_MIN) {
        setTzOffset(w.__offsetMin)
        setDate(istDateStr()); setMinute(Math.min(1080, Math.max(420, minutesOfDayIST(new Date()))))
      }
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wxKey])
  useEffect(() => { if (!awsArea) save('overrides.' + areaId, overrides) }, [overrides, areaId, awsArea])

  const IITG: [number, number] = [91.6928, 26.1944]
  const iitgCache = useRef<Promise<{ city: City; spots: Spot[]; wx: Wx | null }> | null>(null)
  const iitg = useCallback(() => {
    if (!iitgCache.current) iitgCache.current = Promise.all([fetch('/data/buildings.geojson').then(r => r.json()), fetch('/data/spots.json').then(r => r.json()), fetch('/data/dem.json').then(r => r.json()), fetchWeather(26.1944, 91.6928)])
      .then(([g, sp, d, w]) => ({ city: new City(g, AWS_MODE ? overrides : load('overrides.iitg', {}), d), spots: sp, wx: w }))
    return iitgCache.current
  }, [overrides])
  const onView = useCallback((v: ViewData) => {
    const near = distM(v.center[1], v.center[0], IITG[1], IITG[0]) < 2500
    if (near) {
      if (campus && campus.id !== 'iitg') { switchArea('iitg'); return }
      // fill campus gaps (e.g. Core 1-4, KV School) with Overture footprints (Google/Microsoft ML) that OSM lacks; G+3 per team
      if (v.source === 'overture' && campus?.geojson && city) {
        const base = campus.geojson.features.filter((f: any) => !String(f.id).startsWith('t'))
        const have = new Set(base.map((f: any) => f.id))
        const extras = v.geojson.features.filter((f: any) => {
          if (have.has(f.id)) return false
          const ring = f.geometry.coordinates[0]
          const cx = ring.reduce((a: number, p: number[]) => a + p[0], 0) / ring.length, cy = ring.reduce((a: number, p: number[]) => a + p[1], 0) / ring.length
          return !city.buildingAt(cx, cy) && !base.some((b: any) => { const r = b.geometry.coordinates[0]; return Math.abs(r[0][0] - cx) < 0.0004 && Math.abs(r[0][1] - cy) < 0.0004 && city.buildingAt(cx, cy) })
        }).map((f: any) => ({ ...f, properties: { ...f.properties, height: f.properties.height_source === 'estimated' ? 14.7 : f.properties.height, height_source: f.properties.height_source === 'estimated' ? 'team_reported' : f.properties.height_source, name: f.properties.name || '' } }))
        const prevExtra = campus.geojson.features.length - base.length
        if (extras.length > prevExtra + 3) {
          const merged = { type: 'FeatureCollection', features: [...base, ...extras] }
          setGeo(merged); setCampus(c => c ? { ...c, geojson: merged } : c)
        }
      }
      return
    }
    const id = `view:${v.center[1].toFixed(2)},${v.center[0].toFixed(2)}`
    setGeo(v.geojson); setSpots(v.spots)
    setCampus(c => ({ campus: c && c.id?.startsWith('view') ? c.campus : 'Map area', center: v.center, bbox: v.bbox, id, validated: false, geojson: v.geojson,
      stats: { buildings: v.geojson.features.length, tagged: v.geojson.features.filter((f: any) => f.properties.height_source !== 'estimated').length } }))
    setOverrides(o => (campus?.id === id ? o : load('overrides.' + id, {})))
    const dk = `${v.center[1].toFixed(2)},${v.center[0].toFixed(2)}`
    if (demCache.current[dk] !== undefined) setDem(demCache.current[dk])
    else { demCache.current[dk] = null; setDem(null); loadDem(v.center[1], v.center[0]).then(d => { demCache.current[dk] = d; setDem(d) }).catch(() => {}) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [campus?.id, campus?.geojson, city])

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
  useEffect(() => saveSessions(sessions), [sessions])
  // signed-in sync: pull profile + sessions, push local-only sessions
  useEffect(() => { if (AUTH_ENABLED) currentUser().then(u => u && setUser(u)) }, [])
  const synced = useRef(new Set<string>())
  useEffect(() => {
    if (!user) return
    me<{ profile: any; sessions: SunSession[] }>('', user.token).then(r => {
      r.sessions.forEach(x => synced.current.add(x.id))
      setSessions(local => { const byId = new Map(local.map(x => [x.id, x])); r.sessions.forEach(x => byId.set(x.id, x)); return [...byId.values()].sort((a, b) => a.start.localeCompare(b.start)) })
      if (r.profile?.goal) storeGoal2(r.profile.goal)
      else me('', user.token, { method: 'PUT', body: JSON.stringify({ goal: getGoal() }) }).catch(() => {})
    }).catch(() => notify('Could not reach your account. Your data is safe on this phone.'))
  }, [user, notify])
  useEffect(() => {
    if (!user) return
    sessions.filter(x => !synced.current.has(x.id)).forEach(x => { synced.current.add(x.id); me('/sessions', user.token, { method: 'POST', body: JSON.stringify(x) }).catch(() => synced.current.delete(x.id)) })
  }, [sessions, user])
  useEffect(() => storeLive(live), [live])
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

  // live sun session: verify every 30 s with the shadow engine + forecast at the current GPS position
  useEffect(() => {
    if (!live || !city || !loc) return
    const run = () => setLive(l => (l ? tick(l, city, wx, loc.lat, loc.lng) : l))
    run()
    const id = setInterval(run, 30000)
    document.addEventListener('visibilitychange', run)
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', run) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live?.id, city, wx, loc?.lat, loc?.lng])
  const startLive = useCallback(() => {
    if (!loc) return
    const t = new Date().toISOString()
    setLive({ id: 'l' + Date.now(), start: t, last: t, place: loc.real ? 'My location' : 'Map location', directMin: 0, outdoorMin: 0, energyWh: 0, uvMin: 0, lat: loc.lat, lng: loc.lng })
    navigator.wakeLock?.request('screen').catch(() => {})
    notify('Sun session started. Keep SunSpot open; we check every 30 s.', 'sun')
  }, [loc, notify])
  const stopLive = useCallback(() => {
    setLive(l => {
      if (l && city && loc) { const done = finish(tick(l, city, wx, loc.lat, loc.lng)); setSessions(x => [...x, done]); notify(`Session saved: ${done.directMin} min in direct sun`, 'sun') }
      return null
    })
  }, [city, wx, loc, notify])

  if (!city || !campus || !loc) return <div className="boot"><Logo /><p>Loading campus model…</p></div>

  const state: AppState = { city, cityVersion, campus, spots, mySpots, wx, date, minute, loc }

  return (
    <div className={`app tab-${tab}`}>
      <header className="topbar">
        <Logo />
        <div className="topbar-right">
          <button className="pill pill-user" onClick={() => (user ? setTab('field') : setAuthOpen(true))} title={user ? user.email : 'Sign in (optional)'}>{user ? '👤 ' + user.email.split('@')[0].slice(0, 10) : 'Sign in'}</button>
          <span className={`pill ${AWS_MODE ? 'pill-aws' : ''}`} title={AWS_MODE ? 'Connected to AWS backend' : 'Running fully on-device'}>
            {AWS_MODE ? 'AWS live' : 'Demo mode'}
          </span>
          <button className="pill pill-area" onClick={() => setExplore(true)} title="Explore anywhere"><Icon name="pin" size={12} /> {campus.campus.length > 22 ? campus.campus.slice(0, 22) + '…' : campus.campus} ▾</button>
        </div>
      </header>

      <main className="stage">
        <section className="map-wrap" hidden={tab !== 'map' && window.innerWidth < 900}>
          <MapView state={state} picked={picked} onPick={p => { setPicked(p); setTab('map') }} highlights={highlights} flash={flash}
            flyTarget={flyTarget} onView={onView} onLocate={() => locate(false)} />
          <TimeBar state={state} setDate={setDate} setMinute={setMinute} />
        </section>
        <aside className="panel">
          {tab === 'map' && <PointSheet state={state} picked={picked} setMyLocation={p => { setManualLoc(true); setLoc({ ...p, real: true, manual: true }); setPicked(null); notify('Location set. Your GPS is paused (tap "Use GPS" to resume).') }}
            useGps={manualLoc ? () => { setManualLoc(false); notify('Using live GPS again') } : undefined}
            farAway={loc.real && distM(loc.lat, loc.lng, campus.center[1], campus.center[0]) > 2500 ? () => setFlyTarget({ lat: loc.lat, lng: loc.lng, zoom: 16.8, n: Date.now() }) : undefined} onClose={() => setPicked(null)} report={report} scheduleAlert={scheduleAlert}
            notify={notify} onSave={s => { setMySpots(x => [...x, s]); if (AWS_MODE) api.saveSpot(s).catch(() => {}); notify(`Saved “${s.name}”`) }}
            onAsk={() => setTab('ask')} />}
          {tab === 'scan' && <ScanView state={state} notify={notify} scheduleAlert={scheduleAlert}
            onSave={s => { setMySpots(x => [...x.filter(y => y.id !== s.id), s]); if (AWS_MODE) api.saveSpot(s).catch(() => {}); notify(`Saved “${s.name}” with horizon scan`) }} />}
          {tab === 'ask' && <AskView state={state} scheduleAlert={scheduleAlert} iitg={iitg}
            onSwitchIitg={() => { if (campus.id !== 'iitg') { switchArea('iitg'); setFlyTarget({ lat: 26.1922, lng: 91.6935, zoom: 16.2, n: Date.now() }) } }} onPlaces={(p, go) => { setHighlights(p); if (go) setTab('map') }} />}
          {tab === 'field' && <FieldView state={state} sessions={sessions} setSessions={setSessions} live={live} startLive={startLive} stopLive={stopLive} notify={notify} user={user} onSignIn={() => setAuthOpen(true)} onSignOut={() => { signOut(); setUser(null); notify('Signed out. Your data stays on this phone.') }}
          onDelete={() => user && deleteAccount(user.token).then(() => { setUser(null); notify('Account deleted.') }).catch(e => notify('Delete failed: ' + e.message))} obs={obs} setObs={setObs} alerts={alerts} report={report} overrides={overrides}
            resetHeights={async () => { if (AWS_MODE) await api.resetHeights().catch(() => {}); setOverrides({}); notify('Heights reset to OSM baseline') }}
            mySpots={mySpots} removeSpot={id => setMySpots(x => x.filter(s => s.id !== id))} />}
        </aside>
      </main>

      <nav className="tabs">
        {([['map', 'map', 'Map'], ['scan', 'scan', 'Scan'], ['ask', 'spark', 'Ask'], ['field', 'sun', 'Me']] as const).map(([k, ic, label]) =>
          <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}><Icon name={ic} /><span>{label}</span></button>)}
      </nav>
      {toast && <div className={`toast toast-${toast.tone}`}>{toast.text}</div>}
      {explore && <Explore current={campus} loc={loc} onClose={() => setExplore(false)} onLocate={() => { setExplore(false); locate() }}
        onPick={() => { setExplore(false); switchArea('iitg'); setFlyTarget({ lat: 26.1922, lng: 91.6935, zoom: 16.2, n: Date.now() }) }}
        onFly={(name, lat, lng) => { setExplore(false); setCampus(c => c ? { ...c, campus: name } : c); setFlyTarget({ lat, lng, zoom: 16.4, n: Date.now() }); notify(`Flying to ${name}. Buildings load as tiles arrive.`) }} />}
      {authOpen && <AuthSheet onClose={() => setAuthOpen(false)} onUser={u => { setUser(u); setAuthOpen(false); notify(`Signed in as ${u.email}. Syncing your sun log…`, 'sun') }} />}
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
