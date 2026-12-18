import { useEffect, useRef, useState } from 'react'
import { Map as MLMap, NavigationControl, LngLatBounds, setWorkerUrl, type CanvasSource } from 'maplibre-gl'
import mlWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import { addProtocol } from 'maplibre-gl'
import { Protocol } from 'pmtiles'
import 'maplibre-gl/dist/maplibre-gl.css'
import type { AppState } from '../App'
import { sunPosition, atMinute } from '../engine/solar'
import { paintGrid, type Grid } from '../engine/heatmap'
import polygonClipping from 'polygon-clipping'
import { api, AWS_MODE } from '../lib/api'
import { Icon } from './ui'

setWorkerUrl(mlWorkerUrl)
// Overture Maps buildings (OSM + Microsoft + Google Open Buildings + Esri), served as PMTiles from the AWS Open Data registry
const pmtilesProtocol = new Protocol()
addProtocol('pmtiles', pmtilesProtocol.tile)
export const OVERTURE_BUILDINGS = 'https://overturemaps-extras-us-west-2.s3.us-west-2.amazonaws.com/tiles/2026-12-16.0/buildings.pmtiles'

const STYLE = 'https://tiles.openfreemap.org/styles/positron'
const RASTER_STYLE: any = {
  version: 8, sources: { carto: { type: 'raster', tileSize: 256, attribution: '© OpenStreetMap contributors © CARTO',
    tiles: ['https://a.basemaps.cartocdn.com/light_all/{z}/{x}/{y}@2x.png', 'https://b.basemaps.cartocdn.com/light_all/{z}/{x}/{y}@2x.png'] } },
  layers: [{ id: 'carto', type: 'raster', source: 'carto' }],
}
const PAD_M = 380

export interface ViewData { source?: string; geojson: any; spots: { id: string; name: string; lat: number; lng: number; kind: string; near: string }[]; center: [number, number]; bbox: [number, number, number, number]; zoom: number }
interface Props { state: AppState; picked: { lat: number; lng: number } | null; onPick: (p: { lat: number; lng: number }) => void
  highlights: { name: string; lat: number; lng: number }[]; flash: string | null
  flyTarget: { lat: number; lng: number; zoom?: number; n: number } | null; onView: (v: ViewData) => void; onLocate: () => void }

