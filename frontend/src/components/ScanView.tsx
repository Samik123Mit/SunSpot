import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { AppState } from '../App'
import type { Horizon } from '../engine/city'
import { timeline, windows, dryingScore, type Spot } from '../engine/planner'
import { sunPosition, atMinute, fmtMin, istDateStr, minutesOfDayIST } from '../engine/solar'
import SunDial from './SunDial'
import { DayRibbon, Icon } from './ui'

type Mode = 'intro' | 'camera' | 'editor'
const DIRS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW']
const PRESETS: Record<string, number[]> = {
  'Open rooftop': [3, 3, 4, 3, 2, 3, 4, 3],
  'Hostel courtyard': [35, 30, 28, 22, 25, 30, 32, 35],
  'South balcony': [70, 70, 55, 12, 6, 12, 55, 70],
  'North window': [10, 20, 60, 75, 80, 75, 60, 20],
}

interface Props { state: AppState; notify: (t: string, tone?: 'sun' | 'info') => void; onSave: (s: Spot) => void
  scheduleAlert: (atMin: number, d: string, title: string, body: string, lat: number, lng: number) => Promise<any> }

export default function ScanView({ state, notify, onSave, scheduleAlert }: Props) {
  const { city, wx, loc } = state
  const [mode, setMode] = useState<Mode>('intro')
  const [horizon, setHorizon] = useState<Horizon>([])
  const [pos, setPos] = useState({ lat: loc.lat, lng: loc.lng, real: loc.real })
  const [name, setName] = useState('My balcony')
  const [useBuildings, setUseBuildings] = useState(false)
  const date = istDateStr(), tomorrow = istDateStr(new Date(Date.now() + 86400000))

  useEffect(() => {
    navigator.geolocation?.getCurrentPosition(p => setPos({ lat: p.coords.latitude, lng: p.coords.longitude, real: true }), () => {}, { enableHighAccuracy: true })
  }, [])

  const tl = useMemo(() => timeline(city, pos.lat, pos.lng, date, 300, 1110, 5, wx, horizon, ), [city, pos, date, wx, horizon])
  const tlNoCity = useMemo(() => timeline({ buildingAt: () => undefined, blocker: () => null } as any, pos.lat, pos.lng, date, 300, 1110, 5, wx, horizon), [pos, date, wx, horizon])
  const samples = useBuildings ? tl : tlNoCity
  const tlTom = useMemo(() => timeline(useBuildings ? city : { buildingAt: () => undefined, blocker: () => null } as any, pos.lat, pos.lng, tomorrow, 300, 1110, 5, wx, horizon), [city, pos, tomorrow, wx, horizon, useBuildings])
  const win = windows(samples), winTom = windows(tlTom)
  const dry = dryingScore(samples, wx, date)
  const nowM = minutesOfDayIST(new Date())
  const next = win.find(w => w.s > nowM + 10)

  return (
    <div className="sheet scan">
      <div className="sheet-head"><div><h2>Scan your spot</h2><small>Balcony, window, terrace: map the sky your spot can actually see.</small></div></div>

      {mode === 'intro' && <div className="scan-intro">
        <p>Maps can't see trees, hills or your neighbour's water tank. Point your phone at the skyline and SunSpot overlays the sun's path for today, then measures what blocks it.</p>
        <div className="btn-row">
          <button className="btn sun" onClick={() => setMode('camera')}><Icon name="scan" /> Start camera scan</button>
          <button className="btn ghost" onClick={() => setMode('editor')}>Sky editor (laptop)</button>
        </div>
        <small className="muted">Camera + motion sensors need HTTPS. Nothing leaves your phone.</small>
      </div>}

      {mode === 'camera' && <ARCamera lat={pos.lat} lng={pos.lng} date={date} horizon={horizon} setHorizon={setHorizon} onExit={() => setMode('editor')} notify={notify} />}
      {mode === 'editor' && <SkyEditor horizon={horizon} setHorizon={setHorizon} />}

      {mode !== 'intro' && <>
        <div className="scan-result">
          <SunDial lat={pos.lat} lng={pos.lng} date={date} horizon={horizon} blocked={useBuildings ? (m => { const s = tl.find(x => x.m === m); return !!s && !s.geo && s.why !== 'night' && !String(s.why).includes('horizon') }) : undefined} />
          <div className="scan-stats">
            <div className="stat big"><b>{win.length ? `${win[0].start}–${win[win.length - 1].end}` : 'No sun'}</b><span>direct sun today ({win.reduce((a, w) => a + w.minutes, 0)} min)</span></div>
            <div className="windows">{win.map(w => <span key={w.s} className="win">{w.start}–{w.end}</span>)}</div>
            <small>Tomorrow: {winTom.length ? winTom.map(w => `${w.start}–${w.end}`).join(', ') : 'none'}</small>
            <small>Drying score {dry.score}/100 · {dry.label}</small>
            <label className="check"><input type="checkbox" checked={useBuildings} onChange={e => setUseBuildings(e.target.checked)} /> Also apply mapped building shadows</label>
          </div>
        </div>
        <DayRibbon samples={samples} nowMin={nowM} />
        <p className="note">{horizon.length} horizon points · {pos.real ? 'GPS location' : 'campus demo location'} ({pos.lat.toFixed(4)}, {pos.lng.toFixed(4)}) · weather {wx ? 'fog/cloud-aware' : 'offline'}</p>
        <div className="save-row">
          <input value={name} onChange={e => setName(e.target.value)} placeholder="Spot name" />
          <button className="btn sun" disabled={!name.trim() || !horizon.length} onClick={() => onSave({ id: 'scan-' + name.trim().toLowerCase().replace(/\W+/g, '-'), name: name.trim(), lat: pos.lat, lng: pos.lng, horizon })}><Icon name="save" /> Save</button>
          <button className="btn" disabled={!next} onClick={async () => { if (next) { await scheduleAlert(next.s - 10, date, `Sun on ${name} in 10 min`, `Direct sun ${next.start}–${next.end}.`, pos.lat, pos.lng); notify(`Alert set for ${fmtMin(next.s - 10)}`, 'sun') } }}><Icon name="bell" /></button>
        </div>
      </>}
    </div>
  )
}

