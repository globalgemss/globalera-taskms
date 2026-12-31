// Global Era TaskMS — Hardened Cloudflare Worker (D1 + R2) client adapter
// Uses HttpOnly Secure Cookie sessions (no JWT in localStorage!), AbortController timeout,
// safe retries on read-only queries, and a lightweight client-side Circuit Breaker.

const API_BASE = (import.meta.env.VITE_API_BASE as string | undefined) || ''
const REQUEST_TIMEOUT_MS = 15_000

export const configured = true

export type Session = {
  access_token?: string
  token_type: 'bearer'
  expires_at?: number
  user: { id: string; email: string; role: string }
}

type AuthListener = (event: string, session: Session | null) => void
const listeners = new Set<AuthListener>()
let cachedSession: Session | null = null

function notifySession(s: Session | null, event = 'SIGNED_IN') {
  cachedSession = s
  for (const fn of listeners) fn(event, s)
}

// Lightweight Circuit Breaker for backend availability protection
let consecutiveFailures = 0
let circuitOpenUntil = 0
const CIRCUIT_THRESHOLD = 5
const CIRCUIT_COOLDOWN_MS = 30_000

function checkCircuit() {
  if (Date.now() < circuitOpenUntil) {
    const secs = Math.ceil((circuitOpenUntil - Date.now()) / 1000)
    throw new Error(`Service temporarily unavailable. Retrying in ${secs}s.`)
  }
}
function recordSuccess() {
  consecutiveFailures = 0
  circuitOpenUntil = 0
}
function recordServerFailure() {
  consecutiveFailures += 1
  if (consecutiveFailures >= CIRCUIT_THRESHOLD) {
    circuitOpenUntil = Date.now() + CIRCUIT_COOLDOWN_MS
  }
}

async function fetchWithTimeout(url: string, init: RequestInit = {}, timeoutMs = REQUEST_TIMEOUT_MS): Promise<Response> {
  const ctrl = new AbortController()
  const timer = window.setTimeout(() => ctrl.abort(), timeoutMs)
  try {
    return await fetch(url, {
      ...init,
      credentials: 'include',
      signal: ctrl.signal,
    })
  } finally {
    window.clearTimeout(timer)
  }
}

async function reqJson<T = unknown>(path: string, init: RequestInit = {}, retryable = false): Promise<T> {
  checkCircuit()
  const maxTries = retryable ? 2 : 1
  let lastErr: Error | null = null
  for (let attempt = 0; attempt < maxTries; attempt++) {
    try {
      const res = await fetchWithTimeout(`${API_BASE}${path}`, {
        ...init,
        headers: { 'Content-Type': 'application/json', ...(init.headers || {}) },
      })
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>
      if (res.status >= 500) {
        recordServerFailure()
        throw new Error(String(data?.error || `Server error (${res.status})`))
      }
      recordSuccess()
      if (!res.ok) throw new Error(String(data?.error || `Request failed (${res.status})`))
      if (data?.error) throw new Error(String(data.error))
      return data as T
    } catch (e) {
      const errObj = e as Error
      if (errObj.name === 'AbortError') {
        recordServerFailure()
        lastErr = new Error('Request timed out. Please check your internet connection.')
      } else {
        lastErr = errObj
      }
      if (attempt < maxTries - 1 && retryable && !/Unauthorized|401|403/i.test(lastErr.message)) {
        await new Promise((r) => setTimeout(r, 350 * (attempt + 1)))
        continue
      }
      throw lastErr
    }
  }
  throw lastErr || new Error('Request failed')
}

export async function api<T = unknown>(action: string, payload: Record<string, unknown> = {}): Promise<T> {
  return reqJson<T>('/api/task-api', {
    method: 'POST',
    body: JSON.stringify({ action, ...payload }),
  }, false)
}

export async function publicAuth<T = unknown>(action: string, token: string, pin?: string): Promise<T> {
  return reqJson<T>('/api/staff-auth', {
    method: 'POST',
    body: JSON.stringify({ action, token, pin }),
  }, false)
}

export async function uploadEvidenceFile(file: File): Promise<{ key: string; url: string; name: string; size: number }> {
  checkCircuit()
  const form = new FormData()
  form.append('file', file)
  const res = await fetchWithTimeout(`${API_BASE}/api/files/upload`, {
    method: 'POST',
    body: form,
  }, 45_000)
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>
  if (!res.ok) throw new Error(String(data?.error || 'Upload failed'))
  return data as { key: string; url: string; name: string; size: number }
}

type QueryFilter = { op: string; col: string; val?: unknown }
type QueryOrder = { col: string; ascending?: boolean }
type QueryResult<T = any> = { data: T; error: Error | null; total?: number }

class QueryBuilder implements PromiseLike<QueryResult> {
  private table: string
  private sel = '*'
  private filters: QueryFilter[] = []
  private orders: QueryOrder[] = []
  private lim?: number
  private off?: number
  private withCount = false
  private mode: 'many' | 'single' | 'maybeSingle' = 'many'

