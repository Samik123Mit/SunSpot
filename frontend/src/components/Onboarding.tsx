import { useState } from 'react'
import { Logo } from './ui'

const CARDS = [
  { t: 'Weather apps forecast the city.', b: 'SunSpot forecasts your spot: the exact minutes your balcony, lawn or rooftop gets direct sun, through buildings, hills and fog.' },
  { t: 'Tap anywhere. Scrub the day.', b: 'See live shadows, where the sun goes, and a clothes-drying score. Pick your floor for balconies.' },
  { t: 'Scan, ask, teach.', b: 'Scan your balcony with the camera, ask the assistant for a sunny study spot, and tap "Sunny / Shady here" when we are wrong. SunSpot learns.' },
]

export default function Onboarding({ onDone }: { onDone: () => void }) {
  const [i, setI] = useState(0)
  const c = CARDS[i]
  return (
    <div className="onb" role="dialog" aria-modal="true">
      <div className="onb-card">
        <Logo />
        <div className="onb-sun" aria-hidden />
        <h2>{c.t}</h2>
        <p>{c.b}</p>
        <div className="onb-dots">{CARDS.map((_, k) => <i key={k} className={k === i ? 'on' : ''} />)}</div>
        <div className="btn-row">
          <button className="btn ghost" onClick={onDone}>Skip</button>
          <button className="btn sun" onClick={() => (i < CARDS.length - 1 ? setI(i + 1) : onDone())}>{i < CARDS.length - 1 ? 'Next' : 'Find my sun'}</button>
        </div>
      </div>
    </div>
  )
}