// ---------------- AR camera ----------------
function useOrientation(active: boolean) {
  const [o, setO] = useState<{ heading: number; pitch: number; ok: boolean; absolute: boolean }>({ heading: 0, pitch: 0, ok: false, absolute: false })
  const sm = useRef({ h: 0, p: 0, init: false })
  useEffect(() => {
    if (!active) return
    const onEv = (e: DeviceOrientationEvent & { webkitCompassHeading?: number }) => {
      if (e.beta == null) return
      let heading: number, absolute = false
      if (e.webkitCompassHeading != null) { heading = e.webkitCompassHeading; absolute = true }
      else { heading = (360 - (e.alpha ?? 0)) % 360; absolute = (e as any).absolute === true || e.type === 'deviceorientationabsolute' }
      const pitch = e.beta - 90
      const s = sm.current
      if (!s.init) { s.h = heading; s.p = pitch; s.init = true }
      const dh = ((heading - s.h + 540) % 360) - 180
      s.h = (s.h + dh * 0.25 + 360) % 360; s.p = s.p + (pitch - s.p) * 0.25
      setO({ heading: s.h, pitch: s.p, ok: true, absolute })
    }
    const evName = 'ondeviceorientationabsolute' in window ? 'deviceorientationabsolute' : 'deviceorientation'
    window.addEventListener(evName, onEv as any, true)
    return () => window.removeEventListener(evName, onEv as any, true)
  }, [active])
  return o
}

