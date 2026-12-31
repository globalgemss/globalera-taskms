// Global Era TaskMS — Cloudflare Worker API & Auth Backend (D1 + R2)
// Tables use isolated `taskms_*` prefix inside shared D1 (`tsm-demo-db`).

export interface Env {
  DB: D1Database
  FILES: R2Bucket
  ASSETS: Fetcher
  JWT_SECRET?: string
  ACCESS_LINK_SECRET?: string
}

type Role = 'admin' | 'manager' | 'staff'
type Profile = {
  id: string
  user_code: string
  full_name: string
  email: string
  password_hash?: string | null
  password_salt?: string | null
  phone: string | null
  alternate_phone: string | null
  address: string | null
  joining_date: string | null
  designation: string | null
  department_id: string | null
  manager_id: string | null
  role: Role
  status: string
  token_valid_after: number
  created_at: string
  updated_at: string
}

const CORS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization,content-type',
  'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
}

const TRANSITIONS: Record<string, string[]> = {
  New: ['Assigned', 'Cancelled'],
  Assigned: ['In Progress', 'On Hold', 'Cancelled'],
  'In Progress': ['Waiting', 'On Hold', 'Review', 'Cancelled'],
  Waiting: ['In Progress', 'On Hold', 'Cancelled'],
  'On Hold': ['In Progress', 'Cancelled'],
  Review: ['In Progress', 'Completed'],
  Completed: ['In Progress'],
  Cancelled: [],
}

const TABLE_MAP: Record<string, string> = {
  business_units: 'taskms_business_units',
  departments: 'taskms_departments',
  profiles: 'taskms_profiles',
  unit_memberships: 'taskms_unit_memberships',
  user_timeline: 'taskms_user_timeline',
  projects: 'taskms_projects',
  project_milestones: 'taskms_project_milestones',
  tasks: 'taskms_tasks',
  task_assignees: 'taskms_task_assignees',
  task_timeline: 'taskms_task_timeline',
  task_notes: 'taskms_task_notes',
  task_note_edits: 'taskms_task_note_edits',
  task_followups: 'taskms_task_followups',
  task_reviews: 'taskms_task_reviews',
  task_checklist: 'taskms_task_checklist',
  task_evidence: 'taskms_task_evidence',
  notices: 'taskms_notices',
  notice_reads: 'taskms_notice_reads',
  notifications: 'taskms_notifications',
  audit_logs: 'taskms_audit_logs',
  recurring_rules: 'taskms_recurring_rules',
  task_timers: 'taskms_task_timers',
  task_timer_events: 'taskms_task_timer_events',
  task_time_reviews: 'taskms_task_time_reviews',
  working_calendars: 'taskms_working_calendars',
  work_holidays: 'taskms_work_holidays',
  work_plans: 'taskms_work_plans',
  work_plan_items: 'taskms_work_plan_items',
  task_elapsed_clocks: 'taskms_task_elapsed_clocks',
  staff_break_intervals: 'taskms_staff_break_intervals',
  work_achievements: 'taskms_work_achievements',
}

const ALLOWED_BOOL_COLS = new Set(['is_active', 'is_done', 'is_pinned', 'active'])

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...CORS, 'Content-Type': 'application/json' },
  })
}
function err(message: string, status = 400): Response {
  return json({ error: message }, status)
}
function nowIso(): string {
  return new Date().toISOString()
}
function safeText(v: unknown, max = 500): string {
  return String(v ?? '').trim().slice(0, max)
}
function toHex(arr: Uint8Array): string {
  return Array.from(arr).map((x) => x.toString(16).padStart(2, '0')).join('')
}
function randHex(bytes: number): string {
  return toHex(crypto.getRandomValues(new Uint8Array(bytes)))
}
function b64urlEncode(input: Uint8Array | string): string {
  const bytes = typeof input === 'string' ? new TextEncoder().encode(input) : input
  let s = ''
  for (const b of bytes) s += String.fromCharCode(b)
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}
function b64urlDecode(input: string): Uint8Array {
  const norm = input.replace(/-/g, '+').replace(/_/g, '/')
  const bin = atob(norm.padEnd(Math.ceil(norm.length / 4) * 4, '='))
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}
async function sha256(s: string): Promise<string> {
  return toHex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))))
}
function timingSafeEq(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}
async function pbkdf2Hash(secret: string, salt: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), 'PBKDF2', false, ['deriveBits'])
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: new TextEncoder().encode(salt), iterations: 100000, hash: 'SHA-256' },
    key,
    256,
  )
  return toHex(new Uint8Array(bits))
}
const isPin = (v: unknown): v is string => typeof v === 'string' && /^\d{4}$/.test(v)
const isValidIdent = (s: string) => /^[a-z_][a-z0-9_]*$/.test(s)

function getJwtSecret(env: Env): string {
  if (env.JWT_SECRET && env.JWT_SECRET.length >= 16) return env.JWT_SECRET
  throw new Error('Server JWT_SECRET is not configured')
}
function getLinkSecret(env: Env): string {
  const s = env.ACCESS_LINK_SECRET || env.JWT_SECRET
  if (s && s.length >= 16) return s
  throw new Error('Server access secret is not configured')
}
async function hmacHex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return toHex(new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(message))))
}
async function signJwt(env: Env, userId: string, role: string, email: string): Promise<{ token: string; expires_at: number }> {
  const iat = Math.floor(Date.now() / 1000)
  const exp = iat + 60 * 60 * 24 * 7
  const header = b64urlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }))
  const payload = b64urlEncode(JSON.stringify({ sub: userId, role, email, iat, exp }))
  const sig = b64urlEncode(new Uint8Array(await (async () => {
    const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(getJwtSecret(env)), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
    return crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${header}.${payload}`))
  })()))
  return { token: `${header}.${payload}.${sig}`, expires_at: exp }
}
async function verifyJwt(env: Env, token: string): Promise<{ sub: string; iat: number; exp: number }> {
  const parts = token.split('.')
  if (parts.length !== 3) throw new Error('Invalid token')
  const [header, payload, sig] = parts
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(getJwtSecret(env)), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const expected = b64urlEncode(new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${header}.${payload}`))))
  if (!timingSafeEq(sig, expected)) throw new Error('Invalid signature')
  const claims = JSON.parse(new TextDecoder().decode(b64urlDecode(payload))) as { sub: string; iat: number; exp: number }
  if (!claims.sub || !claims.exp || claims.exp < Math.floor(Date.now() / 1000)) throw new Error('Session expired')
  return claims
}
function sanitizeProfile(p: Profile): Omit<Profile, 'password_hash' | 'password_salt'> {
  const { password_hash: _ph, password_salt: _ps, ...rest } = p
  return rest
}
function normalizeRow(row: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(row)) {
    if (k === 'password_hash' || k === 'password_salt') continue
    if (ALLOWED_BOOL_COLS.has(k) && (v === 0 || v === 1)) out[k] = v === 1
    else if (k === 'weekly_off' && typeof v === 'string') {
      try { out[k] = JSON.parse(v) } catch { out[k] = [6] }
    } else if (k === 'details' && typeof v === 'string') {
      try { out[k] = JSON.parse(v) } catch { out[k] = {} }
    } else out[k] = v
  }
  return out
}

async function getActor(req: Request, env: Env): Promise<{ profile: Profile; userId: string }> {
  const auth = req.headers.get('Authorization') || ''
  if (!auth.startsWith('Bearer ')) throw new Error('Unauthorized')
  const claims = await verifyJwt(env, auth.slice(7))
  const row = await env.DB.prepare('SELECT * FROM taskms_profiles WHERE id = ?').bind(claims.sub).first<Profile>()
  if (!row || row.status !== 'Active') throw new Error('Account inactive or unauthorized')
  if (claims.iat <= Number(row.token_valid_after || 0)) throw new Error('Session revoked. Please sign in again')
  return { profile: row, userId: row.id }
}

async function nextCode(env: Env, counter: 'user_code' | 'project_no' | 'task_no', prefix: string): Promise<string> {
  await env.DB.prepare('INSERT OR IGNORE INTO taskms_counters (name, value) VALUES (?, 0)').bind(counter).run()
  const row = await env.DB.prepare('UPDATE taskms_counters SET value = value + 1 WHERE name = ? RETURNING value').bind(counter).first<{ value: number }>()
  return `${prefix}-${String(row?.value ?? 1).padStart(4, '0')}`
}

async function addAudit(env: Env, actorId: string, action: string, entityType: string, entityId: string | null, details: Record<string, unknown> = {}) {
  await env.DB.prepare(
    'INSERT INTO taskms_audit_logs (id, actor_id, action, entity_type, entity_id, details, created_at) VALUES (?,?,?,?,?,?,?)'
  ).bind(crypto.randomUUID(), actorId, action, entityType, entityId, JSON.stringify(details), nowIso()).run()
}
async function addTimeline(env: Env, taskId: string, actorId: string, entryType: string, description: string, visibility = 'Team') {
  await env.DB.prepare(
    'INSERT INTO taskms_task_timeline (id, task_id, actor_id, entry_type, description, visibility, created_at) VALUES (?,?,?,?,?,?,?)'
  ).bind(crypto.randomUUID(), taskId, actorId, entryType, description, visibility, nowIso()).run()
}
async function addUserTimeline(env: Env, userId: string, actorId: string, entryType: string, description: string, visibility = 'User') {
  await env.DB.prepare(
    'INSERT INTO taskms_user_timeline (id, user_id, actor_id, entry_type, description, visibility, created_at) VALUES (?,?,?,?,?,?,?)'
  ).bind(crypto.randomUUID(), userId, actorId, entryType, description, visibility, nowIso()).run()
}
async function notifyUsers(env: Env, userIds: string[], title: string, body: string, taskId?: string) {
  const unique = [...new Set(userIds)].filter(Boolean)
  const ts = nowIso()
  for (const uid of unique) {
    await env.DB.prepare(
      'INSERT INTO taskms_notifications (id, user_id, title, body, kind, task_id, created_at) VALUES (?,?,?,?,?,?,?)'
    ).bind(crypto.randomUUID(), uid, title, body, 'task', taskId || null, ts).run()
  }
}

