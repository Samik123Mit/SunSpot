import { sunPosition, atMinute } from '../engine/solar'
import { horizonAlt, type Horizon } from '../engine/city'

/** Polar sun-path diagram: zenith in the centre, horizon at the rim, N up / E right. */
export default function SunDial({ lat, lng, date, horizon, size = 280, blocked }: { lat: number; lng: number; date: string; horizon: Horizon; size?: number; blocked?: (m: number) => boolean }) {
  const c = size / 2, R = size / 2 - 22
  const pt = (az: number, alt: number) => { const r = R * (90 - Math.max(0, alt)) / 90; const a = az * Math.PI / 180; return [c + r * Math.sin(a), c - r * Math.cos(a)] }
  const hz = Array.from({ length: 73 }, (_, i) => i * 5).map(az => pt(az, horizon.length ? horizonAlt(horizon, az) : 0))
  const path: { x: number; y: number; vis: boolean; m: number }[] = []
  for (let m = 300; m <= 1110; m += 5) {
    const { alt, az } = sunPosition(atMinute(date, m), lat, lng)
    if (alt < 0) continue
    const [x, y] = pt(az, alt)
    const vis = alt > (horizon.length ? horizonAlt(horizon, az) : 0) && !(blocked?.(m))
    path.push({ x, y, vis, m })
  }
  return (
    <svg viewBox={`0 0 ${size} ${size}`} className="sundial" role="img" aria-label="Sun path and horizon diagram">
      <circle cx={c} cy={c} r={R} className="sd-sky" />
      <path d={`M${hz.map(p => p.join(',')).join(' L')} Z M${c - R},${c} a${R},${R} 0 1,0 ${2 * R},0 a${R},${R} 0 1,0 ${-2 * R},0`} className="sd-obstacle" fillRule="evenodd" />
      {[30, 60].map(a => <circle key={a} cx={c} cy={c} r={R * (90 - a) / 90} className="sd-ring" />)}
      {[0, 45, 90, 135, 180, 225, 270, 315].map(a => { const [x, y] = pt(a, 0); return <line key={a} x1={c} y1={c} x2={x} y2={y} className="sd-ring" /> })}
      {['N', 'E', 'S', 'W'].map((l, i) => { const a = i * 90 * Math.PI / 180; return <text key={l} x={c + (R + 12) * Math.sin(a)} y={c - (R + 12) * Math.cos(a) + 4} className="sd-label">{l}</text> })}
      {path.slice(1).map((p, i) => <line key={p.m} x1={path[i].x} y1={path[i].y} x2={p.x} y2={p.y} className={p.vis ? 'sd-sun' : 'sd-blocked'} />)}
      {path.filter(p => p.m % 60 === 0).map(p => <g key={p.m}><circle cx={p.x} cy={p.y} r={3.2} className={p.vis ? 'sd-dot' : 'sd-dot off'} /><text x={p.x} y={p.y - 7} className="sd-hour">{p.m / 60 > 12 ? p.m / 60 - 12 : p.m / 60}</text></g>)}
      <text x={c} y={c + 4} className="sd-label small">zenith</text>
    </svg>
  )
}