function ARCamera({ lat, lng, date, horizon, setHorizon, onExit, notify }: { lat: number; lng: number; date: string; horizon: Horizon; setHorizon: (h: Horizon | ((h: Horizon) => Horizon)) => void; onExit: () => void; notify: (t: string) => void }) {
  const video = useRef<HTMLVideoElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const [started, setStarted] = useState(false)
  const [err, setErr] = useState('')
  const [offset, setOffset] = useState(0)
  const [vfov, setVfov] = useState(62)
  const o = useOrientation(started)
  const heading = (o.heading + offset + 360) % 360

  const start = async () => {
    try {
      const DOE = (window as any).DeviceOrientationEvent
      if (DOE?.requestPermission) { const r = await DOE.requestPermission(); if (r !== 'granted') throw new Error('Motion permission denied') }
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 } }, audio: false })
      video.current!.srcObject = stream
      await video.current!.play()
      setStarted(true)
    } catch (e: any) { setErr(e.message || String(e)) }
  }
  useEffect(() => () => { (video.current?.srcObject as MediaStream | null)?.getTracks().forEach(t => t.stop()) }, [])

  // camera basis from heading/pitch
  const basis = useCallback(() => {
    const h = heading * Math.PI / 180, p = o.pitch * Math.PI / 180
    const f = [Math.sin(h), Math.cos(h), 0], r = [Math.cos(h), -Math.sin(h), 0], u = [0, 0, 1]
    const fw = f.map((v, i) => v * Math.cos(p) + u[i] * Math.sin(p)), up = f.map((v, i) => -v * Math.sin(p) + u[i] * Math.cos(p))
    return { fw, up, r }
  }, [heading, o.pitch])
  const project = useCallback((az: number, alt: number, W: number, H: number) => {
    const a = az * Math.PI / 180, e = alt * Math.PI / 180
    const d = [Math.sin(a) * Math.cos(e), Math.cos(a) * Math.cos(e), Math.sin(e)]
    const { fw, up, r } = basis()
    const z = d[0] * fw[0] + d[1] * fw[1] + d[2] * fw[2]
    if (z <= 0.05) return null
    const F = (H / 2) / Math.tan(vfov * Math.PI / 360)
    return [W / 2 + F * (d[0] * r[0] + d[1] * r[1]) / z, H / 2 - F * (d[0] * up[0] + d[1] * up[1] + d[2] * up[2]) / z]
  }, [basis, vfov])
  const unproject = useCallback((X: number, Y: number, W: number, H: number) => {
    const F = (H / 2) / Math.tan(vfov * Math.PI / 360)
    const x = (X - W / 2) / F, y = -(Y - H / 2) / F
    const { fw, up, r } = basis()
    const d = [0, 1, 2].map(i => r[i] * x + up[i] * y + fw[i])
    const n = Math.hypot(...d)
    return { az: (Math.atan2(d[0], d[1]) * 180 / Math.PI + 360) % 360, alt: Math.asin(d[2] / n) * 180 / Math.PI }
  }, [basis, vfov])

  // overlay
  useEffect(() => {
    const cv = canvas.current
    if (!cv || !started) return
    const W = cv.clientWidth, H = cv.clientHeight
    cv.width = W * devicePixelRatio; cv.height = H * devicePixelRatio
    const ctx = cv.getContext('2d')!
    ctx.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0)
    ctx.clearRect(0, 0, W, H)
    // sun path
    ctx.lineWidth = 3; ctx.strokeStyle = '#FDE047'; ctx.shadowColor = 'rgba(0,0,0,.6)'; ctx.shadowBlur = 4
    ctx.beginPath(); let pen = false
    for (let m = 300; m <= 1110; m += 5) {
      const { alt, az } = sunPosition(atMinute(date, m), lat, lng)
      const p = alt > -1 ? project(az, alt, W, H) : null
      if (!p) { pen = false; continue }
      if (pen) ctx.lineTo(p[0], p[1]); else ctx.moveTo(p[0], p[1]); pen = true
    }
    ctx.stroke()
    ctx.font = '600 13px system-ui'; ctx.fillStyle = '#fff'
    for (let h = 6; h <= 17; h++) {
      const { alt, az } = sunPosition(atMinute(date, h * 60), lat, lng)
      const p = alt > -1 ? project(az, alt, W, H) : null
      if (!p) continue
      ctx.beginPath(); ctx.arc(p[0], p[1], 5, 0, 7); ctx.fillStyle = '#F97316'; ctx.fill()
      ctx.fillStyle = '#fff'; ctx.fillText(`${h > 12 ? h - 12 : h}${h >= 12 ? 'pm' : 'am'}`, p[0] + 8, p[1] - 6)
    }
    const now = sunPosition(new Date(), lat, lng)
    const ps = now.alt > -1 ? project(now.az, now.alt, W, H) : null
    if (ps) { ctx.beginPath(); ctx.arc(ps[0], ps[1], 14, 0, 7); ctx.fillStyle = 'rgba(253,224,71,.9)'; ctx.fill(); ctx.fillStyle = '#0F172A'; ctx.fillText('now', ps[0] - 12, ps[1] + 4) }
    // horizon
    ctx.shadowBlur = 0; ctx.strokeStyle = '#38BDF8'; ctx.lineWidth = 2.5; ctx.beginPath(); pen = false
    for (const [az, alt] of [...horizon].sort((a, b) => a[0] - b[0])) {
      const p = project(az, alt, W, H)
      if (!p) { pen = false; continue }
      ctx.fillStyle = '#38BDF8'; ctx.fillRect(p[0] - 3, p[1] - 3, 6, 6)
      if (pen) ctx.lineTo(p[0], p[1]); else ctx.moveTo(p[0], p[1]); pen = true
    }
    ctx.stroke()
    // horizon line (alt 0) + crosshair
    ctx.strokeStyle = 'rgba(255,255,255,.35)'; ctx.setLineDash([6, 6]); ctx.beginPath(); pen = false
    for (let az = heading - 60; az <= heading + 60; az += 3) { const p = project(az, 0, W, H); if (!p) continue; if (pen) ctx.lineTo(p[0], p[1]); else ctx.moveTo(p[0], p[1]); pen = true }
    ctx.stroke(); ctx.setLineDash([])
    ctx.strokeStyle = '#fff'; ctx.beginPath(); ctx.moveTo(W / 2 - 10, H / 2); ctx.lineTo(W / 2 + 10, H / 2); ctx.moveTo(W / 2, H / 2 - 10); ctx.lineTo(W / 2, H / 2 + 10); ctx.stroke()
  }, [started, heading, o.pitch, vfov, horizon, date, lat, lng, project])

  const tap = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    const { az, alt } = unproject(e.clientX - r.left, e.clientY - r.top, r.width, r.height)
    setHorizon(h => [...h.filter(([a]) => Math.abs(((a - az + 540) % 360) - 180) > 2), [Math.round(az * 10) / 10, Math.max(0, Math.round(alt * 10) / 10)]])
  }

  // computer vision: sky segmentation -> skyline per column
  const autoSkyline = () => {
    const v = video.current!, cv = canvas.current!
    const W = cv.clientWidth, H = cv.clientHeight
    const vw = v.videoWidth, vh = v.videoHeight
    const s = Math.max(W / vw, H / vh), cw = W / s, ch = H / s
    const sx = (vw - cw) / 2, sy = (vh - ch) / 2
    const GW = 96, GH = Math.round(96 * H / W)
    const off = document.createElement('canvas'); off.width = GW; off.height = GH
    const g = off.getContext('2d')!; g.drawImage(v, sx, sy, cw, ch, 0, 0, GW, GH)
    const d = g.getImageData(0, 0, GW, GH).data
    const px = (x: number, y: number) => { const i = (y * GW + x) * 4; return [d[i], d[i + 1], d[i + 2]] }
    // reference sky = brightest-bluish pixels of the top band
    const top: number[][] = []
    for (let y = 0; y < Math.max(2, GH * 0.08); y++) for (let x = 0; x < GW; x++) top.push(px(x, y))
    top.sort((a, b) => (b[0] + b[1] + b[2]) - (a[0] + a[1] + a[2]))
    const ref = top.slice(0, Math.max(5, top.length >> 2)).reduce((a, c) => a.map((v, i) => v + c[i] / Math.max(5, top.length >> 2)), [0, 0, 0])
    const refL = (ref[0] + ref[1] + ref[2]) / 3
    const isSky = ([r, gg, b]: number[]) => {
      const L = (r + gg + b) / 3
      return Math.hypot(r - ref[0], gg - ref[1], b - ref[2]) < 55 || (L > refL * 0.88 && b >= r - 12)
    }
    if (refL < 70) { notify('Too dark for auto-detect. Tap skyline points instead.'); return }
    const pts: Horizon = []
    for (let x = 2; x < GW; x += 4) {
      let yEdge = GH - 1, run = 0
      for (let y = 0; y < GH; y++) {
        if (!isSky(px(x, y))) { if (++run >= 3) { yEdge = y - 2; break } } else run = 0
      }
      const { az, alt } = unproject((x + 0.5) / GW * W, (Math.max(0, yEdge) + 0.5) / GH * H, W, H)
      pts.push([Math.round(az * 10) / 10, Math.max(0, Math.round(alt * 10) / 10)])
    }
    const azs = pts.map(p => p[0])
    const lo = Math.min(...azs), hi = Math.max(...azs), wraps = hi - lo > 180
    setHorizon(h => [...h.filter(([a]) => wraps ? true : (a < lo - 1 || a > hi + 1)), ...pts])
    notify(`Detected skyline: ${pts.length} points`)
  }

  const sunNow = sunPosition(new Date(), lat, lng)
  return (
    <div className="ar">
      <video ref={video} playsInline muted className="ar-video" />
      <canvas ref={canvas} className="ar-overlay" onPointerDown={started ? tap : undefined} />
      {!started && <div className="ar-start">
        <button className="btn sun" onClick={start}><Icon name="scan" /> Allow camera + motion</button>
        {err && <p className="err">{err}. Use the sky editor instead. <button className="link" onClick={onExit}>Open editor</button></p>}
      </div>}
      {started && <>
        <div className="ar-hud">
          <span>{Math.round(heading)}° {DIRS[Math.round(heading / 45) % 8]} · tilt {Math.round(o.pitch)}°</span>
          {!o.ok && <span className="warn">No motion sensor data</span>}
          {o.ok && !o.absolute && <span className="warn">Compass not absolute: align with sun</span>}
        </div>
        <div className="ar-actions">
          <button onClick={autoSkyline}>Auto skyline</button>
          <button disabled={sunNow.alt <= 0} onClick={() => { setOffset(((sunNow.az - o.heading) % 360 + 360) % 360); notify('Compass aligned to the sun') }} title="Point the crosshair at the sun (don't stare), then tap">Align to sun</button>
          <button onClick={() => setHorizon([])}>Clear</button>
          <label>FOV <input type="range" min={40} max={80} value={vfov} onChange={e => setVfov(+e.target.value)} /></label>
        </div>
        <p className="ar-tip">Tap the top edge of buildings, trees and hills, or sweep slowly and press Auto skyline.</p>
      </>}
    </div>
  )
}

// ---------------- sky editor (no sensors) ----------------
function SkyEditor({ horizon, setHorizon }: { horizon: Horizon; setHorizon: (h: Horizon) => void }) {
  const vals = DIRS.map((_, i) => {
    const p = horizon.find(([a]) => Math.abs(a - i * 45) < 1)
    return p ? p[1] : 0
  })
  const set = (arr: number[]) => setHorizon(arr.map((v, i) => [i * 45, v]))
  return (
    <div className="sky-editor">
      <div className="chips">{Object.keys(PRESETS).map(k => <button key={k} onClick={() => set(PRESETS[k])}>{k}</button>)}</div>
      <div className="sky-sliders">
        {DIRS.map((d, i) => <label key={d}><span>{d}</span><input type="range" min={0} max={80} value={vals[i]} onChange={e => { const v = [...vals]; v[i] = +e.target.value; set(v) }} /><b>{vals[i]}°</b></label>)}
      </div>
      <small className="muted">Obstacle height in each direction (degrees above horizon). In the field, the camera scan fills this automatically.</small>
    </div>
  )
}