async function getMemberRole(env: Env, userId: string, unitId: string): Promise<string | null> {
  const m = await env.DB.prepare(
    "SELECT role FROM taskms_unit_memberships WHERE unit_id = ? AND user_id = ? AND status = 'Active'"
  ).bind(unitId, userId).first<{ role: string }>()
  return m?.role ?? null
}
async function getAccessibleUnitIds(env: Env, profile: Profile): Promise<string[] | null> {
  if (profile.role === 'admin') return null // all units
  const rows = await env.DB.prepare(
    "SELECT unit_id FROM taskms_unit_memberships WHERE user_id = ? AND status = 'Active'"
  ).bind(profile.id).all<{ unit_id: string }>()
  return (rows.results || []).map((r) => r.unit_id)
}
async function requireTaskAccess(env: Env, profile: Profile, taskId: string, write = false) {
  const task = await env.DB.prepare('SELECT id, title, status, progress, created_by, supervisor_id, unit_id FROM taskms_tasks WHERE id = ?')
    .bind(taskId).first<{ id: string; title: string; status: string; progress: number; created_by: string; supervisor_id: string; unit_id: string }>()
  if (!task) throw new Error('Task not found')
  if (profile.role === 'admin') return task
  const mRole = await getMemberRole(env, profile.id, task.unit_id)
  if (!mRole) throw new Error('Not a member of this business unit')
  if (write && mRole === 'viewer') throw new Error('Viewer permission is read-only')
  if (['unit_admin', 'manager'].includes(mRole) || task.created_by === profile.id || task.supervisor_id === profile.id) return task
  const a = await env.DB.prepare('SELECT user_id FROM taskms_task_assignees WHERE task_id = ? AND user_id = ?').bind(taskId, profile.id).first()
  if (a) return task
  throw new Error('Not permitted to access this task')
}

async function runTimerTransition(env: Env, taskId: string, userId: string, actorId: string, action: string, reason: string | null, requestId: string) {
  const dup = await env.DB.prepare('SELECT timer_id, seconds_total FROM taskms_task_timer_events WHERE request_id = ?').bind(requestId).first()
  if (dup) return await env.DB.prepare('SELECT * FROM taskms_task_timers WHERE task_id = ? AND user_id = ?').bind(taskId, userId).first()

  const task = await env.DB.prepare('SELECT id, unit_id, status, estimated_minutes FROM taskms_tasks WHERE id = ?')
    .bind(taskId).first<{ id: string; unit_id: string; status: string; estimated_minutes: number }>()
  if (!task) throw new Error('Task not found')

  let timer = await env.DB.prepare('SELECT * FROM taskms_task_timers WHERE task_id = ? AND user_id = ?')
    .bind(taskId, userId).first<Record<string, unknown>>()
  const ts = nowIso()
  const nowMs = Date.now()
  if (!timer) {
    const id = crypto.randomUUID()
    await env.DB.prepare(
      "INSERT INTO taskms_task_timers (id, task_id, unit_id, user_id, state, elapsed_seconds, estimate_minutes, updated_at) VALUES (?,?,?,?, 'ready', 0, ?, ?)"
    ).bind(id, taskId, task.unit_id, userId, task.estimated_minutes || 0, ts).run()
    timer = await env.DB.prepare('SELECT * FROM taskms_task_timers WHERE id = ?').bind(id).first<Record<string, unknown>>()
  }
  const timerId = String(timer!.id)
  const state = String(timer!.state)
  let elapsed = Number(timer!.elapsed_seconds || 0)
  const lastResumed = timer!.last_resumed_at ? new Date(String(timer!.last_resumed_at)).getTime() : nowMs
  const delta = state === 'running' ? Math.max(0, Math.floor((nowMs - lastResumed) / 1000)) : 0

  if (action === 'start') {
    if (state === 'running') throw new Error('Timer already running')
    if (state === 'stopped') throw new Error('Timer already stopped')
    await env.DB.prepare("UPDATE taskms_task_timers SET state='running', started_at=COALESCE(started_at,?), last_resumed_at=?, updated_at=? WHERE id=?")
      .bind(ts, ts, ts, timerId).run()
    if (task.status === 'Assigned') {
      await env.DB.prepare("UPDATE taskms_tasks SET status='In Progress', updated_at=? WHERE id=?").bind(ts, taskId).run()
    }
    const openClock = await env.DB.prepare('SELECT id FROM taskms_task_elapsed_clocks WHERE task_id=? AND stopped_at IS NULL').bind(taskId).first()
    if (!openClock) {
      const cnt = await env.DB.prepare('SELECT COUNT(*) as c FROM taskms_task_elapsed_clocks WHERE task_id=?').bind(taskId).first<{ c: number }>()
      await env.DB.prepare('INSERT INTO taskms_task_elapsed_clocks (id, unit_id, task_id, cycle, started_at, created_at) VALUES (?,?,?,?,?,?)')
        .bind(crypto.randomUUID(), task.unit_id, taskId, (cnt?.c ?? 0) + 1, ts, ts).run()
    }
  } else if (action === 'pause') {
    if (state !== 'running') throw new Error('Timer is not running')
    elapsed += delta
    await env.DB.prepare("UPDATE taskms_task_timers SET state='paused', elapsed_seconds=?, last_resumed_at=NULL, updated_at=? WHERE id=?")
      .bind(elapsed, ts, timerId).run()
    await env.DB.prepare('INSERT INTO taskms_staff_break_intervals (id, task_id, timer_id, unit_id, user_id, started_at, reason, created_at) VALUES (?,?,?,?,?,?,?,?)')
      .bind(crypto.randomUUID(), taskId, timerId, task.unit_id, userId, ts, reason || 'Paused', ts).run()
  } else if (action === 'resume') {
    if (state !== 'paused') throw new Error('Timer is not paused')
    await env.DB.prepare("UPDATE taskms_task_timers SET state='running', last_resumed_at=?, updated_at=? WHERE id=?")
      .bind(ts, ts, timerId).run()
    await env.DB.prepare('UPDATE taskms_staff_break_intervals SET ended_at=? WHERE timer_id=? AND ended_at IS NULL')
      .bind(ts, timerId).run()
  } else if (action === 'stop') {
    if (state === 'stopped') return timer
    elapsed += delta
    await env.DB.prepare("UPDATE taskms_task_timers SET state='stopped', elapsed_seconds=?, last_resumed_at=NULL, ended_at=?, updated_at=? WHERE id=?")
      .bind(elapsed, ts, ts, timerId).run()
    await env.DB.prepare('UPDATE taskms_staff_break_intervals SET ended_at=? WHERE timer_id=? AND ended_at IS NULL')
      .bind(ts, timerId).run()
  }

  await env.DB.prepare(
    'INSERT INTO taskms_task_timer_events (id, timer_id, task_id, user_id, actor_id, event_type, reason, seconds_total, request_id, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)'
  ).bind(crypto.randomUUID(), timerId, taskId, userId, actorId, action, reason, elapsed, requestId, ts).run()
  await addTimeline(env, taskId, actorId, `Timer ${action}`, reason || `Timer ${action} (${elapsed}s)`)
  return await env.DB.prepare('SELECT * FROM taskms_task_timers WHERE id = ?').bind(timerId).first()
}

async function handleAuth(req: Request, env: Env, sub: string): Promise<Response> {
  if (sub === 'login' && req.method === 'POST') {
    const body = (await req.json()) as { email?: string; password?: string }
    const email = safeText(body.email, 254).toLowerCase()
    const password = String(body.password || '')
    if (!email || !password) return err('Email and password are required', 400)
    const user = await env.DB.prepare('SELECT * FROM taskms_profiles WHERE lower(email) = ?').bind(email).first<Profile>()
    if (!user || !user.password_hash || !user.password_salt) return err('Invalid login credentials', 401)
    if (user.status !== 'Active') return err('Account is inactive', 403)
    const computed = await pbkdf2Hash(password, user.password_salt)
    if (!timingSafeEq(computed, user.password_hash)) return err('Invalid login credentials', 401)
    const { token, expires_at } = await signJwt(env, user.id, user.role, user.email)
    const clean = sanitizeProfile(user)
    return json({ session: { access_token: token, token_type: 'bearer', expires_at, user: { id: user.id, email: user.email, role: user.role } }, profile: clean })
  }
  if (sub === 'me' && req.method === 'GET') {
    const { profile } = await getActor(req, env)
    const dept = profile.department_id
      ? await env.DB.prepare('SELECT name FROM taskms_departments WHERE id = ?').bind(profile.department_id).first<{ name: string }>()
      : null
    return json({ user: { id: profile.id, email: profile.email, role: profile.role }, profile: { ...sanitizeProfile(profile), departments: dept || null } })
  }
  if (sub === 'logout' && req.method === 'POST') {
    return json({ success: true })
  }
  if (sub === 'change-password' && req.method === 'POST') {
    const { profile } = await getActor(req, env)
    const body = (await req.json()) as { current_password?: string; new_password?: string }
    const current = String(body.current_password || '')
    const next = String(body.new_password || '')
    if (next.length < 8) return err('New password must be at least 8 characters', 400)
    if (profile.password_hash && profile.password_salt) {
      const check = await pbkdf2Hash(current, profile.password_salt)
      if (!timingSafeEq(check, profile.password_hash)) return err('Current password is incorrect', 401)
    }
    const salt = randHex(18)
    const hash = await pbkdf2Hash(next, salt)
    const cutoff = Math.floor(Date.now() / 1000) - 1
    await env.DB.prepare('UPDATE taskms_profiles SET password_hash=?, password_salt=?, token_valid_after=?, updated_at=? WHERE id=?')
      .bind(hash, salt, cutoff, nowIso(), profile.id).run()
    const { token, expires_at } = await signJwt(env, profile.id, profile.role, profile.email)
    return json({ success: true, session: { access_token: token, token_type: 'bearer', expires_at, user: { id: profile.id, email: profile.email, role: profile.role } } })
  }
  return err('Not found', 404)
}

