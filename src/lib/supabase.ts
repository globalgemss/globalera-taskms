// Global Era TaskMS — Cloudflare Worker (D1 + R2) client adapter
// Drop-in replacement for the former Supabase client so existing UI hooks work unchanged.

const TOKEN_KEY = 'taskms_cf_session_v1'
const API_BASE = (import.meta.env.VITE_API_BASE as string | undefined) || ''

export const configured = true

export type Session = {
  access_token: string
  token_type: 'bearer'
  expires_at: number
  user: { id: string; email: string; role: string }
}

type AuthListener = (event: string, session: Session | null) => void
const listeners = new Set<AuthListener>()

function readSession(): Session | null {
  try {
    const raw = localStorage.getItem(TOKEN_KEY)
    if (!raw) return null
    const s = JSON.parse(raw) as Session
    if (!s?.access_token || (s.expires_at && s.expires_at < Math.floor(Date.now() / 1000))) {
      localStorage.removeItem(TOKEN_KEY)
      return null
    }
    return s
  } catch {
    return null
  }
}

function writeSession(s: Session | null, event = 'SIGNED_IN') {
  if (s) localStorage.setItem(TOKEN_KEY, JSON.stringify(s))
  else localStorage.removeItem(TOKEN_KEY)
  for (const fn of listeners) fn(event, s)
}

function authHeaders(): Record<string, string> {
  const s = readSession()
  const h: Record<string, string> = { 'Content-Type': 'application/json' }
  if (s?.access_token) h.Authorization = `Bearer ${s.access_token}`
  return h
}

async function reqJson<T = unknown>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: { ...authHeaders(), ...(init.headers || {}) },
  })
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>
  if (!res.ok) throw new Error(String(data?.error || `Request failed (${res.status})`))
  if (data?.error) throw new Error(String(data.error))
  return data as T
}

export async function api<T = unknown>(action: string, payload: Record<string, unknown> = {}): Promise<T> {
  return reqJson<T>('/api/task-api', {
    method: 'POST',
    body: JSON.stringify({ action, ...payload }),
  })
}

export async function publicAuth<T = unknown>(action: string, token: string, pin?: string): Promise<T> {
  const res = await fetch(`${API_BASE}/api/staff-auth`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, token, pin }),
  })
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>
  if (!res.ok) throw new Error(String(data?.error || `Auth failed (${res.status})`))
  if (data?.error) throw new Error(String(data.error))
  return data as T
}

export async function uploadEvidenceFile(file: File): Promise<{ key: string; url: string; name: string; size: number }> {
  const s = readSession()
  const form = new FormData()
  form.append('file', file)
  const res = await fetch(`${API_BASE}/api/files/upload`, {
    method: 'POST',
    headers: s?.access_token ? { Authorization: `Bearer ${s.access_token}` } : {},
    body: form,
  })
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>
  if (!res.ok) throw new Error(String(data?.error || 'Upload failed'))
  return data as { key: string; url: string; name: string; size: number }
}

type QueryFilter = { op: string; col: string; val?: unknown }
type QueryOrder = { col: string; ascending?: boolean }
type QueryResult<T = any> = { data: T; error: Error | null }

class QueryBuilder implements PromiseLike<QueryResult> {
  private table: string
  private sel = '*'
  private filters: QueryFilter[] = []
  private orders: QueryOrder[] = []
  private lim?: number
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
  single() { this.mode = 'single'; this.lim = 1; return this }
  maybeSingle() { this.mode = 'maybeSingle'; this.lim = 1; return this }

  async execute(): Promise<QueryResult> {
    try {
      const res = await reqJson<{ data: any[] }>('/api/query', {
        method: 'POST',
        body: JSON.stringify({
          table: this.table,
          select: this.sel,
          filters: this.filters,
          order: this.orders,
          limit: this.lim,
        }),
      })
      const rows = res.data || []
      if (this.mode === 'single') {
        if (!rows.length) return { data: null, error: new Error('Not found') }
        return { data: rows[0], error: null }
      }
      if (this.mode === 'maybeSingle') return { data: rows[0] ?? null, error: null }
      return { data: rows, error: null }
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
    getSession: async () => ({ data: { session: readSession() }, error: null }),
    onAuthStateChange: (cb: AuthListener) => {
      listeners.add(cb)
      return { data: { subscription: { unsubscribe: () => { listeners.delete(cb) } } } }
    },
    signInWithPassword: async ({ email, password }: { email: string; password: string }) => {
      try {
        const res = await reqJson<{ session: Session }>('/api/auth/login', {
          method: 'POST',
          body: JSON.stringify({ email, password }),
        })
        writeSession(res.session, 'SIGNED_IN')
        return { data: { session: res.session }, error: null }
      } catch (e) {
        return { data: { session: null }, error: e as Error }
      }
    },
    setSession: async (session: Session) => {
      writeSession(session, 'SIGNED_IN')
      return { data: { session }, error: null }
    },
    verifyOtp: async (_opts: { token_hash: string; type: string }) => {
      return { data: { session: readSession() }, error: null }
    },
    updateUser: async ({ password, current_password }: { password: string; current_password?: string }) => {
      try {
        const res = await reqJson<{ session: Session }>('/api/auth/change-password', {
          method: 'POST',
          body: JSON.stringify({ current_password, new_password: password }),
        })
        if (res.session) writeSession(res.session, 'USER_UPDATED')
        return { data: { user: res.session?.user }, error: null }
      } catch (e) {
        return { data: { user: null }, error: e as Error }
      }
    },
    signOut: async () => {
      writeSession(null, 'SIGNED_OUT')
      return { error: null }
    },
  },
}
