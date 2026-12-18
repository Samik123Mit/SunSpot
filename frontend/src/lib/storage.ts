export function load<T>(key: string, fallback: T): T {
  try { const v = localStorage.getItem('sunspot.' + key); return v ? JSON.parse(v) : fallback } catch { return fallback }
}
export function save(key: string, v: unknown) {
  try { localStorage.setItem('sunspot.' + key, JSON.stringify(v)) } catch { /* private mode */ }
}