async function handleStaffAuth(req: Request, env: Env): Promise<Response> {
  if (req.method !== 'POST') return err('Method not allowed', 405)
  const body = (await req.json()) as { action?: string; token?: string; pin?: string }
  const action = String(body.action || '')
  const token = String(body.token || '')
  if (!/^[a-f0-9]{64}$/.test(token)) return err('Invalid access link', 401)
  const tokenHash = await sha256(token)
  const link = await env.DB.prepare('SELECT * FROM taskms_user_access_links WHERE token_hash = ? AND is_active = 1')
    .bind(tokenHash).first<Record<string, unknown>>()
  if (!link) return err('Invalid or revoked access link', 401)
  const user = await env.DB.prepare('SELECT * FROM taskms_profiles WHERE id = ?').bind(String(link.user_id)).first<Profile>()
  if (!user || user.status !== 'Active' || user.role !== 'staff') return err('User account unavailable', 403)
  if (action === 'identify') {
    return json({ user: { full_name: user.full_name, user_code: user.user_code, designation: user.designation } })
  }
  if (action !== 'login') return err('Unsupported login action', 400)
  if (link.locked_until && new Date(String(link.locked_until)).getTime() > Date.now()) {
    return err('Too many attempts. Try again after 15 minutes.', 429)
  }
  if (!isPin(body.pin)) return err('Enter a valid 4-digit PIN', 400)
  const supplied = await pbkdf2Hash(body.pin, String(link.pin_salt))
  if (!timingSafeEq(supplied, String(link.pin_hash))) {
    const failures = Number(link.failures || 0) + 1
    const lockUntil = failures >= 5 ? new Date(Date.now() + 15 * 60 * 1000).toISOString() : null
    await env.DB.prepare('UPDATE taskms_user_access_links SET failures=?, locked_until=?, updated_at=? WHERE id=?')
      .bind(failures, lockUntil, nowIso(), String(link.id)).run()
    return err(failures >= 5 ? 'Too many attempts. Login locked for 15 minutes.' : 'Incorrect PIN', failures >= 5 ? 429 : 401)
  }
  await env.DB.prepare('UPDATE taskms_user_access_links SET failures=0, locked_until=NULL, last_used_at=?, updated_at=? WHERE id=?')
    .bind(nowIso(), nowIso(), String(link.id)).run()
  const { token: jwt, expires_at } = await signJwt(env, user.id, user.role, user.email)
  return json({ session: { access_token: jwt, token_type: 'bearer', expires_at, user: { id: user.id, email: user.email, role: user.role } }, profile: sanitizeProfile(user) })
}

async function handleQuery(req: Request, env: Env): Promise<Response> {
  if (req.method !== 'POST') return err('Method not allowed', 405)
  const { profile } = await getActor(req, env)
  const body = (await req.json()) as {
    table: string
    select?: string
    filters?: Array<{ op: string; col: string; val?: unknown }>
    order?: Array<{ col: string; ascending?: boolean }>
    limit?: number
  }
  const dbTable = TABLE_MAP[body.table]
  if (!dbTable) return err(`Table not allowed: ${body.table}`, 403)
  if (body.table === 'audit_logs' && profile.role !== 'admin') return json({ data: [] })

  const where: string[] = []
  const params: unknown[] = []
  const unitIds = await getAccessibleUnitIds(env, profile)

  // Apply unit/user scoping
  if (body.table === 'notifications') {
    where.push('user_id = ?')
    params.push(profile.id)
  } else if (body.table === 'business_units' && unitIds !== null) {
    if (!unitIds.length) return json({ data: [] })
    where.push(`id IN (${unitIds.map(() => '?').join(',')})`)
    params.push(...unitIds)
  } else if (
    ['tasks', 'projects', 'notices', 'departments', 'recurring_rules', 'task_timers', 'work_plans', 'work_holidays', 'working_calendars', 'task_elapsed_clocks', 'staff_break_intervals', 'work_achievements'].includes(body.table) &&
    unitIds !== null
  ) {
    if (!unitIds.length) return json({ data: [] })
    where.push(`unit_id IN (${unitIds.map(() => '?').join(',')})`)
    params.push(...unitIds)
  }

  for (const f of body.filters || []) {
    if (!f.col || f.col.includes('.')) continue // relation filters handled after hydration
    if (!isValidIdent(f.col)) continue
    if (f.op === 'eq') {
      if (f.val === null) where.push(`${f.col} IS NULL`)
      else {
        where.push(`${f.col} = ?`)
        params.push(typeof f.val === 'boolean' ? (f.val ? 1 : 0) : f.val)
      }
    } else if (f.op === 'neq') {
      where.push(`${f.col} != ?`)
      params.push(f.val)
    } else if (f.op === 'is' && f.val === null) {
      where.push(`${f.col} IS NULL`)
    } else if (f.op === 'in' && Array.isArray(f.val)) {
      if (!f.val.length) return json({ data: [] })
      where.push(`${f.col} IN (${f.val.map(() => '?').join(',')})`)
      params.push(...f.val)
    } else if (f.op === 'gte') {
      where.push(`${f.col} >= ?`)
      params.push(f.val)
    } else if (f.op === 'lte') {
      where.push(`${f.col} <= ?`)
      params.push(f.val)
    }
  }

  const orderSql = (body.order || [])
    .filter((o) => isValidIdent(o.col))
    .map((o) => `${o.col} ${o.ascending === false ? 'DESC' : 'ASC'}`)
    .join(', ')
  const lim = Math.min(Math.max(Number(body.limit) || 500, 1), 1000)
  const sql = `SELECT * FROM ${dbTable}${where.length ? ` WHERE ${where.join(' AND ')}` : ''}${orderSql ? ` ORDER BY ${orderSql}` : ''} LIMIT ${lim}`
  const res = await env.DB.prepare(sql).bind(...params).all<Record<string, unknown>>()
  let rows = (res.results || []).map(normalizeRow)

  const sel = body.select || '*'
  // Hydrate relations commonly requested by frontend
  if (body.table === 'profiles' && rows.length) {
    const [depts, members] = await Promise.all([
      sel.includes('departments') ? env.DB.prepare('SELECT id, name FROM taskms_departments').all<{ id: string; name: string }>() : Promise.resolve({ results: [] }),
      sel.includes('unit_memberships') ? env.DB.prepare('SELECT unit_id, user_id, role, status FROM taskms_unit_memberships').all<Record<string, unknown>>() : Promise.resolve({ results: [] }),
    ])
    const deptMap = new Map((depts.results || []).map((d) => [d.id, { name: d.name }]))
    rows = rows.map((r) => ({
      ...r,
      ...(sel.includes('departments') ? { departments: r.department_id ? deptMap.get(String(r.department_id)) || null : null } : {}),
      ...(sel.includes('unit_memberships') ? { unit_memberships: (members.results || []).filter((m) => m.user_id === r.id) } : {}),
    }))
    // Apply nested unit_memberships filters if present
    const mFilters = (body.filters || []).filter((f) => f.col.startsWith('unit_memberships.'))
    if (mFilters.length) {
      rows = rows.filter((r) => {
        const ms = (r.unit_memberships as Record<string, unknown>[]) || []
        return ms.some((m) => mFilters.every((mf) => m[mf.col.split('.')[1]] === mf.val))
      })
    }
  } else if (body.table === 'tasks' && rows.length) {
    const [projs, assn, profs] = await Promise.all([
      sel.includes('projects') ? env.DB.prepare('SELECT id, name FROM taskms_projects').all<{ id: string; name: string }>() : Promise.resolve({ results: [] }),
      sel.includes('task_assignees') ? env.DB.prepare('SELECT task_id, user_id, progress FROM taskms_task_assignees').all<Record<string, unknown>>() : Promise.resolve({ results: [] }),
      sel.includes('profiles') ? env.DB.prepare('SELECT id, full_name FROM taskms_profiles').all<{ id: string; full_name: string }>() : Promise.resolve({ results: [] }),
    ])
    const projMap = new Map((projs.results || []).map((p) => [p.id, { name: p.name }]))
    const profMap = new Map((profs.results || []).map((p) => [p.id, { full_name: p.full_name }]))
    rows = rows.map((r) => ({
      ...r,
      ...(sel.includes('projects') ? { projects: r.project_id ? projMap.get(String(r.project_id)) || null : null } : {}),
      ...(sel.includes('task_assignees') ? {
        task_assignees: (assn.results || [])
          .filter((a) => a.task_id === r.id)
          .map((a) => ({ user_id: a.user_id, progress: a.progress, profiles: profMap.get(String(a.user_id)) || null })),
      } : {}),
    }))
  } else if (body.table === 'notices' && rows.length && sel.includes('notice_reads')) {
    const reads = await env.DB.prepare('SELECT notice_id, user_id FROM taskms_notice_reads').all<{ notice_id: string; user_id: string }>()
    rows = rows.map((r) => ({
      ...r,
      notice_reads: (reads.results || []).filter((nr) => nr.notice_id === r.id).map((nr) => ({ user_id: nr.user_id })),
    }))
  } else if (body.table === 'task_followups' && rows.length && sel.includes('tasks')) {
    const tasks = await env.DB.prepare('SELECT id, task_no, title, unit_id FROM taskms_tasks').all<Record<string, unknown>>()
    const tMap = new Map((tasks.results || []).map((t) => [String(t.id), t]))
    rows = rows
      .map((r) => ({ ...r, tasks: tMap.get(String(r.task_id)) || null }))
      .filter((r) => unitIds === null || (r.tasks && unitIds.includes(String((r.tasks as Record<string, unknown>).unit_id))))
  } else if (body.table === 'task_timers' && rows.length) {
    const [profs, tasks] = await Promise.all([
      env.DB.prepare('SELECT id, full_name FROM taskms_profiles').all<{ id: string; full_name: string }>(),
      env.DB.prepare('SELECT id, title, task_no, status, priority, due_date, estimated_minutes FROM taskms_tasks').all<Record<string, unknown>>(),
    ])
    const pMap = new Map((profs.results || []).map((p) => [p.id, { full_name: p.full_name }]))
    const tMap = new Map((tasks.results || []).map((t) => [String(t.id), t]))
    rows = rows.map((r) => ({
      ...r,
      profiles: pMap.get(String(r.user_id)) || null,
      tasks: tMap.get(String(r.task_id)) || null,
    }))
  } else if (body.table === 'work_plan_items' && rows.length) {
    const [plans, tasks, assn] = await Promise.all([
      env.DB.prepare('SELECT id, unit_id FROM taskms_work_plans').all<{ id: string; unit_id: string }>(),
      env.DB.prepare('SELECT id, title, task_no, status, completed_at, due_date, progress FROM taskms_tasks').all<Record<string, unknown>>(),
      env.DB.prepare('SELECT task_id, user_id FROM taskms_task_assignees').all<{ task_id: string; user_id: string }>(),
    ])
    const plMap = new Map((plans.results || []).map((p) => [p.id, { unit_id: p.unit_id }]))
    const tMap = new Map((tasks.results || []).map((t) => [String(t.id), t]))
    rows = rows.map((r) => {
      const t = tMap.get(String(r.task_id))
      return {
        ...r,
        work_plans: plMap.get(String(r.plan_id)) || null,
        tasks: t ? { ...t, task_assignees: (assn.results || []).filter((a) => a.task_id === r.task_id).map((a) => ({ user_id: a.user_id })) } : null,
      }
    }).filter((r) => unitIds === null || (r.work_plans && unitIds.includes(String((r.work_plans as { unit_id: string }).unit_id))))
  } else if (body.table === 'task_notes' && rows.length) {
    if (profile.role === 'staff') rows = rows.filter((r) => r.visibility === 'Team')
    else if (profile.role === 'manager') rows = rows.filter((r) => r.visibility !== 'Admin')
  }

  return json({ data: rows })
}

