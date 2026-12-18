import { useState } from 'react'
import type { Campus } from '../App'
import { loadArea, geocode, FEATURED, type Area } from '../lib/area'
import { Icon } from './ui'

interface Props { current: Campus; loc: { lat: number; lng: number; real: boolean } | null; onClose: () => void; onPick: (a: Area | 'iitg') => void }

export default function Explore({ current, loc, onClose, onPick }: Props) {
  const [q, setQ] = useState('')
  const [results, setResults] = useState<{ name: string; lat: number; lng: number }[]>([])
  const [busy, setBusy] = useState<string | null>(null)
  const [err, setErr] = useState('')

  const go = async (name: string, lat: number, lng: number) => {
    setErr(''); setBusy('Starting…')
    try { onPick(await loadArea(name, lat, lng, setBusy)) } catch (e: any) { setErr(e.message || String(e)) } finally { setBusy(null) }
  }
  const search = async () => {
    if (!q.trim()) return
    setErr(''); setBusy('Searching…')
    try { const r = await geocode(q); setResults(r); if (!r.length) setErr('No place found. Try a city or neighbourhood name.') } catch { setErr('Search failed. Check your connection.') } finally { setBusy(null) }
  }

  return (
    <div className="onb" role="dialog" aria-modal="true" onClick={e => { if (e.target === e.currentTarget && !busy) onClose() }}>
      <div className="onb-card explore">
        <div className="sheet-head"><div><h2>Explore anywhere</h2><small>Winter sun for any street on Earth: buildings from OpenStreetMap, hills from elevation data, live fog/cloud forecast.</small></div>
          <button className="icon-btn" onClick={onClose} disabled={!!busy} aria-label="Close"><Icon name="close" /></button></div>

        <button className="btn sun" disabled={!loc?.real || !!busy} onClick={() => loc && go('Around me', loc.lat, loc.lng)}><Icon name="locate" /> {loc?.real ? 'Around my location' : 'Around my location (waiting for GPS)'}</button>

        <form className="save-row" onSubmit={e => { e.preventDefault(); search() }}>
          <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search a city, area or address" disabled={!!busy} />
          <button className="btn" disabled={!!busy || !q.trim()}><Icon name="send" /></button>
        </form>
        {results.length > 0 && <div className="explore-list">{results.map(r => <button key={r.name + r.lat} disabled={!!busy} onClick={() => go(r.name.split(',')[0], r.lat, r.lng)}><Icon name="pin" size={14} /> {r.name}</button>)}</div>}

        {busy && <div className="legend-progress"><i style={{ width: '60%' }} /><span>{busy}</span></div>}
        {err && <p className="err-text">{err}</p>}

        <h4>Winter cities</h4>
        <div className="explore-list">
          <button disabled={!!busy} onClick={() => onPick('iitg')} className={current.id === 'iitg' ? 'on' : ''}><Icon name="check" size={14} /> IIT Guwahati <small>validated pilot</small></button>
          {FEATURED.map(f => <button key={f.name} disabled={!!busy} onClick={() => go(f.name, f.lat, f.lng)}><Icon name="pin" size={14} /> {f.name} <small>{f.why}</small></button>)}
        </div>
        <small className="muted">Heights come from OpenStreetMap where tagged, otherwise estimated from building type, and they improve as people report "sunny / shady here". Scan works anywhere, even without map data.</small>
      </div>
    </div>
  )
}
