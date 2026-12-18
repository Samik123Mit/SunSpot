// Thin client for the AWS backend. Every call has a local fallback so the app works offline / in demo mode.
export const API_URL: string = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '')
export const AWS_MODE = !!API_URL

export const deviceId: string = (() => {
  try {
    let id = localStorage.getItem('sunspot.device')
    if (!id) { id = 'd' + Math.random().toString(36).slice(2, 10); localStorage.setItem('sunspot.device', id) }
    return id
  } catch { return 'd-anon' }
})()

async function call<T>(path: string, init?: RequestInit, timeoutMs = 28000): Promise<T> {
  const ctl = new AbortController()
  const t = setTimeout(() => ctl.abort(), timeoutMs)
  try {
    const r = await fetch(API_URL + path, { ...init, signal: ctl.signal, headers: { 'content-type': 'application/json', ...(init?.headers || {}) } })
    if (!r.ok) throw new Error(`${r.status} ${await r.text()}`)
    return await r.json()
  } finally { clearTimeout(t) }
}

export const api = {
  overrides: () => call<{ overrides: Record<string, number> }>('/buildings'),
  resetHeights: () => call<{ reset: number }>('/buildings/reset', { method: 'POST', body: '{}' }),
  report: (b: { lat: number; lng: number; time: string; observed: 'sunny' | 'shady'; kind?: string; z?: number }) =>
    call<any>('/reports', { method: 'POST', body: JSON.stringify({ ...b, deviceId }) }),
  agent: (message: string, lat: number, lng: number, history: { role: string; text: string }[]) =>
    call<AgentReply>('/agent', { method: 'POST', body: JSON.stringify({ message, lat, lng, deviceId, history }) }, 29500),
  createAlert: (a: { at: string; title: string; body: string; lat?: number; lng?: number }) =>
    call<Alert>('/alerts', { method: 'POST', body: JSON.stringify({ ...a, deviceId }) }),
  alerts: () => call<Alert[]>(`/alerts?deviceId=${deviceId}`),
  saveSpot: (spot: any) => call<any>('/spots', { method: 'POST', body: JSON.stringify({ deviceId, spot }) }),
  heatmap: (date: string) => call<any>(`/heatmap?date=${date}`),
}

export interface TraceStep { tool: string; input: any; output: any }
export interface AgentReply { reply: string; trace: TraceStep[]; actions: any[]; places: { name: string; lat: number; lng: number }[]; engine: string; model?: string }
export interface Alert { id: string; at: string; title: string; body: string; status: string; lat?: number; lng?: number }