async function handleTaskApi(req: Request, env: Env): Promise<Response> {
  if (req.method !== 'POST') return err('Method not allowed', 405)
  const { profile, userId: myId } = await getActor(req, env)
  const body = (await req.json()) as Record<string, unknown>
  const action = String(body.action || '')

  const adminOnly = () => { if (profile.role !== 'admin') throw new Error('Admin access required') }
  const managerOnly = () => { if (!['admin', 'manager'].includes(profile.role)) throw new Error('Manager or Admin access required') }
  const canManage = async (unitId: string) => {
    if (profile.role === 'admin') return
    const r = await getMemberRole(env, myId, unitId)
    if (!r || !['manager', 'unit_admin'].includes(r)) throw new Error('Manager access required for this business unit')
  }
  const canView = async (unitId: string) => {
    if (profile.role === 'admin') return
    if (!(await getMemberRole(env, myId, unitId))) throw new Error('No access to this business unit')
  }
  const defaultUnit = async (): Promise<string> => {
    const u = await env.DB.prepare("SELECT id FROM taskms_business_units WHERE code='TRAINING' LIMIT 1").first<{ id: string }>()
    if (!u) {
      const anyU = await env.DB.prepare('SELECT id FROM taskms_business_units LIMIT 1').first<{ id: string }>()
      if (!anyU) throw new Error('No business unit exists')
      return anyU.id
    }
    return u.id
  }
  const mustUnit = async (raw: unknown): Promise<string> => {
    const id = String(raw || (await defaultUnit()))
    const u = await env.DB.prepare("SELECT id FROM taskms_business_units WHERE id=? AND status='Active'").bind(id).first<{ id: string }>()
    if (!u) throw new Error('Business unit unavailable')
    return u.id
  }
  const task = () => requireTaskAccess(env, profile, String(body.task_id || ''), true)
  const taskManager = async () => {
    const t = await task()
    await canManage(t.unit_id)
    return t
  }
  const checkAssignees = async (raw: unknown, unitId: string): Promise<string[]> => {
    const ids = Array.isArray(raw) ? [...new Set(raw.map(String).filter(Boolean))] : []
    if (!ids.length) throw new Error('Select at least one assignee')
    const marks = ids.map(() => '?').join(',')
    const profs = await env.DB.prepare(`SELECT id, status, manager_id FROM taskms_profiles WHERE id IN (${marks})`).bind(...ids).all<{ id: string; status: string; manager_id: string | null }>()
    if ((profs.results || []).length !== ids.length || (profs.results || []).some((u) => u.status !== 'Active')) {
      throw new Error('An assignee is invalid or inactive')
    }
    const mems = await env.DB.prepare(`SELECT user_id FROM taskms_unit_memberships WHERE unit_id=? AND status='Active' AND user_id IN (${marks})`).bind(unitId, ...ids).all()
    if ((mems.results || []).length !== ids.length) throw new Error('All assignees must belong to the selected business unit')
    return ids
  }

  const ts = nowIso()

  switch (action) {
    case 'create_user': {
      adminOnly()
      const full_name = safeText(body.full_name, 120)
      const role = safeText(body.role, 20)
      const providedEmail = safeText(body.email, 254).toLowerCase()
      const email = providedEmail || (role === 'staff' ? `staff-${randHex(8)}@example.invalid` : '')
      if (full_name.length < 2 || !['staff', 'manager', 'admin'].includes(role)) throw new Error('Valid name and role required')
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('A valid email is required for Admin and Manager')
      const unitId = await mustUnit(body.unit_id)
      const newId = crypto.randomUUID()
      const userCode = await nextCode(env, 'user_code', 'EMP')
      const tempPassword = randHex(8) + 'A!'
      const salt = randHex(18)
      const hash = await pbkdf2Hash(tempPassword, salt)
      await env.DB.prepare(
        `INSERT INTO taskms_profiles (id, user_code, full_name, email, password_hash, password_salt, phone, alternate_phone, address, joining_date, designation, department_id, manager_id, role, status, created_at, updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,'Active',?,?)`
      ).bind(
        newId, userCode, full_name, email, hash, salt,
        safeText(body.phone, 30) || null, safeText(body.alternate_phone, 30) || null,
        safeText(body.address, 500) || null, body.joining_date || null,
        safeText(body.designation, 80) || null, body.department_id || null,
        body.manager_id || null, role, ts, ts,
      ).run()
      await env.DB.prepare(
        "INSERT INTO taskms_unit_memberships (id, unit_id, user_id, role, status, created_at) VALUES (?,?,?,?,'Active',?)"
      ).bind(crypto.randomUUID(), unitId, newId, role === 'admin' ? 'unit_admin' : role === 'manager' ? 'manager' : 'staff', ts).run()

      let access: Record<string, unknown> = {}
      if (role === 'staff') {
        const pin = String(1000 + (crypto.getRandomValues(new Uint32Array(1))[0] % 9000))
        const nonce = randHex(24)
        const token = await hmacHex(getLinkSecret(env), `${newId}:${nonce}`)
        const pinSalt = randHex(18)
        await env.DB.prepare(
          'INSERT INTO taskms_user_access_links (id, user_id, nonce, token_hash, pin_salt, pin_hash, is_active, created_at, updated_at) VALUES (?,?,?,?,?,?,1,?,?)'
        ).bind(crypto.randomUUID(), newId, nonce, await sha256(token), pinSalt, await pbkdf2Hash(pin, pinSalt), ts, ts).run()
        access = { temporary_pin: pin, link_token: token }
      } else {
        access = { temporary_password: tempPassword }
      }
      await addUserTimeline(env, newId, myId, 'Account Created', `Account created with role ${role}`)
      await addAudit(env, myId, 'USER_CREATED', 'profile', newId, { role })
      return json({ user: { id: newId, user_code: userCode, full_name, email, role }, ...access })
    }
    case 'update_user': {
      adminOnly()
      const id = String(body.user_id || '')
      const allowed = ['full_name', 'phone', 'alternate_phone', 'address', 'joining_date', 'designation', 'department_id', 'manager_id', 'status', 'role']
      const sets: string[] = []
      const params: unknown[] = []
      for (const k of allowed) {
        if (Object.hasOwn(body, k)) {
          if (id === myId && k === 'status' && body[k] !== 'Active') throw new Error('Cannot deactivate yourself')
          if (id === myId && k === 'role' && body[k] !== 'admin') throw new Error('Cannot demote yourself')
          sets.push(`${k} = ?`)
          params.push(body[k] || null)
        }
      }
      if (sets.length) {
        sets.push('updated_at = ?')
        params.push(ts, id)
        await env.DB.prepare(`UPDATE taskms_profiles SET ${sets.join(', ')} WHERE id = ?`).bind(...params).run()
      }
      if (body.status && body.status !== 'Active') {
        await env.DB.prepare('UPDATE taskms_user_access_links SET is_active=0 WHERE user_id=?').bind(id).run()
        await env.DB.prepare('UPDATE taskms_profiles SET token_valid_after=? WHERE id=?').bind(Math.floor(Date.now() / 1000), id).run()
      } else if (body.status === 'Active') {
        await env.DB.prepare('UPDATE taskms_user_access_links SET is_active=1 WHERE user_id=?').bind(id).run()
      }
      const user = await env.DB.prepare('SELECT id, full_name, status, role FROM taskms_profiles WHERE id=?').bind(id).first()
      await addUserTimeline(env, id, myId, 'Profile Updated', `Fields changed: ${Object.keys(body).filter((k) => allowed.includes(k)).join(', ')}`)
      return json({ user })
    }
    case 'add_user_note': {
      const id = String(body.user_id || '')
      const note = safeText(body.note, 2500)
      if (!note) throw new Error('Note is required')
      if (profile.role !== 'admin' && id !== myId) throw new Error('Cannot add notes to this profile')
      const visibility = body.visibility === 'Admin' && profile.role === 'admin' ? 'Admin' : 'User'
      await addUserTimeline(env, id, myId, 'Note', note, visibility)
      return json({ success: true })
    }
    case 'get_link': {
      adminOnly()
      const uid = String(body.user_id || '')
      const target = await env.DB.prepare('SELECT role, status FROM taskms_profiles WHERE id=?').bind(uid).first<{ role: string; status: string }>()
      if (!target || target.role !== 'staff') throw new Error('Only staff accounts support QR access')
      if (target.status !== 'Active') throw new Error('Activate the staff account before opening its QR link')
      const link = await env.DB.prepare('SELECT * FROM taskms_user_access_links WHERE user_id=?').bind(uid).first<Record<string, unknown>>()
      if (!link) {
        const pin = String(1000 + (crypto.getRandomValues(new Uint32Array(1))[0] % 9000))
        const nonce = randHex(24)
        const token = await hmacHex(getLinkSecret(env), `${uid}:${nonce}`)
        const salt = randHex(18)
        await env.DB.prepare('INSERT INTO taskms_user_access_links (id, user_id, nonce, token_hash, pin_salt, pin_hash, is_active, created_at, updated_at) VALUES (?,?,?,?,?,?,1,?,?)')
          .bind(crypto.randomUUID(), uid, nonce, await sha256(token), salt, await pbkdf2Hash(pin, salt), ts, ts).run()
        return json({ link_token: token, temporary_pin: pin, restored: true })
      }
      const token = await hmacHex(getLinkSecret(env), `${uid}:${String(link.nonce)}`)
      return json({ link_token: token })
    }
    case 'rotate_link': {
      adminOnly()
      const uid = String(body.user_id || '')
      const nonce = randHex(24)
      const token = await hmacHex(getLinkSecret(env), `${uid}:${nonce}`)
      await env.DB.prepare('UPDATE taskms_user_access_links SET nonce=?, token_hash=?, failures=0, locked_until=NULL, updated_at=? WHERE user_id=?')
        .bind(nonce, await sha256(token), ts, uid).run()
      await env.DB.prepare('UPDATE taskms_profiles SET token_valid_after=? WHERE id=?').bind(Math.floor(Date.now() / 1000), uid).run()
      await addUserTimeline(env, uid, myId, 'QR Regenerated', 'A new secure access link was issued')
      return json({ link_token: token })
    }
    case 'reset_pin': {
      adminOnly()
      const uid = String(body.user_id || '')
      const pin = String(1000 + (crypto.getRandomValues(new Uint32Array(1))[0] % 9000))
      const salt = randHex(18)
      await env.DB.prepare('UPDATE taskms_user_access_links SET pin_hash=?, pin_salt=?, failures=0, locked_until=NULL, updated_at=? WHERE user_id=?')
        .bind(await pbkdf2Hash(pin, salt), salt, ts, uid).run()
      await env.DB.prepare('UPDATE taskms_profiles SET token_valid_after=? WHERE id=?').bind(Math.floor(Date.now() / 1000), uid).run()
      await addUserTimeline(env, uid, myId, 'PIN Reset', 'Access PIN reset by administrator')
      return json({ temporary_pin: pin })
    }
    case 'change_pin': {
      if (profile.role !== 'staff') throw new Error('PIN change is for QR staff users')
      if (!isPin(body.current_pin) || !isPin(body.new_pin) || body.current_pin === body.new_pin) throw new Error('Supply current and different new 4-digit PINs')
      const l = await env.DB.prepare('SELECT pin_hash, pin_salt FROM taskms_user_access_links WHERE user_id=?').bind(myId).first<{ pin_hash: string; pin_salt: string }>()
      if (!l || !timingSafeEq(await pbkdf2Hash(body.current_pin, l.pin_salt), l.pin_hash)) throw new Error('Current PIN incorrect')
      const salt = randHex(18)
      await env.DB.prepare('UPDATE taskms_user_access_links SET pin_hash=?, pin_salt=?, updated_at=? WHERE user_id=?').bind(await pbkdf2Hash(body.new_pin, salt), salt, ts, myId).run()
      return json({ success: true })
    }
    case 'create_task': {
      managerOnly()
      const unitId = await mustUnit(body.unit_id)
      await canManage(unitId)
      const title = safeText(body.title, 220)
      if (title.length < 3) throw new Error('Task title must be at least 3 characters')
      const assignees = await checkAssignees(body.assignees, unitId)
      const reqId = String(body.client_request_id || crypto.randomUUID())
      const dup = await env.DB.prepare('SELECT id, task_no, title FROM taskms_tasks WHERE client_request_id=?').bind(reqId).first()
      if (dup) return json({ task: dup, duplicate: true })
      const taskId = crypto.randomUUID()
      const taskNo = await nextCode(env, 'task_no', 'TSK')
      const priority = ['Low', 'Normal', 'High', 'Urgent'].includes(String(body.priority)) ? String(body.priority) : 'Normal'
      await env.DB.prepare(
        `INSERT INTO taskms_tasks (id, unit_id, task_no, title, description, project_id, priority, status, progress, start_date, due_date, due_time, estimated_minutes, created_by, supervisor_id, client_request_id, created_at, updated_at)
         VALUES (?,?,?,?,?,?,?,'Assigned',0,?,?,?,?,?,?,?,?,?)`
      ).bind(
        taskId, unitId, taskNo, title, safeText(body.description, 8000) || null, body.project_id || null, priority,
        body.start_date || null, body.due_date || null, body.due_time || null,
        Math.max(0, Math.min(100000, Math.trunc(Number(body.estimated_minutes) || 0))),
        myId, body.supervisor_id || myId, reqId, ts, ts,
      ).run()
      for (const uid of assignees) {
        await env.DB.prepare('INSERT INTO taskms_task_assignees (id, task_id, user_id, assigned_by, progress, created_at) VALUES (?,?,?,?,0,?)')
          .bind(crypto.randomUUID(), taskId, uid, myId, ts).run()
        await addUserTimeline(env, uid, myId, 'Task Assigned', `Assigned ${taskNo}: ${title}`)
      }
      await addTimeline(env, taskId, myId, 'Task Created', 'Task created and assigned')
      await notifyUsers(env, assignees, 'New Task Assigned', `${taskNo} · ${title}`, taskId)
      await addAudit(env, myId, 'TASK_CREATED', 'task', taskId, { assignees })
      return json({ task: { id: taskId, task_no: taskNo, title } })
    }
    case 'update_task': {
      const t = await taskManager()
      if (['Completed', 'Cancelled'].includes(t.status)) throw new Error('Reopen task before editing')
      const allowed = ['title', 'description', 'priority', 'due_date', 'due_time', 'start_date', 'project_id', 'estimated_minutes']
      const sets: string[] = []
      const params: unknown[] = []
      for (const k of allowed) {
        if (Object.hasOwn(body, k)) {
          sets.push(`${k} = ?`)
          params.push(body[k] || null)
        }
      }
      if (sets.length) {
        sets.push('updated_at = ?')
        params.push(ts, t.id)
        await env.DB.prepare(`UPDATE taskms_tasks SET ${sets.join(', ')} WHERE id=?`).bind(...params).run()
      }
      await addTimeline(env, t.id, myId, 'Task Updated', 'Task details updated')
      return json({ success: true })
    }
    case 'assign_task': {
      const t = await taskManager()
      const ids = await checkAssignees(body.assignees, t.unit_id)
      const prev = await env.DB.prepare('SELECT user_id FROM taskms_task_assignees WHERE task_id=?').bind(t.id).all<{ user_id: string }>()
      const old = (prev.results || []).map((x) => x.user_id)
      const additions = ids.filter((id) => !old.includes(id))
      const removals = old.filter((id) => !ids.includes(id))
      for (const uid of additions) {
        await env.DB.prepare('INSERT OR IGNORE INTO taskms_task_assignees (id, task_id, user_id, assigned_by, progress, created_at) VALUES (?,?,?,?,0,?)')
          .bind(crypto.randomUUID(), t.id, uid, myId, ts).run()
      }
      for (const uid of removals) {
        await env.DB.prepare('DELETE FROM taskms_task_assignees WHERE task_id=? AND user_id=?').bind(t.id, uid).run()
      }
      await addTimeline(env, t.id, myId, 'Reassigned', `Assignees updated (+${additions.length}, -${removals.length})`)
      await notifyUsers(env, additions, 'New Task Assigned', t.title, t.id)
      return json({ success: true })
    }
    case 'update_progress': {
      const t = await task()
      if (['Completed', 'Cancelled', 'Review'].includes(t.status)) throw new Error('Progress cannot change in current status')
      const value = Number(body.progress)
      if (!Number.isInteger(value) || value < 0 || value > 100) throw new Error('Progress must be 0–100')
      const assignee = String(body.assignee_id || myId)
      await env.DB.prepare('UPDATE taskms_task_assignees SET progress=? WHERE task_id=? AND user_id=?').bind(value, t.id, assignee).run()
      const all = await env.DB.prepare('SELECT progress FROM taskms_task_assignees WHERE task_id=?').bind(t.id).all<{ progress: number }>()
      const list = all.results || []
      const mean = Math.round(list.reduce((a, b) => a + Number(b.progress || 0), 0) / Math.max(list.length, 1))
      await env.DB.prepare("UPDATE taskms_tasks SET progress=?, status=CASE WHEN status='Assigned' THEN 'In Progress' ELSE status END, updated_at=? WHERE id=?")
        .bind(mean, ts, t.id).run()
      await addTimeline(env, t.id, myId, 'Progress Updated', `Progress updated to ${value}% (overall ${mean}%)`)
      return json({ progress: mean })
    }
    case 'timer_transition': {
      const t = await task()
      const act = String(body.timer_action || '')
      if (!['start', 'pause', 'resume', 'stop'].includes(act)) throw new Error('Invalid timer control')
      const target = String(body.user_id || myId)
      const reason = safeText(body.reason, 500) || null
      if (act === 'pause' && !reason) throw new Error('Pause reason required')
      const reqId = String(body.request_id || crypto.randomUUID())
      const timer = await runTimerTransition(env, t.id, target, myId, act, reason, reqId)
      await addAudit(env, myId, `TIMER_${act.toUpperCase()}`, 'task', t.id, { staff_id: target, reason })
      return json({ timer, success: true })
    }
    case 'verify_task_time': {
      const t = await taskManager()
      const staff = String(body.user_id || '')
      const timer = await env.DB.prepare('SELECT elapsed_seconds, state FROM taskms_task_timers WHERE task_id=? AND user_id=?').bind(t.id, staff).first<{ elapsed_seconds: number; state: string }>()
      if (!timer || timer.state !== 'stopped') throw new Error('Stopped staff timer not found')
      const seconds = Number(body.verified_seconds)
      const remarks = safeText(body.remarks, 1000)
      await env.DB.prepare('INSERT INTO taskms_task_time_reviews (id, task_id, user_id, reviewer_id, logged_seconds, verified_seconds, remarks, created_at) VALUES (?,?,?,?,?,?,?,?)')
        .bind(crypto.randomUUID(), t.id, staff, myId, timer.elapsed_seconds, seconds, remarks, ts).run()
      await addTimeline(env, t.id, myId, 'Time Verified', `Staff time verified: ${seconds}s. ${remarks}`)
      return json({ success: true })
    }
    case 'change_status': {
      const t = await task()
      const next = String(body.status || '')
      if (!TRANSITIONS[t.status]?.includes(next)) throw new Error(`Invalid transition ${t.status} → ${next}`)
      if (next === 'Completed' || t.status === 'Completed' || next === 'Cancelled') await canManage(t.unit_id)
      if (t.status === 'Review' && next === 'Completed') throw new Error('Use Review Approve action')
      if (next === 'Review') {
        const active = await env.DB.prepare("SELECT user_id FROM taskms_task_timers WHERE task_id=? AND state IN ('running','paused')").bind(t.id).all<{ user_id: string }>()
        for (const r of active.results || []) {
          await runTimerTransition(env, t.id, r.user_id, myId, 'stop', 'Submitted for review', crypto.randomUUID())
        }
        await env.DB.prepare('UPDATE taskms_task_elapsed_clocks SET stopped_at=?, stop_reason=? WHERE task_id=? AND stopped_at IS NULL')
          .bind(ts, 'Submitted for review', t.id).run()
      }
      await env.DB.prepare('UPDATE taskms_tasks SET status=?, completed_at=?, completed_by=?, updated_at=? WHERE id=?')
        .bind(next, next === 'Completed' ? ts : null, next === 'Completed' ? myId : null, ts, t.id).run()
      await addTimeline(env, t.id, myId, 'Status Changed', `${t.status} → ${next}`)
      return json({ success: true })
    }
    case 'review_task': {
      const t = await taskManager()
      if (t.status !== 'Review') throw new Error('Only a task in Review can be decided')
      const decision = String(body.decision || '')
      if (!['Approved', 'Returned'].includes(decision)) throw new Error('Invalid review decision')
      const remarks = safeText(body.remarks, 2000)
      if (decision === 'Returned' && !remarks) throw new Error('Correction remarks required')
      const next = decision === 'Approved' ? 'Completed' : 'In Progress'
      await env.DB.prepare('UPDATE taskms_tasks SET status=?, progress=?, completed_at=?, completed_by=?, updated_at=? WHERE id=?')
        .bind(next, decision === 'Approved' ? 100 : t.progress, decision === 'Approved' ? ts : null, decision === 'Approved' ? myId : null, ts, t.id).run()
      await env.DB.prepare('INSERT INTO taskms_task_reviews (id, task_id, reviewer_id, decision, remarks, created_at) VALUES (?,?,?,?,?,?)')
        .bind(crypto.randomUUID(), t.id, myId, decision, remarks, ts).run()
      await addTimeline(env, t.id, myId, decision === 'Approved' ? 'Approved' : 'Returned for Correction', remarks || decision)
      const assn = await env.DB.prepare('SELECT user_id FROM taskms_task_assignees WHERE task_id=?').bind(t.id).all<{ user_id: string }>()
      await notifyUsers(env, (assn.results || []).map((a) => a.user_id), decision === 'Approved' ? 'Task Approved' : 'Task Returned', t.title, t.id)
      return json({ success: true })
    }
    case 'add_note': {
      const t = await task()
      const content = safeText(body.body, 4000)
      if (!content) throw new Error('Note required')
      const visibility = ['Team', 'Manager', 'Admin'].includes(String(body.visibility)) ? String(body.visibility) : 'Team'
      const noteType = ['General', 'Work Update', 'Issue', 'Instruction', 'Follow-up', 'Important'].includes(String(body.note_type)) ? String(body.note_type) : 'General'
      const attachment = safeText(body.attachment_url, 1000) || null
      await env.DB.prepare('INSERT INTO taskms_task_notes (id, task_id, author_id, body, visibility, note_type, attachment_url, is_pinned, created_at) VALUES (?,?,?,?,?,?,?,0,?)')
        .bind(crypto.randomUUID(), t.id, myId, content, visibility, noteType, attachment, ts).run()
      await addTimeline(env, t.id, myId, 'Note Added', `${noteType} note added`, visibility)
      return json({ success: true })
    }
    case 'edit_task_note': {
      const t = await task()
      const noteId = String(body.note_id || '')
      const content = safeText(body.body, 4000)
      const note = await env.DB.prepare('SELECT * FROM taskms_task_notes WHERE id=? AND task_id=?').bind(noteId, t.id).first<Record<string, unknown>>()
      if (!note) throw new Error('Note not found')
      if (note.author_id !== myId && profile.role !== 'admin') throw new Error('Only note author or Admin can edit')
      await env.DB.prepare('UPDATE taskms_task_notes SET body=?, edited_at=? WHERE id=?').bind(content, ts, noteId).run()
      await env.DB.prepare('INSERT INTO taskms_task_note_edits (id, note_id, editor_id, old_body, new_body, created_at) VALUES (?,?,?,?,?,?)')
        .bind(crypto.randomUUID(), noteId, myId, String(note.body), content, ts).run()
      return json({ success: true })
    }
    case 'pin_task_note': {
      await taskManager()
      await env.DB.prepare('UPDATE taskms_task_notes SET is_pinned=? WHERE id=?').bind(body.is_pinned ? 1 : 0, String(body.note_id || '')).run()
      return json({ success: true })
    }
    case 'add_followup': {
      const t = await task()
      await env.DB.prepare('INSERT INTO taskms_task_followups (id, task_id, created_by, followup_at, method, remarks, outcome, created_at) VALUES (?,?,?,?,?,?,?,?)')
        .bind(crypto.randomUUID(), t.id, myId, String(body.followup_at), safeText(body.method, 35) || 'Call', safeText(body.remarks, 1500), safeText(body.outcome, 500) || null, ts).run()
      await addTimeline(env, t.id, myId, 'Follow-up Added', `Follow-up scheduled: ${String(body.followup_at)}`)
      return json({ success: true })
    }
    case 'complete_followup': {
      const id = String(body.followup_id || '')
      const f = await env.DB.prepare('SELECT id, task_id FROM taskms_task_followups WHERE id=?').bind(id).first<{ id: string; task_id: string }>()
      if (!f) throw new Error('Follow-up not found')
      await requireTaskAccess(env, profile, f.task_id, true)
      await env.DB.prepare('UPDATE taskms_task_followups SET completed_at=?, outcome=? WHERE id=?').bind(ts, safeText(body.outcome, 500) || 'Completed', id).run()
      return json({ success: true })
    }
    case 'add_checklist': {
      const t = await task()
      const label = safeText(body.label, 400)
      if (label.length < 2) throw new Error('Checklist item required')
      const id = crypto.randomUUID()
      await env.DB.prepare('INSERT INTO taskms_task_checklist (id, task_id, label, is_done, created_by, created_at) VALUES (?,?,?,0,?,?)')
        .bind(id, t.id, label, myId, ts).run()
      return json({ id })
    }
    case 'toggle_checklist': {
      const t = await task()
      const done = Boolean(body.is_done)
      await env.DB.prepare('UPDATE taskms_task_checklist SET is_done=?, done_by=?, done_at=? WHERE id=? AND task_id=?')
        .bind(done ? 1 : 0, done ? myId : null, done ? ts : null, String(body.item_id || ''), t.id).run()
      return json({ success: true })
    }
    case 'add_evidence': {
      const t = await task()
      const label = safeText(body.label, 180)
      const url = safeText(body.url, 2000)
      if (!label || !url) throw new Error('Evidence requires label and link')
      const id = crypto.randomUUID()
      await env.DB.prepare('INSERT INTO taskms_task_evidence (id, task_id, label, url, kind, created_by, created_at) VALUES (?,?,?,?,?,?,?)')
        .bind(id, t.id, label, url, url.startsWith('/api/files/') ? 'File' : 'Link', myId, ts).run()
      await addTimeline(env, t.id, myId, 'Evidence Added', label)
      return json({ id })
    }
    case 'create_notice': {
      adminOnly()
      const unitId = await mustUnit(body.unit_id)
      const id = crypto.randomUUID()
      await env.DB.prepare(
        'INSERT INTO taskms_notices (id, unit_id, title, message, priority, target_type, target_user_id, target_department_id, target_manager_id, start_date, end_date, is_active, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,1,?,?)'
      ).bind(id, unitId, safeText(body.title, 180), safeText(body.message, 4000), body.priority || 'Normal', body.target_type || 'all', body.target_user_id || null, body.target_department_id || null, body.target_manager_id || null, body.start_date || null, body.end_date || null, myId, ts).run()
      return json({ id })
    }
    case 'toggle_notice': {
      const n = await env.DB.prepare('SELECT unit_id FROM taskms_notices WHERE id=?').bind(String(body.notice_id || '')).first<{ unit_id: string }>()
      if (!n) throw new Error('Notice not found')
      await canManage(n.unit_id)
      await env.DB.prepare('UPDATE taskms_notices SET is_active=? WHERE id=?').bind(body.is_active ? 1 : 0, String(body.notice_id)).run()
      return json({ success: true })
    }
    case 'read_notice': {
      await env.DB.prepare('INSERT OR IGNORE INTO taskms_notice_reads (notice_id, user_id, read_at) VALUES (?,?,?)').bind(String(body.notice_id || ''), myId, ts).run()
      return json({ success: true })
    }
    case 'create_project': {
      const unitId = await mustUnit(body.unit_id)
      await canManage(unitId)
      const name = safeText(body.name, 180)
      if (name.length < 3) throw new Error('Project name too short')
      const id = crypto.randomUUID()
      const project_no = await nextCode(env, 'project_no', 'PRJ')
      await env.DB.prepare("INSERT INTO taskms_projects (id, unit_id, project_no, name, description, status, manager_id, created_at, updated_at) VALUES (?,?,?,?,?,'Active',?,?,?)")
        .bind(id, unitId, project_no, name, safeText(body.description, 1500) || null, body.manager_id || myId, ts, ts).run()
      return json({ project: { id, project_no, name } })
    }
    case 'create_milestone': {
      const p = await env.DB.prepare('SELECT id, unit_id FROM taskms_projects WHERE id=?').bind(String(body.project_id || '')).first<{ id: string; unit_id: string }>()
      if (!p) throw new Error('Project not found')
      await canManage(p.unit_id)
      const id = crypto.randomUUID()
      await env.DB.prepare('INSERT INTO taskms_project_milestones (id, project_id, title, due_date, is_done, created_at) VALUES (?,?,?,?,0,?)')
        .bind(id, p.id, safeText(body.title, 180), body.due_date || null, ts).run()
      return json({ id })
    }
    case 'complete_milestone': {
      await env.DB.prepare('UPDATE taskms_project_milestones SET is_done=? WHERE id=?').bind(body.is_done ? 1 : 0, String(body.milestone_id || '')).run()
      return json({ success: true })
    }
    case 'create_department': {
      const unitId = await mustUnit(body.unit_id)
      await canManage(unitId)
      const id = crypto.randomUUID()
      const name = safeText(body.name, 100)
      await env.DB.prepare('INSERT INTO taskms_departments (id, unit_id, name, created_at) VALUES (?,?,?,?)').bind(id, unitId, name, ts).run()
      return json({ department: { id, name } })
    }
    case 'create_unit': {
      adminOnly()
      const id = crypto.randomUUID()
      const name = safeText(body.name, 160)
      const code = safeText(body.code, 40).toUpperCase().replace(/[^A-Z0-9_]/g, '_')
      const color = /^#[a-f0-9]{6}$/i.test(String(body.color)) ? String(body.color) : '#2463eb'
      await env.DB.prepare("INSERT INTO taskms_business_units (id, code, name, description, color, status, created_at, updated_at) VALUES (?,?,?,?,?,'Active',?,?)")
        .bind(id, code, name, safeText(body.description, 1000) || null, color, ts, ts).run()
      await env.DB.prepare("INSERT OR IGNORE INTO taskms_working_calendars (unit_id, weekly_off) VALUES (?, '[6]')").bind(id).run()
      return json({ unit: { id, name, code } })
    }
    case 'update_unit': {
      adminOnly()
      const unitId = String(body.unit_id || '')
      const sets: string[] = []
      const params: unknown[] = []
      for (const k of ['name', 'description', 'status', 'color']) {
        if (Object.hasOwn(body, k)) { sets.push(`${k}=?`); params.push(body[k]) }
      }
      if (sets.length) {
        sets.push('updated_at=?')
        params.push(ts, unitId)
        await env.DB.prepare(`UPDATE taskms_business_units SET ${sets.join(', ')} WHERE id=?`).bind(...params).run()
      }
      return json({ success: true })
    }
    case 'set_unit_member': {
      adminOnly()
      const unitId = await mustUnit(body.unit_id)
      const uid = String(body.user_id || '')
      const role = String(body.role || 'staff')
      const status = body.status === 'Inactive' ? 'Inactive' : 'Active'
      await env.DB.prepare(
        `INSERT INTO taskms_unit_memberships (id, unit_id, user_id, role, status, created_at) VALUES (?,?,?,?,?,?)
         ON CONFLICT(unit_id, user_id) DO UPDATE SET role=excluded.role, status=excluded.status`
      ).bind(crypto.randomUUID(), unitId, uid, role, status, ts).run()
      return json({ success: true })
    }
    case 'create_recurring_rule': {
      const unitId = await mustUnit(body.unit_id)
      await canManage(unitId)
      const id = crypto.randomUUID()
      await env.DB.prepare(
        'INSERT INTO taskms_recurring_rules (id, unit_id, title, description, priority, assignee_id, frequency, next_run, holiday_behavior, active, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?,1,?,?)'
      ).bind(id, unitId, safeText(body.title, 180), safeText(body.description, 3000), body.priority || 'Normal', String(body.assignee_id), String(body.frequency), String(body.next_run), String(body.holiday_behavior || 'Next Working Day'), myId, ts).run()
      return json({ id })
    }
    case 'toggle_recurring_rule': {
      await env.DB.prepare('UPDATE taskms_recurring_rules SET active=? WHERE id=?').bind(body.active ? 1 : 0, String(body.rule_id || '')).run()
      return json({ success: true })
    }
    case 'run_recurring_rules': {
      adminOnly()
      const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Kathmandu' })
      const due = await env.DB.prepare('SELECT * FROM taskms_recurring_rules WHERE active=1 AND next_run <= ?').bind(today).all<Record<string, unknown>>()
      let created = 0
      for (const r of due.results || []) {
        const already = await env.DB.prepare('SELECT 1 FROM taskms_recurring_runs WHERE rule_id=? AND run_date=?').bind(String(r.id), today).first()
        if (already) continue
        const taskId = crypto.randomUUID()
        const taskNo = await nextCode(env, 'task_no', 'TSK')
        await env.DB.prepare("INSERT INTO taskms_tasks (id, unit_id, task_no, title, description, priority, status, progress, start_date, due_date, created_by, supervisor_id, created_at, updated_at) VALUES (?,?,?,?,?,?,'Assigned',0,?,?,?,?,?,?)")
          .bind(taskId, String(r.unit_id), taskNo, String(r.title), String(r.description || ''), String(r.priority || 'Normal'), today, today, myId, myId, ts, ts).run()
        await env.DB.prepare('INSERT INTO taskms_task_assignees (id, task_id, user_id, assigned_by, progress, created_at) VALUES (?,?,?,?,0,?)')
          .bind(crypto.randomUUID(), taskId, String(r.assignee_id), myId, ts).run()
        await env.DB.prepare('INSERT INTO taskms_recurring_runs (rule_id, run_date, task_id, created_at) VALUES (?,?,?,?)').bind(String(r.id), today, taskId, ts).run()
        const d = new Date(`${String(r.next_run)}T12:00:00Z`)
        if (r.frequency === 'Daily') d.setUTCDate(d.getUTCDate() + 1)
        else if (r.frequency === 'Weekly') d.setUTCDate(d.getUTCDate() + 7)
        else d.setUTCMonth(d.getUTCMonth() + 1)
        await env.DB.prepare('UPDATE taskms_recurring_rules SET next_run=? WHERE id=?').bind(d.toISOString().slice(0, 10), String(r.id)).run()
        created++
      }
      return json({ created })
    }
    case 'set_work_calendar': {
      adminOnly()
      const unitId = await mustUnit(body.unit_id)
      const weekly = Array.isArray(body.weekly_off) ? body.weekly_off.map(Number) : [6]
      await env.DB.prepare(
        'INSERT INTO taskms_working_calendars (unit_id, weekly_off, updated_by, updated_at) VALUES (?,?,?,?) ON CONFLICT(unit_id) DO UPDATE SET weekly_off=excluded.weekly_off, updated_by=excluded.updated_by, updated_at=excluded.updated_at'
      ).bind(unitId, JSON.stringify(weekly), myId, ts).run()
      return json({ success: true })
    }
    case 'create_holiday': {
      adminOnly()
      const unitId = await mustUnit(body.unit_id)
      const id = crypto.randomUUID()
      await env.DB.prepare('INSERT INTO taskms_work_holidays (id, unit_id, title, start_date, end_date, notes, active, created_by, created_at) VALUES (?,?,?,?,?,?,1,?,?)')
        .bind(id, unitId, safeText(body.title, 180), String(body.start_date), String(body.end_date || body.start_date), safeText(body.notes, 1000) || null, myId, ts).run()
      return json({ holiday: { id } })
    }
    case 'set_holiday_active': {
      adminOnly()
      await env.DB.prepare('UPDATE taskms_work_holidays SET active=? WHERE id=?').bind(body.active === true ? 1 : 0, String(body.holiday_id)).run()
      return json({ success: true })
    }
    case 'authorize_holiday_work': {
      const t = await taskManager()
      await env.DB.prepare(
        'INSERT INTO taskms_holiday_work_authorizations (id, unit_id, task_id, user_id, work_date, reason, authorized_by, created_at) VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(task_id, user_id, work_date) DO UPDATE SET reason=excluded.reason'
      ).bind(crypto.randomUUID(), t.unit_id, t.id, String(body.user_id), String(body.work_date), safeText(body.reason, 1000), myId, ts).run()
      return json({ success: true })
    }
    case 'create_work_plan': {
      managerOnly()
      const unitId = await mustUnit(body.unit_id)
      const id = crypto.randomUUID()
      await env.DB.prepare("INSERT INTO taskms_work_plans (id, unit_id, title, description, period_type, period_start, period_end, status, created_by, created_at, updated_at) VALUES (?,?,?,?,?,?,?,'Draft',?,?,?)")
        .bind(id, unitId, safeText(body.title, 180), safeText(body.description, 1000) || null, String(body.period_type), String(body.period_start), String(body.period_end), myId, ts, ts).run()
      return json({ plan: { id } })
    }
    case 'set_work_plan_status': {
      await env.DB.prepare('UPDATE taskms_work_plans SET status=?, updated_at=? WHERE id=?').bind(String(body.status), ts, String(body.plan_id)).run()
      return json({ success: true })
    }
    case 'add_work_plan_item': {
      const id = crypto.randomUUID()
      await env.DB.prepare('INSERT INTO taskms_work_plan_items (id, plan_id, task_id, planned_date, planned_minutes, target_outcome, created_at) VALUES (?,?,?,?,?,?,?)')
        .bind(id, String(body.plan_id), String(body.task_id), String(body.planned_date), Number(body.planned_minutes || 0), safeText(body.target_outcome, 1000) || null, ts).run()
      return json({ item: { id } })
    }
    case 'carry_forward_plan_item': {
      const src = await env.DB.prepare('SELECT * FROM taskms_work_plan_items WHERE id=?').bind(String(body.item_id)).first<Record<string, unknown>>()
      if (!src) throw new Error('Plan item not found')
      const id = crypto.randomUUID()
      await env.DB.prepare('INSERT INTO taskms_work_plan_items (id, plan_id, task_id, planned_date, planned_minutes, target_outcome, carried_from_id, created_at) VALUES (?,?,?,?,?,?,?,?)')
        .bind(id, String(body.target_plan_id), String(src.task_id), String(body.planned_date), Number(src.planned_minutes || 0), src.target_outcome || null, String(src.id), ts).run()
      return json({ item: { id } })
    }
    case 'create_achievement': {
      adminOnly()
      const unitId = await mustUnit(body.unit_id)
      const id = crypto.randomUUID()
      const title = safeText(body.title, 220)
      await env.DB.prepare('INSERT INTO taskms_work_achievements (id, unit_id, title, description, achieved_at, project_id, task_id, evidence_url, created_by, request_id, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)')
        .bind(id, unitId, title, safeText(body.description, 5000), String(body.achieved_at || ts), body.project_id || null, body.task_id || null, safeText(body.evidence_url, 1000) || null, myId, String(body.request_id || crypto.randomUUID()), ts, ts).run()
      return json({ achievement: { id, title } })
    }
    case 'update_achievement': {
      adminOnly()
      const id = String(body.achievement_id || '')
      if (Object.hasOwn(body, 'archived')) {
        await env.DB.prepare('UPDATE taskms_work_achievements SET archived_at=?, updated_at=? WHERE id=?').bind(body.archived ? ts : null, ts, id).run()
      } else {
        await env.DB.prepare('UPDATE taskms_work_achievements SET title=?, description=?, updated_at=? WHERE id=?').bind(safeText(body.title, 220), safeText(body.description, 5000), ts, id).run()
      }
      return json({ success: true })
    }
    case 'mark_notification_read': {
      await env.DB.prepare('UPDATE taskms_notifications SET read_at=? WHERE id=? AND user_id=?').bind(ts, String(body.notification_id), myId).run()
      return json({ success: true })
    }
    default:
      return err(`Unknown action: ${action}`, 400)
  }
}