// Worldwide buildings straight from the basemap's vector tiles (OpenMapTiles / OpenStreetMap): instant, any city.
function viewBuildings(m: MLMap): ViewData | null {
  const b = m.getBounds(), c = m.getCenter()
  const padLng = (b.getEast() - b.getWest()) * 0.25, padLat = (b.getNorth() - b.getSouth()) * 0.25
  const W = b.getWest() - padLng, E = b.getEast() + padLng, S = b.getSouth() - padLat, N = b.getNorth() + padLat
  let feats: any[] = []
  let source = 'overture'
  try { feats = m.querySourceFeatures('overture', { sourceLayer: 'building' }) } catch { feats = [] }
  if (feats.length < 20) {
    try { const osm = m.querySourceFeatures('openmaptiles', { sourceLayer: 'building' }); if (osm.length > feats.length) { feats = osm; source = 'osm' } } catch { /* none */ }
  }
  const seen = new Set<string>()
  const out: any[] = []
  for (const f of feats) {
    const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.type === 'MultiPolygon' ? f.geometry.coordinates : []
    polys.forEach((poly: any, i: number) => {
      const ring = poly[0]
      if (!ring || ring.length < 4) return
      const [lo, la] = ring[0]
      if (lo < W || lo > E || la < S || la > N) return
      const key = `${f.id}:${lo.toFixed(6)},${la.toFixed(6)}`
      if (seen.has(key)) return
      seen.add(key)
      const pr = f.properties || {}
      let h = 0, est = true
      if (source === 'overture') {
        const hh = Number(pr.height), fl = Number(pr.num_floors)
        if (hh > 0) { h = hh; est = false } else if (fl > 0) { h = fl * 3.2 + 1.5; est = false } else h = 8
      } else {
        const rh = Number(pr.render_height ?? 5)
        est = !(rh > 0) || rh === 5
        h = est ? 8 : Math.max(3, rh)
      }
      const id = `t${f.id ?? 'x'}_${i}_${out.length}`
      let nm = ''
      try { nm = typeof pr.names === 'string' ? (JSON.parse(pr.names).primary || '') : (pr['names.primary'] || pr.name || '') } catch { nm = '' }
      out.push({ type: 'Feature', id, properties: { id, name: nm, type: String(pr.class || 'yes'), height: Math.round(h * 10) / 10, height_source: est ? 'estimated' : 'osm_levels' }, geometry: { type: 'Polygon', coordinates: [ring] } })
    })
  }
  if (!out.length) return null
  const d2 = (g: any) => { const [lo, la] = g.geometry.coordinates[0][0]; return (lo - c.lng) ** 2 + (la - c.lat) ** 2 }
  const geo = { type: 'FeatureCollection', features: out.sort((a, z) => d2(a) - d2(z)).slice(0, 2500) }
  const spots: ViewData['spots'] = []
  try {
    for (const p of m.querySourceFeatures('openmaptiles', { sourceLayer: 'poi' })) {
      const cls = String(p.properties?.class || '')
      if (!['park', 'garden', 'pitch', 'playground', 'sports', 'stadium'].some(k => cls.includes(k)) || !p.properties?.name || p.geometry.type !== 'Point') continue
      const [lo, la] = (p.geometry as any).coordinates
      if (spots.some(s => s.name === p.properties!.name)) continue
      spots.push({ id: 'poi' + p.id, name: String(p.properties.name), lat: la, lng: lo, kind: 'open', near: String(p.properties.name) })
    }
  } catch { /* no poi layer */ }
  return { geojson: geo, spots, center: [c.lng, c.lat], bbox: [W, S, E, N], zoom: m.getZoom(), source }
}

