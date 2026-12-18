// Renders a 1080x1350 share image (Instagram/WhatsApp friendly) and opens the native share sheet.
import type { Sample, Win } from '../engine/planner'

export async function shareSunCard(o: { title: string; subtitle: string; date: string; samples: Sample[]; windows: Win[]; drying: number; dryLabel: string }) {
  const W = 1080, H = 1350
  const c = document.createElement('canvas'); c.width = W; c.height = H
  const g = c.getContext('2d')!
  const bg = g.createLinearGradient(0, 0, W, H); bg.addColorStop(0, '#FFF8EC'); bg.addColorStop(1, '#FED7AA')
  g.fillStyle = bg; g.fillRect(0, 0, W, H)
  // sun
  const sg = g.createRadialGradient(860, 220, 20, 860, 220, 220); sg.addColorStop(0, '#FDE047'); sg.addColorStop(0.5, 'rgba(249,115,22,.55)'); sg.addColorStop(1, 'rgba(249,115,22,0)')
  g.fillStyle = sg; g.beginPath(); g.arc(860, 220, 220, 0, 7); g.fill()
  const total = o.windows.reduce((a, w) => a + w.minutes, 0)
  g.fillStyle = '#0F172A'
  g.font = '800 54px "Plus Jakarta Sans", system-ui'; g.fillText('Sun', 80, 130); g.fillStyle = '#F97316'; g.fillText('Spot', 80 + g.measureText('Sun').width, 130)
  g.fillStyle = '#475569'; g.font = '500 34px system-ui'; g.fillText(o.date, 80, 190)
  g.fillStyle = '#0F172A'; g.font = '800 64px system-ui'; wrap(o.title, 80, 330, 920, 74)
  g.fillStyle = '#475569'; g.font = '500 36px system-ui'; g.fillText(o.subtitle, 80, 500)
  g.fillStyle = '#0F172A'; g.font = '800 190px system-ui'; g.fillText(`${Math.floor(total / 60)}h ${total % 60}m`, 70, 720)
  g.fillStyle = '#475569'; g.font = '600 40px system-ui'; g.fillText('of direct sun', 84, 790)
  // ribbon
  const x0 = 80, rw = 920, y = 860, rh = 70, from = 300, span = 810
  g.fillStyle = '#E2E8F0'; round(g, x0, y, rw, rh, 20); g.fill()
  g.save(); round(g, x0, y, rw, rh, 20); g.clip()
  for (const s of o.samples) {
    g.fillStyle = s.real ? '#FBBF24' : s.why === 'night' ? '#1E293B' : s.geo ? '#CBD5E1' : '#94A3B8'
    g.fillRect(x0 + (s.m - from) / span * rw, y, 5 / span * rw + 1, rh)
  }
  g.restore()
  g.fillStyle = '#64748B'; g.font = '600 26px system-ui'
  ;[[360, '6am'], [540, '9am'], [720, 'noon'], [900, '3pm'], [1080, '6pm']].forEach(([m, l]) => g.fillText(l as string, x0 + ((m as number) - from) / span * rw - 22, y + rh + 40))
  g.fillStyle = '#92400E'; g.font = '700 38px system-ui'
  g.fillText(o.windows.length ? o.windows.slice(0, 3).map(w => `${w.start}–${w.end}`).join('   ') : 'No direct sun', 80, 1060)
  g.fillStyle = '#0F172A'; round(g, 80, 1110, 920, 120, 28); g.fill()
  g.fillStyle = '#FDE047'; g.font = '800 46px system-ui'; g.fillText(`Clothes-drying score ${o.drying}/100`, 120, 1185)
  g.fillStyle = '#CBD5E1'; g.font = '600 30px system-ui'; g.fillText(o.dryLabel, 820, 1183)
  g.fillStyle = '#475569'; g.font = '600 28px system-ui'; g.fillText('Find your sun · built on AWS · team The Slayers', 80, 1300)
  const blob: Blob = await new Promise(r => c.toBlob(b => r(b!), 'image/png'))
  const file = new File([blob], 'sunspot.png', { type: 'image/png' })
  const nav = navigator as any
  if (nav.canShare?.({ files: [file] })) { try { await nav.share({ files: [file], title: 'SunSpot', text: `${o.title}: ${Math.floor(total / 60)}h ${total % 60}m of sun` }); return 'shared' } catch { /* cancelled */ } }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'sunspot.png'; a.click()
  return 'downloaded'

  function wrap(t: string, x: number, y0: number, max: number, lh: number) {
    const words = t.split(' '); let line = '', yy = y0
    for (const w of words) { if (g.measureText(line + w).width > max && line) { g.fillText(line.trim(), x, yy); line = ''; yy += lh } line += w + ' ' }
    g.fillText(line.trim(), x, yy)
  }
}
function round(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath()
}
