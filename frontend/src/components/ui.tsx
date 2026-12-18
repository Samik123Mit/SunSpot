export function Logo() {
  return (
    <div className="logo">
      <svg viewBox="0 0 32 32" width="26" height="26" aria-hidden>
        <defs><linearGradient id="lg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#FDE047" /><stop offset="1" stopColor="#F97316" /></linearGradient></defs>
        <circle cx="16" cy="16" r="7" fill="url(#lg)" />
        {Array.from({ length: 8 }, (_, i) => { const a = i * Math.PI / 4; return <line key={i} x1={16 + Math.cos(a) * 10} y1={16 + Math.sin(a) * 10} x2={16 + Math.cos(a) * 13.5} y2={16 + Math.sin(a) * 13.5} stroke="#F59E0B" strokeWidth="2.4" strokeLinecap="round" /> })}
        <path d="M4 25 Q16 19 28 25" stroke="#0F172A" strokeWidth="2.2" fill="none" strokeLinecap="round" />
      </svg>
      <b>Sun<span>Spot</span></b>
    </div>
  )
}

const PATHS: Record<string, string> = {
  map: 'M9 4 3 6v14l6-2 6 2 6-2V4l-6 2-6-2Zm0 0v14m6-12v14',
  scan: 'M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6Z',
  spark: 'M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M6 18l2.5-2.5M15.5 8.5 18 6',
  check: 'M4 12l5 5L20 6',
  play: 'M7 4v16l13-8Z',
  pause: 'M7 4h4v16H7zM14 4h4v16h-4z',
  sun: 'M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10ZM12 1v2M12 21v2M4.2 4.2l1.4 1.4M18.4 18.4l1.4 1.4M1 12h2M21 12h2M4.2 19.8l1.4-1.4M18.4 5.6l1.4-1.4',
  cloud: 'M7 18h10a4 4 0 0 0 .6-7.95A6 6 0 0 0 6.1 9.6 4.2 4.2 0 0 0 7 18Z',
  bell: 'M6 8a6 6 0 1 1 12 0c0 7 3 8 3 8H3s3-1 3-8M10 21h4',
  pin: 'M12 21s-7-6.2-7-12a7 7 0 1 1 14 0c0 5.8-7 12-7 12Zm0-9a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z',
  layers: 'M12 3 2 8l10 5 10-5-10-5Zm-10 9 10 5 10-5M2 16l10 5 10-5',
  cube: 'M12 2 3 7v10l9 5 9-5V7l-9-5Zm0 0v20M3 7l9 5 9-5',
  locate: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8ZM12 2v3M12 19v3M2 12h3M19 12h3',
  close: 'M6 6l12 12M18 6 6 18',
  send: 'M4 12 20 4l-6 16-3-7-7-1Z',
  save: 'M5 3h11l3 3v15H5V3Zm3 0v6h8V3M8 21v-7h8v7',
  download: 'M12 3v12m0 0-4-4m4 4 4-4M4 19h16',
}
export function Icon({ name, size = 20 }: { name: string; size?: number }) {
  return <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={PATHS[name]} /></svg>
}

/** 24h ribbon: one cell per sample, sun / building shade / weather / night */
export function DayRibbon({ samples, nowMin, from = 300, to = 1110 }: { samples: { m: number; geo: boolean; real: boolean; why: string | null }[]; nowMin?: number; from?: number; to?: number }) {
  const span = to - from
  return (
    <div className="ribbon">
      {samples.map(s => <i key={s.m} className={s.real ? 'r-sun' : s.why === 'night' ? 'r-night' : s.geo ? 'r-wx' : 'r-shade'} style={{ left: `${(s.m - from) / span * 100}%`, width: `${5 / span * 100 + 0.05}%` }} />)}
      {nowMin != null && nowMin >= from && nowMin <= to && <b className="r-now" style={{ left: `${(nowMin - from) / span * 100}%` }} />}
      <div className="ribbon-ticks">{[6, 9, 12, 15, 18].map(h => <span key={h} style={{ left: `${(h * 60 - from) / span * 100}%` }}>{h > 12 ? h - 12 + 'p' : h + (h === 12 ? 'p' : 'a')}</span>)}</div>
    </div>
  )
}