  constructor(table: string) {
    this.table = table
  }
  select(cols = '*') { this.sel = cols; return this }
  eq(col: string, val: unknown) { this.filters.push({ op: 'eq', col, val }); return this }
  neq(col: string, val: unknown) { this.filters.push({ op: 'neq', col, val }); return this }
  is(col: string, val: unknown) { this.filters.push({ op: 'is', col, val }); return this }
  in(col: string, val: unknown[]) { this.filters.push({ op: 'in', col, val }); return this }
  gte(col: string, val: unknown) { this.filters.push({ op: 'gte', col, val }); return this }
  lte(col: string, val: unknown) { this.filters.push({ op: 'lte', col, val }); return this }
  order(col: string, opts?: { ascending?: boolean }) { this.orders.push({ col, ascending: opts?.ascending !== false }); return this }
  limit(n: number) { this.lim = n; return this }
  offset(n: number) { this.off = n; return this }
  includeCount(v = true) { this.withCount = v; return this }
  single() { this.mode = 'single'; this.lim = 1; return this }
  maybeSingle() { this.mode = 'maybeSingle'; this.lim = 1; return this }

  async execute(): Promise<QueryResult> {
    try {
      const res = await reqJson<{ data: any[]; total?: number }>('/api/query', {
        method: 'POST',
        body: JSON.stringify({
          table: this.table,
          select: this.sel,
          filters: this.filters,
          order: this.orders,
          limit: this.lim,
          offset: this.off,
          includeCount: this.withCount,
        }),
      }, true)
      const rows = res.data || []
      if (this.mode === 'single') {
        if (!rows.length) return { data: null, error: new Error('Not found') }
        return { data: rows[0], error: null }
      }
      if (this.mode === 'maybeSingle') return { data: rows[0] ?? null, error: null }
      return { data: rows, error: null, total: res.total }
    } catch (e) {
      return { data: this.mode === 'many' ? [] : null, error: e as Error }
    }
  }

  then<TResult1 = QueryResult, TResult2 = never>(
    onfulfilled?: ((value: QueryResult) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: any) => TResult2 | PromiseLike<TResult2>) | null,
  ): Promise<TResult1 | TResult2> {
    return this.execute().then(onfulfilled, onrejected)
  }
}

class PollingChannel {
  private callbacks: Array<() => void> = []
  private timer: number | null = null
  on(_type: string, _filter: Record<string, unknown>, cb: () => void) {
    this.callbacks.push(cb)
    return this
  }
  subscribe() {
    this.timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        for (const cb of this.callbacks) cb()
      }
    }, 30000)
    return this
  }
  stop() {
    if (this.timer !== null) {
      window.clearInterval(this.timer)
      this.timer = null
    }
  }
}

export const supabase = {
  from: (table: string) => new QueryBuilder(table),
  channel: (_name: string) => new PollingChannel(),
  removeChannel: async (ch: PollingChannel) => { ch.stop() },
  auth: {
    getSession: async () => {
      if (cachedSession) return { data: { session: cachedSession }, error: null }
      try {
        const res = await reqJson<{ user: Session['user'] }>('/api/auth/me', { method: 'GET' }, false)
        const s: Session = { token_type: 'bearer', user: res.user }
        cachedSession = s
        return { data: { session: s }, error: null }
      } catch {
        cachedSession = null
        return { data: { session: null }, error: null }
      }
    },
    onAuthStateChange: (cb: AuthListener) => {
      listeners.add(cb)
      return { data: { subscription: { unsubscribe: () => { listeners.delete(cb) } } } }
    },
    signInWithPassword: async ({ email, password }: { email: string; password: string }) => {
      try {
        const res = await reqJson<{ session: Session }>('/api/auth/login', {
          method: 'POST',
          body: JSON.stringify({ email, password }),
        }, false)
        notifySession(res.session, 'SIGNED_IN')
        return { data: { session: res.session }, error: null }
      } catch (e) {
        return { data: { session: null }, error: e as Error }
      }
    },
    setSession: async (session: Session) => {
      notifySession(session, 'SIGNED_IN')
      return { data: { session }, error: null }
    },
    verifyOtp: async (_opts: { token_hash: string; type: string }) => {
      return { data: { session: cachedSession }, error: null }
    },
    updateUser: async ({ password, current_password }: { password: string; current_password?: string }) => {
      try {
        const res = await reqJson<{ session: Session }>('/api/auth/change-password', {
          method: 'POST',
          body: JSON.stringify({ current_password, new_password: password }),
        }, false)
        if (res.session) notifySession(res.session, 'USER_UPDATED')
        return { data: { user: res.session?.user }, error: null }
      } catch (e) {
        return { data: { user: null }, error: e as Error }
      }
    },
    signOut: async () => {
      try { await fetchWithTimeout(`${API_BASE}/api/auth/logout`, { method: 'POST' }, 5000) } catch { /* ignore */ }
      notifySession(null, 'SIGNED_OUT')
      return { error: null }
    },
  },
}