export default function MapView({ state, picked, onPick, highlights, flash, flyTarget, onView, onLocate }: Props) {
  const el = useRef<HTMLDivElement>(null)
  const map = useRef<MLMap | null>(null)
  const heatCanvas = useRef<HTMLCanvasElement>(document.createElement('canvas'))
  const [ready, setReady] = useState(false)
  const [heat, setHeat] = useState(false)
  const [heatInfo, setHeatInfo] = useState<{ progress: number; max?: number; source?: string } | null>(null)
  const [pitched, setPitched] = useState(true)
  const pending = useRef<Record<string, number>>({})
  // canvas sources only re-upload while "playing": play, let the map render a few frames, then pause (cheap when idle)
  const refresh = (id: string) => {
    const m = map.current
    const src = m?.getSource(id) as CanvasSource | undefined
    if (!m || !src) return
    const first = !pending.current[id]
    pending.current[id] = 3
    src.play(); m.triggerRepaint()
    if (!first) return
    const onRender = () => {
      if (--pending.current[id] > 0) { m.triggerRepaint(); return }
      pending.current[id] = 0; src.pause(); m.off('render', onRender)
    }
    m.on('render', onRender)
  }
  const { city, date, minute, campus } = state
  const onViewRef = useRef(onView)
  onViewRef.current = onView

  // shadow canvas covers the campus bbox + padding (metres)
  const xs = city.buildings.flatMap(b => b.ring.map(r => r[0])), ys = city.buildings.flatMap(b => b.ring.map(r => r[1]))
  const ext = { x0: Math.min(...xs) - PAD_M, x1: Math.max(...xs) + PAD_M, y0: Math.min(...ys) - PAD_M, y1: Math.max(...ys) + PAD_M }
  const sw = city.toLonLat(ext.x0, ext.y0), ne = city.toLonLat(ext.x1, ext.y1)
  const coords: [[number, number], [number, number], [number, number], [number, number]] = [[sw[0], ne[1]], [ne[0], ne[1]], [ne[0], sw[1]], [sw[0], sw[1]]]

  useEffect(() => {
    if (!el.current || map.current) return
    const m = new MLMap({ container: el.current, style: STYLE, center: [91.6925, 26.1915], zoom: 15.4, pitch: 50, bearing: -12,
      maxPitch: 70, attributionControl: { compact: true } })
    map.current = m
    ;(window as any).__sunspotMap = m
    let fellBack = false
    m.on('error', (e: any) => {
      if (!fellBack && !m.isStyleLoaded() && String((e as any).error?.message || '').match(/style|fetch|Failed/i)) { fellBack = true; m.setStyle(RASTER_STYLE) }
    })
    m.addControl(new NavigationControl({ visualizePitch: true }), 'top-right')
    m.on('style.load', () => {
      m.addSource('shadow', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } })
      m.addSource('overture', { type: 'vector', url: 'pmtiles://' + OVERTURE_BUILDINGS, attribution: '© Overture Maps Foundation, OpenStreetMap, Microsoft, Google, Esri' } as any)
      m.addLayer({ id: 'ov-bld', type: 'fill', source: 'overture', 'source-layer': 'building', minzoom: 13, paint: { 'fill-color': '#CBD5E1', 'fill-opacity': 0.35 } })
      m.addSource('heat', { type: 'canvas', canvas: heatCanvas.current, coordinates: coords, animate: false } as any)
      m.addSource('bld', { type: 'geojson', data: city.toGeoJSON() as any })
      m.addSource('hl', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } })
      m.addSource('me', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } })
      m.addSource('pick', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } })
      m.addLayer({ id: 'heat', type: 'raster', source: 'heat', layout: { visibility: 'none' }, paint: { 'raster-opacity': 0.78, 'raster-resampling': 'linear' } })
      m.addLayer({ id: 'shadow', type: 'fill', source: 'shadow', paint: { 'fill-color': '#1E2A4A', 'fill-opacity': 0.42, 'fill-antialias': true } })
      m.addLayer({ id: 'bld-3d', type: 'fill-extrusion', source: 'bld', paint: {
        'fill-extrusion-color': ['case', ['==', ['get', 'flash'], 1], '#FACC15', ['==', ['get', 'changed'], 1], '#FB923C',
          ['interpolate', ['linear'], ['get', 'height'], 4, '#E2E8F0', 15, '#CBD5E1', 30, '#94A3B8']],
        'fill-extrusion-height': ['get', 'height'], 'fill-extrusion-opacity': 0.92, 'fill-extrusion-vertical-gradient': true } })
      m.addLayer({ id: 'hl-glow', type: 'circle', source: 'hl', paint: { 'circle-radius': 18, 'circle-color': '#FDE047', 'circle-opacity': 0.35, 'circle-blur': 0.6 } })
      m.addLayer({ id: 'hl', type: 'circle', source: 'hl', paint: { 'circle-radius': 7, 'circle-color': '#F97316', 'circle-stroke-color': '#fff', 'circle-stroke-width': 2 } })
      m.addLayer({ id: 'hl-label', type: 'symbol', source: 'hl', layout: { 'text-field': ['get', 'label'], 'text-size': 12, 'text-offset': [0, 1.4], 'text-anchor': 'top', 'text-font': ['Noto Sans Regular'] },
        paint: { 'text-color': '#0F172A', 'text-halo-color': '#fff', 'text-halo-width': 1.6 } })
      m.addLayer({ id: 'me', type: 'circle', source: 'me', paint: { 'circle-radius': 7, 'circle-color': '#2563EB', 'circle-stroke-color': '#fff', 'circle-stroke-width': 3 } })
      m.addLayer({ id: 'pick', type: 'circle', source: 'pick', paint: { 'circle-radius': 9, 'circle-color': '#0F172A', 'circle-stroke-color': '#FDE047', 'circle-stroke-width': 3 } })
      m.jumpTo({ center: [91.6935, 26.1922], zoom: 16.2, pitch: 55, bearing: 160 })
      setReady(true)
    })
    m.on('click', (e: any) => onPick({ lat: e.lngLat.lat, lng: e.lngLat.lng }))
    let tmr = 0
    const emit = () => { clearTimeout(tmr); tmr = window.setTimeout(() => { if (m.getZoom() >= 14.5) { const v = viewBuildings(m); if (v) onViewRef.current(v) } }, 350) }
    m.on('moveend', emit)
    m.on('sourcedata', (e: any) => { if ((e.sourceId === 'openmaptiles' || e.sourceId === 'overture') && e.isSourceLoaded) emit() })
    m.on('mouseenter', 'bld-3d', () => { m.getCanvas().style.cursor = 'crosshair' })
    m.on('mouseleave', 'bld-3d', () => { m.getCanvas().style.cursor = '' })
    return () => { m.remove(); map.current = null }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // shadows for current time: union of every building's swept footprint (exact, no double-darkening)
  useEffect(() => {
    const m = map.current
    if (!m || !ready) return
    const { alt, az } = sunPosition(atMinute(date, minute), city.lat0, city.lon0)
    let data: any
    if (alt <= 0.3) {
      data = { type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [[coords[0], coords[1], coords[2], coords[3], coords[0]]] } }] }
    } else {
      const shapes = city.buildings.length > 120 ? city.shadowHulls(Math.max(alt, 1.5), az) : city.shadowShapes(Math.max(alt, 1.5), az)
      const polys = shapes.map(p => [[...p.map(([x, y]) => city.toLonLat(x, y)), city.toLonLat(...p[0])]] as any)
      let merged: any
      try { merged = polygonClipping.union(polys[0], ...polys.slice(1)) } catch { merged = polys }
      data = { type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: { type: 'MultiPolygon', coordinates: merged } }] }
    }
    ;(m.getSource('shadow') as any).setData(data)
    m.setPaintProperty('shadow', 'fill-opacity', alt <= 0.3 ? 0.55 : 0.42)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, date, minute, state.cityVersion, city])

  // building heights (self-correction) + flash
  useEffect(() => {
    const m = map.current
    if (!m || !ready) return
    const g: any = city.toGeoJSON()
    g.features.forEach((f: any) => { f.properties.flash = f.id === flash ? 1 : 0 })
    ;(m.getSource('bld') as any).setData(g)
  }, [ready, state.cityVersion, flash, city])

  // new area -> fly there
  useEffect(() => {
    const m = map.current
    if (!m || !ready) return
    if (!flyTarget) return
    m.flyTo({ center: [flyTarget.lng, flyTarget.lat], zoom: flyTarget.zoom ?? 16.3, pitch: 55, bearing: 160, duration: 1400 })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, flyTarget?.n])

  useEffect(() => {
    const m = map.current
    if (!m || !ready) return
    ;(m.getSource('me') as any).setData({ type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [state.loc.lng, state.loc.lat] } }] })
  }, [ready, state.loc])

  useEffect(() => {
    const m = map.current
    if (!m || !ready) return
    ;(m.getSource('pick') as any).setData({ type: 'FeatureCollection', features: picked ? [{ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [picked.lng, picked.lat] } }] : [] })
  }, [ready, picked])

  useEffect(() => {
    const m = map.current
    if (!m || !ready) return
    ;(m.getSource('hl') as any).setData({ type: 'FeatureCollection', features: highlights.map((h, i) => ({ type: 'Feature', properties: { label: `${i + 1}. ${h.name.replace(/^South lawn, /, '')}` }, geometry: { type: 'Point', coordinates: [h.lng, h.lat] } })) })
    if (highlights.length) {
      const b = new LngLatBounds()
      highlights.forEach(h => b.extend([h.lng, h.lat])); b.extend([state.loc.lng, state.loc.lat])
      m.fitBounds(b, { padding: 90, maxZoom: 17, duration: 900, bearing: m.getBearing(), pitch: m.getPitch() } as any)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, highlights])

  // sun-hours heat map: nightly Lambda result (S3) or on-device worker
  useEffect(() => {
    const m = map.current
    if (!m || !ready) return
    m.setLayoutProperty('heat', 'visibility', heat ? 'visible' : 'none')
    m.setLayoutProperty('shadow', 'visibility', heat ? 'none' : 'visible')
    if (!heat) return
    let cancelled = false
    const show = (g: Grid, source: string) => {
      if (cancelled) return
      const max = paintGrid(g, heatCanvas.current)
      const [w, s, e, n] = g.bounds
      const src = m.getSource('heat') as CanvasSource
      src.setCoordinates([[w, n], [e, n], [e, s], [w, s]])
      refresh('heat')
      setHeatInfo({ progress: 1, max, source })
    }
    setHeatInfo({ progress: 0 })
    const local = () => {
      const w = new Worker(new URL('../engine/heatmap.worker.ts', import.meta.url), { type: 'module' })
      const overrides = Object.fromEntries(city.buildings.map(b => [b.id, b.height]))
      w.onmessage = ev => {
        if (ev.data.progress != null) { if (!cancelled) setHeatInfo({ progress: ev.data.progress }) }
        else { show(ev.data.grid, 'on-device'); w.terminate() }
      }
      w.postMessage({ geojson: campus.geojson, overrides, date })
      return w
    }
    let worker: Worker | null = null
    if (AWS_MODE && campus.id === 'iitg') api.heatmap(date).then(g => show(g, 'nightly Lambda')).catch(() => { worker = local() })
    else worker = local()
    return () => { cancelled = true; worker?.terminate() }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, heat, date, state.cityVersion, campus.id])

  const togglePitch = () => { const m = map.current!; const p = !pitched; setPitched(p); m.easeTo({ pitch: p ? 55 : 0, bearing: p ? 160 : 0, duration: 700 }) }
  const locate = () => { onLocate(); map.current?.flyTo({ center: [state.loc.lng, state.loc.lat], zoom: 17, duration: 900 }) }

  return (
    <div className="map">
      <div ref={el} className="map-canvas" />
      <div className="map-tools">
        <button className={heat ? 'on' : ''} onClick={() => setHeat(h => !h)} title="Sun-hours heat map"><Icon name="layers" /><span>Sun hours</span></button>
        <button className={pitched ? 'on' : ''} onClick={togglePitch} title="3D"><Icon name="cube" /><span>3D</span></button>
        <button onClick={locate} title="My location"><Icon name="locate" /></button>
      </div>
      {heat && heatInfo && (
        <div className="legend">
          {heatInfo.progress < 1 ? <div className="legend-progress"><i style={{ width: `${heatInfo.progress * 100}%` }} /><span>Ray-casting {Math.round(heatInfo.progress * 100)}%</span></div> : <>
            <div className="legend-bar" />
            <div className="legend-labels"><span>0 h</span><span>Direct sun hours, {date}</span><span>{heatInfo.max?.toFixed(1)} h</span></div>
            <small>{heatInfo.source === 'nightly Lambda' ? 'Precomputed by nightly AWS Lambda' : 'Computed on-device'} · {campus.campus}{campus.validated ? ' · field-validated' : ' · heights partly estimated'}</small>
          </>}
        </div>
      )}
      {!picked && !heat && <div className="map-hint">{campus.id === 'iitg' ? 'Tap anywhere to see when it gets direct sun' : 'Pan anywhere: buildings load automatically (zoom in)'}</div>}
    </div>
  )
}