async function handleFiles(req: Request, env: Env, url: URL): Promise<Response> {
  if (url.pathname === '/api/files/upload' && req.method === 'POST') {
    await getActor(req, env)
    const form = await req.formData()
    const file = form.get('file')
    if (!(file instanceof File)) return err('File is required', 400)
    if (file.size > 10 * 1024 * 1024) return err('File exceeds 10MB limit', 413)
    const cleanName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80)
    const key = `taskms/${new Date().toISOString().slice(0, 10)}/${crypto.randomUUID()}-${cleanName}`
    await env.FILES.put(key, file.stream(), { httpMetadata: { contentType: file.type || 'application/octet-stream' } })
    return json({ key, url: `/api/files/${encodeURIComponent(key)}`, name: file.name, size: file.size })
  }
  if (req.method === 'GET' && url.pathname.startsWith('/api/files/')) {
    const key = decodeURIComponent(url.pathname.slice('/api/files/'.length))
    const obj = await env.FILES.get(key)
    if (!obj) return err('File not found', 404)
    const headers = new Headers(CORS)
    obj.writeHttpMetadata(headers)
    headers.set('etag', obj.httpEtag)
    return new Response(obj.body, { headers })
  }
  return err('Not found', 404)
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
    const url = new URL(req.url)
    try {
      if (url.pathname === '/api/health') return json({ ok: true, backend: 'cloudflare-d1-r2' })
      if (url.pathname.startsWith('/api/auth/')) return await handleAuth(req, env, url.pathname.slice('/api/auth/'.length))
      if (url.pathname === '/api/staff-auth') return await handleStaffAuth(req, env)
      if (url.pathname === '/api/query') return await handleQuery(req, env)
      if (url.pathname === '/api/task-api') return await handleTaskApi(req, env)
      if (url.pathname.startsWith('/api/files/')) return await handleFiles(req, env, url)
      return env.ASSETS.fetch(req)
    } catch (e) {
      const msg = (e as Error)?.message || 'Server error'
      console.error(JSON.stringify({ level: 'error', path: url.pathname, error: msg }))
      const status = /unauthorized|expired|revoked|invalid/i.test(msg) ? 401 : /admin|manager|permission|not permitted|not a member/i.test(msg) ? 403 : 400
      return err(msg, status)
    }
  },
} satisfies ExportedHandler<Env>
