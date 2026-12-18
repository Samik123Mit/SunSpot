import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { City, applyReport } from '../city'
import { sunPosition } from '../solar'
import { timeline, windows } from '../planner'

const geo = JSON.parse(readFileSync(new URL('../../../public/data/buildings.geojson', import.meta.url), 'utf8'))
const dem = JSON.parse(readFileSync(new URL('../../../public/data/dem.json', import.meta.url), 'utf8'))
const fixture = JSON.parse(readFileSync(new URL('./parity_fixture.json', import.meta.url), 'utf8'))

describe('TS engine matches the Python (Lambda) engine', () => {
  it('sun position within 0.01 deg and in-sun verdict identical (buildings + terrain + floor height)', () => {
    const city = new City(geo, {}, dem)
    let same = 0
    for (const f of fixture) {
      const p = sunPosition(new Date(f.iso), f.lat, f.lng)
      expect(Math.abs(p.alt - f.alt)).toBeLessThan(0.01)
      expect(Math.abs(p.az - f.az)).toBeLessThan(0.01)
      if (city.inSun(f.lng, f.lat, p.alt, p.az, null, f.z) === f.sun) same++
    }
    expect(same / fixture.length).toBe(1)
  })
  it('timeline produces windows', () => {
    const city = new City(geo)
    const w = windows(timeline(city, 26.1925, 91.6965, '2026-12-21'))
    expect(w.length).toBeGreaterThan(0)
  })
  it('self-correction nudges a height', () => {
    const city = new City(geo)
    // find a shaded sample, report it sunny -> building gets lower
    const f = fixture.find((x: any) => !x.sun && x.alt > 5)
    const before = city.blocker(f.lng, f.lat, f.alt, f.az, city.buildingAt(f.lng, f.lat)?.id)!.b.height
    const r = applyReport(city, f.lng, f.lat, new Date(f.iso), 'sunny')
    expect(r.change && r.change.type).toBe('height')
    if (r.change?.type === 'height') expect(r.change.newHeight).toBeLessThan(before)
  })
})
