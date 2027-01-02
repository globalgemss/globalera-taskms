// Global Era TaskMS — Hardened Cloudflare Worker API & Auth Backend (D1 + R2)
// Tables use isolated `taskms_*` prefix inside shared D1 (`tsm-demo-db`).

import { callGemini, getMonthlySmsUsage, normalizeNepalPhone, sendAakashSms } from './integrations'

export interface Env {
  DB: D1Database
  FILES: R2Bucket
  ASSETS: Fetcher
  JWT_SECRET?: string
  ACCESS_LINK_SECRET?: string
  TURNSTILE_SECRET_KEY?: string
  AAKASH_SMS_TOKEN?: string
  GEMINI_API_KEY?: string
  GEMINI_MODEL?: string
}

type Role = 'admin' | 'manager' | 'staff'
type Profile = {
  id: string
  org_id?: string
  is_super_admin?: number | boolean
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

const ALLOWED_ORIGINS = new Set([
  'https://globalera-taskms.globaleramultiservice.workers.dev',
  'http://localhost:5179',
  'http://127.0.0.1:5179',
  'http://localhost:8787',
])

const SESSION_COOKIE = 'taskms_session'
const SESSION_MAX_AGE = 60 * 60 * 24 * 7

const ALLOWED_UPLOAD_TYPES = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
  'text/plain',
  'text/csv',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'audio/webm',
  'audio/mp4',
  'audio/ogg',
  'audio/mpeg',
  'audio/wav',
])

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
  attendance: 'taskms_attendance',
  leave_requests: 'taskms_leave_requests',
  chat_messages: 'taskms_chat_messages',
}

const ALLOWED_BOOL_COLS = new Set(['is_active', 'is_done', 'is_pinned', 'active', 'is_super_admin', 'sms_enabled', 'sms_on_leave', 'sms_on_urgent_task', 'ai_enabled'])

function buildSecurityHeaders(req?: Request): Record<string, string> {
  const headers: Record<string, string> = {
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Headers': 'authorization,content-type',
    'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
    'Access-Control-Allow-Credentials': 'true',
  }
  const origin = req?.headers.get('Origin') || ''
  if (origin && ALLOWED_ORIGINS.has(origin)) {
    headers['Access-Control-Allow-Origin'] = origin
    headers['Vary'] = 'Origin'
  }
  return headers
}

function json(data: unknown, status = 200, req?: Request, extraHeaders?: Record<string, string>): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...buildSecurityHeaders(req), 'Content-Type': 'application/json', ...(extraHeaders || {}) },
  })
}
function err(message: string, status = 400, req?: Request): Response {
  return json({ error: message }, status, req)
}
function nowIso(): string {
  return new Date().toISOString()
}
function safeText(v: unknown, max = 500): string {
  return String(v ?? '').trim().slice(0, max)
}
function isSafeUrl(raw: string): boolean {
  if (!raw) return false
  if (raw.startsWith('/api/files/')) return true
  try {
    const u = new URL(raw)
    return u.protocol === 'https:'
  } catch {
    return false
  }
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
const uniqueIds = (arr: unknown[]): string[] => [...new Set(arr.map((v) => String(v || '')).filter(Boolean))]

function getClientIp(req: Request): string {
  return req.headers.get('CF-Connecting-IP') || req.headers.get('X-Forwarded-For')?.split(',')[0]?.trim() || 'unknown'
}
function parseCookies(req: Request): Record<string, string> {
  const raw = req.headers.get('Cookie') || ''
  const out: Record<string, string> = {}
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=')
    if (idx === -1) continue
    out[part.slice(0, idx).trim()] = decodeURIComponent(part.slice(idx + 1).trim())
  }
  return out
}
function buildSessionCookie(req: Request, token: string, maxAge = SESSION_MAX_AGE): string {
  const url = new URL(req.url)
  const isLocal = url.hostname === 'localhost' || url.hostname === '127.0.0.1'
  return `${SESSION_COOKIE}=${encodeURIComponent(token)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAge}${isLocal ? '' : '; Secure'}`
}
function checkOriginCsrf(req: Request): boolean {
  if (req.method === 'GET' || req.method === 'OPTIONS' || req.method === 'HEAD') return true
  const origin = req.headers.get('Origin')
  if (!origin) return true // non-browser CLI/curl or same-origin navigation without Origin
  const url = new URL(req.url)
  return origin === url.origin || ALLOWED_ORIGINS.has(origin)
}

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
  const exp = iat + SESSION_MAX_AGE
  const header = b64urlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }))
  const payload = b64urlEncode(JSON.stringify({ sub: userId, role, email, iat, exp }))
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(getJwtSecret(env)), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const sig = b64urlEncode(new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${header}.${payload}`))))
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
function sanitizeProfile(p: Profile & { app_pin_hash?: string | null; app_pin_salt?: string | null }): Record<string, unknown> {
  const { password_hash: _ph, password_salt: _ps, app_pin_hash: _ah, app_pin_salt: _as, ...rest } = p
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

// D1-backed Rate Limiting & Lockout helper
async function checkRateLimit(env: Env, key: string, maxAttempts: number, windowSeconds: number): Promise<boolean> {
  const nowSec = Math.floor(Date.now() / 1000)
  const row = await env.DB.prepare('SELECT failures, locked_until, window_start FROM taskms_auth_attempts WHERE key = ?')
    .bind(key).first<{ failures: number; locked_until: string | null; window_start: number }>()
  if (row?.locked_until && new Date(row.locked_until).getTime() > Date.now()) return false
  if (row && nowSec - row.window_start < windowSeconds && row.failures >= maxAttempts) return false
  return true
}
async function recordAttempt(env: Env, key: string, maxAttempts: number, windowSeconds: number, lockMinutes = 15): Promise<number> {
  const nowSec = Math.floor(Date.now() / 1000)
  const ts = nowIso()
  const row = await env.DB.prepare('SELECT failures, window_start FROM taskms_auth_attempts WHERE key = ?')
    .bind(key).first<{ failures: number; window_start: number }>()
  const resetWindow = !row || nowSec - row.window_start >= windowSeconds
  const failures = resetWindow ? 1 : row.failures + 1
  const windowStart = resetWindow ? nowSec : row.window_start
  const lockedUntil = failures >= maxAttempts ? new Date(Date.now() + lockMinutes * 60 * 1000).toISOString() : null
  await env.DB.prepare(
    `INSERT INTO taskms_auth_attempts (key, failures, locked_until, window_start, updated_at) VALUES (?,?,?,?,?)
     ON CONFLICT(key) DO UPDATE SET failures=excluded.failures, locked_until=excluded.locked_until, window_start=excluded.window_start, updated_at=excluded.updated_at`
  ).bind(key, failures, lockedUntil, windowStart, ts).run()
  return failures
}
async function clearAttempt(env: Env, key: string): Promise<void> {
  await env.DB.prepare('DELETE FROM taskms_auth_attempts WHERE key = ?').bind(key).run()
}

// Optional Cloudflare Turnstile verification (active when TURNSTILE_SECRET_KEY is configured)
async function verifyTurnstileIfConfigured(env: Env, req: Request, token?: string): Promise<boolean> {
  if (!env.TURNSTILE_SECRET_KEY) return true
  if (!token) return false
  const form = new FormData()
  form.append('secret', env.TURNSTILE_SECRET_KEY)
  form.append('response', token)
  form.append('remoteip', getClientIp(req))
  const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body: form })
  const data = (await res.json().catch(() => ({}))) as { success?: boolean }
  return data.success === true
}

async function getActor(req: Request, env: Env): Promise<{ profile: Profile; userId: string }> {
  const auth = req.headers.get('Authorization') || ''
  let token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : ''
  if (!token) {
    const cookies = parseCookies(req)
    token = cookies[SESSION_COOKIE] || ''
  }
  if (!token) throw new Error('Unauthorized')
  const claims = await verifyJwt(env, token)
  const row = await env.DB.prepare('SELECT * FROM taskms_profiles WHERE id = ?').bind(claims.sub).first<Profile>()
  if (!row || row.status !== 'Active') throw new Error('Account inactive or unauthorized')
  if (claims.iat <= Number(row.token_valid_after || 0)) throw new Error('Session revoked. Please sign in again')
  const orgId = row.org_id || 'org-global-era'
  if (!Number(row.is_super_admin)) {
    const org = await env.DB.prepare('SELECT status FROM taskms_organizations WHERE id=?').bind(orgId).first<{ status: string }>()
    if (org && org.status !== 'Active') throw new Error('Company workspace is suspended. Contact platform support.')
  }
  return { profile: { ...row, org_id: orgId }, userId: row.id }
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
async function ensurePersonalDriveFolder(env: Env, orgId: string, userId: string, fullName: string, userCode: string, ts: string): Promise<string> {
  let root = await env.DB.prepare(
    "SELECT id FROM taskms_drive_folders WHERE org_id=? AND parent_id IS NULL AND name='Staff Drive' LIMIT 1"
  ).bind(orgId).first<{ id: string }>()
  if (!root) {
    const rid = crypto.randomUUID()
    await env.DB.prepare(
      "INSERT INTO taskms_drive_folders (id, org_id, parent_id, name, color, visibility, is_starred, created_by, created_at, updated_at) VALUES (?,?,NULL,'Staff Drive','#0284c7','team_view',0,?,?,?)"
    ).bind(rid, orgId, userId, ts, ts).run()
    root = { id: rid }
  }
  let personal = await env.DB.prepare(
    "SELECT id FROM taskms_drive_folders WHERE org_id=? AND parent_id=? AND visibility='personal' AND created_by=? LIMIT 1"
  ).bind(orgId, root.id, userId).first<{ id: string }>()
  if (!personal) {
    const pid = crypto.randomUUID()
    const folderName = `${fullName}${userCode ? ` · ${userCode}` : ''}`.slice(0, 100)
    await env.DB.prepare(
      "INSERT INTO taskms_drive_folders (id, org_id, parent_id, name, color, visibility, is_starred, created_by, created_at, updated_at) VALUES (?,?,?,?,'#059669','personal',0,?,?,?)"
    ).bind(pid, orgId, root.id, folderName, userId, ts, ts).run()
    personal = { id: pid }
  }
  return personal.id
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
  const unique = uniqueIds(userIds)
  if (!unique.length) return
  const ts = nowIso()
  await env.DB.batch(
    unique.map((uid) =>
      env.DB.prepare('INSERT INTO taskms_notifications (id, user_id, title, body, kind, task_id, created_at) VALUES (?,?,?,?,?,?,?)')
        .bind(crypto.randomUUID(), uid, title, body, 'task', taskId || null, ts)
    )
  )
}

async function getMemberRole(env: Env, userId: string, unitId: string): Promise<string | null> {
  const m = await env.DB.prepare(
    "SELECT role FROM taskms_unit_memberships WHERE unit_id = ? AND user_id = ? AND status = 'Active'"
  ).bind(unitId, userId).first<{ role: string }>()
  return m?.role ?? null
}
async function getAccessibleUnitIds(env: Env, profile: Profile): Promise<string[] | null> {
  if (profile.role === 'admin') return null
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
    const body = (await req.json()) as { email?: string; password?: string; turnstile_token?: string }
    const email = safeText(body.email, 254).toLowerCase()
    const password = String(body.password || '')
    if (!email || !password) return err('Email and password are required', 400, req)
    if (!(await verifyTurnstileIfConfigured(env, req, body.turnstile_token))) {
      return err('Bot verification failed. Please refresh and try again.', 403, req)
    }
    const ipKey = `login_ip:${getClientIp(req)}`
    const emailKey = `login_email:${email}`
    if (!(await checkRateLimit(env, ipKey, 15, 900)) || !(await checkRateLimit(env, emailKey, 5, 900))) {
      return err('Too many login attempts. Please try again after 15 minutes.', 429, req)
    }
    const user = await env.DB.prepare('SELECT * FROM taskms_profiles WHERE lower(email) = ?').bind(email).first<Profile>()
    if (!user || !user.password_hash || !user.password_salt) {
      await recordAttempt(env, ipKey, 15, 900)
      await recordAttempt(env, emailKey, 5, 900)
      return err('Invalid login credentials', 401, req)
    }
    if (user.status !== 'Active') return err('Account is inactive', 403, req)
    const computed = await pbkdf2Hash(password, user.password_salt)
    if (!timingSafeEq(computed, user.password_hash)) {
      await recordAttempt(env, ipKey, 15, 900)
      const count = await recordAttempt(env, emailKey, 5, 900)
      return err(count >= 5 ? 'Too many failed attempts. Account locked for 15 minutes.' : 'Invalid login credentials', count >= 5 ? 429 : 401, req)
    }
    await Promise.all([clearAttempt(env, emailKey), clearAttempt(env, ipKey)])
    const { token, expires_at } = await signJwt(env, user.id, user.role, user.email)
    const clean = sanitizeProfile(user)
    return json(
      { session: { access_token: token, token_type: 'bearer', expires_at, user: { id: user.id, email: user.email, role: user.role } }, profile: clean },
      200,
      req,
      { 'Set-Cookie': buildSessionCookie(req, token) },
    )
  }
  if (sub === 'me' && req.method === 'GET') {
    const { profile } = await getActor(req, env)
    const orgId = profile.org_id || 'org-global-era'
    const [dept, org] = await Promise.all([
      profile.department_id
        ? env.DB.prepare('SELECT name FROM taskms_departments WHERE id = ?').bind(profile.department_id).first<{ name: string }>()
        : Promise.resolve(null),
      env.DB.prepare('SELECT id, code, name, logo_url, plan, status, max_users, max_workspaces, max_projects, max_storage_mb, max_file_size_mb, sms_monthly_limit, ai_monthly_limit, max_biometric_devices, max_office_locations, sms_enabled, sms_on_leave, sms_on_urgent_task, ai_enabled, features_json, duty_start_time, duty_end_time, weekly_off_days, expires_at FROM taskms_organizations WHERE id=?')
        .bind(orgId).first<Record<string, unknown>>(),
    ])
    const normOrg = org ? normalizeRow(org) : null
    if (normOrg) {
      let parsedFeatures: Record<string, boolean> = {}
      try { parsedFeatures = JSON.parse(String(org?.features_json || '{}')) as Record<string, boolean> } catch { parsedFeatures = {} }
      ;(normOrg as Record<string, unknown>).features = parsedFeatures
    }
    return json({
      user: { id: profile.id, email: profile.email, role: profile.role },
      profile: {
        ...sanitizeProfile(profile),
        is_super_admin: Number(profile.is_super_admin) === 1,
        departments: dept || null,
        organization: normOrg,
      },
    }, 200, req)
  }
  if (sub === 'logout' && req.method === 'POST') {
    return json({ success: true }, 200, req, { 'Set-Cookie': buildSessionCookie(req, '', 0) })
  }
  if (sub === 'change-password' && req.method === 'POST') {
    const { profile } = await getActor(req, env)
    const body = (await req.json()) as { current_password?: string; new_password?: string }
    const current = String(body.current_password || '')
    const next = String(body.new_password || '')
    if (next.length < 10) return err('New password must be at least 10 characters', 400, req)
    if (profile.password_hash && profile.password_salt) {
      const check = await pbkdf2Hash(current, profile.password_salt)
      if (!timingSafeEq(check, profile.password_hash)) return err('Current password is incorrect', 401, req)
    }
    const salt = randHex(18)
    const hash = await pbkdf2Hash(next, salt)
    const cutoff = Math.floor(Date.now() / 1000) - 1
    await env.DB.prepare('UPDATE taskms_profiles SET password_hash=?, password_salt=?, token_valid_after=?, updated_at=? WHERE id=?')
      .bind(hash, salt, cutoff, nowIso(), profile.id).run()
    const { token, expires_at } = await signJwt(env, profile.id, profile.role, profile.email)
    return json(
      { success: true, session: { access_token: token, token_type: 'bearer', expires_at, user: { id: profile.id, email: profile.email, role: profile.role } } },
      200,
      req,
      { 'Set-Cookie': buildSessionCookie(req, token) },
    )
  }
  return err('Not found', 404, req)
}

async function handleStaffAuth(req: Request, env: Env): Promise<Response> {
  if (req.method !== 'POST') return err('Method not allowed', 405, req)
  const body = (await req.json()) as { action?: string; token?: string; pin?: string; turnstile_token?: string }
  const action = String(body.action || '')
  const token = String(body.token || '')
  if (!/^[a-f0-9]{64}$/.test(token)) return err('Invalid access link', 401, req)
  const tokenHash = await sha256(token)
  const link = await env.DB.prepare('SELECT * FROM taskms_user_access_links WHERE token_hash = ? AND is_active = 1')
    .bind(tokenHash).first<Record<string, unknown>>()
  if (!link) return err('Invalid or revoked access link', 401, req)
  const user = await env.DB.prepare('SELECT * FROM taskms_profiles WHERE id = ?').bind(String(link.user_id)).first<Profile>()
  if (!user || user.status !== 'Active' || user.role !== 'staff') return err('User account unavailable', 403, req)
  if (action === 'identify') {
    return json({ user: { full_name: user.full_name, user_code: user.user_code, designation: user.designation } }, 200, req)
  }
  if (action !== 'login') return err('Unsupported login action', 400, req)
  if (!(await verifyTurnstileIfConfigured(env, req, body.turnstile_token))) {
    return err('Bot verification failed. Please refresh and try again.', 403, req)
  }
  if (link.locked_until && new Date(String(link.locked_until)).getTime() > Date.now()) {
    return err('Too many attempts. Try again after 15 minutes.', 429, req)
  }
  if (!isPin(body.pin)) return err('Enter a valid 4-digit PIN', 400, req)
  const supplied = await pbkdf2Hash(body.pin, String(link.pin_salt))
  if (!timingSafeEq(supplied, String(link.pin_hash))) {
    const failures = Number(link.failures || 0) + 1
    const lockUntil = failures >= 5 ? new Date(Date.now() + 15 * 60 * 1000).toISOString() : null
    await env.DB.prepare('UPDATE taskms_user_access_links SET failures=?, locked_until=?, updated_at=? WHERE id=?')
      .bind(failures, lockUntil, nowIso(), String(link.id)).run()
    return err(failures >= 5 ? 'Too many attempts. Login locked for 15 minutes.' : 'Incorrect PIN', failures >= 5 ? 429 : 401, req)
  }
  await env.DB.prepare('UPDATE taskms_user_access_links SET failures=0, locked_until=NULL, last_used_at=?, updated_at=? WHERE id=?')
    .bind(nowIso(), nowIso(), String(link.id)).run()
  const { token: jwt, expires_at } = await signJwt(env, user.id, user.role, user.email)
  return json(
    { session: { access_token: jwt, token_type: 'bearer', expires_at, user: { id: user.id, email: user.email, role: user.role } }, profile: sanitizeProfile(user) },
    200,
    req,
    { 'Set-Cookie': buildSessionCookie(req, jwt) },
  )
}

// Scoped relation lookup helper (eliminates full-table hydration N+1 style overfetching)
async function selectByIds(env: Env, table: string, col: string, ids: string[], cols = '*'): Promise<Record<string, unknown>[]> {
  if (!ids.length) return []
  const chunks: string[][] = []
  for (let i = 0; i < ids.length; i += 80) chunks.push(ids.slice(i, i + 80))
  const out: Record<string, unknown>[] = []
  for (const ch of chunks) {
    const marks = ch.map(() => '?').join(',')
    const res = await env.DB.prepare(`SELECT ${cols} FROM ${table} WHERE ${col} IN (${marks})`).bind(...ch).all<Record<string, unknown>>()
    out.push(...(res.results || []))
  }
  return out
}

async function handleQuery(req: Request, env: Env): Promise<Response> {
  if (req.method !== 'POST') return err('Method not allowed', 405, req)
  const { profile } = await getActor(req, env)
  const body = (await req.json()) as {
    table: string
    select?: string
    filters?: Array<{ op: string; col: string; val?: unknown }>
    order?: Array<{ col: string; ascending?: boolean }>
    limit?: number
    offset?: number
    includeCount?: boolean
  }
  const dbTable = TABLE_MAP[body.table]
  if (!dbTable) return err(`Table not allowed: ${body.table}`, 403, req)
  if (body.table === 'audit_logs' && profile.role !== 'admin') return json({ data: [], total: 0 }, 200, req)

  const where: string[] = []
  const params: unknown[] = []
  const myOrgId = profile.org_id || 'org-global-era'
  const isSA = Number(profile.is_super_admin) === 1
  const unitIds = await getAccessibleUnitIds(env, profile)

  // Multi-tenant Organization boundary (always enforce caller's org_id)
  if (body.table === 'chat_messages') {
    where.push('(recipient_id IS NULL OR sender_id = ? OR recipient_id = ?)')
    params.push(profile.id, profile.id)
  }
  if (['business_units', 'tasks', 'projects', 'notices', 'departments', 'attendance', 'leave_requests', 'profiles', 'chat_messages'].includes(body.table)) {
    where.push('org_id = ?')
    params.push(myOrgId)
  } else if (['work_holidays', 'work_achievements', 'work_plans', 'working_calendars', 'recurring_rules', 'task_timers', 'task_elapsed_clocks', 'staff_break_intervals'].includes(body.table)) {
    // Enforce org boundary through unit ownership even for org-level admins
    where.push('unit_id IN (SELECT id FROM taskms_business_units WHERE org_id = ?)')
    params.push(myOrgId)
  }

  // Strict server-side Row Level / Unit Level Ownership scoping for ALL tables
  if (unitIds !== null) {
    const marks = unitIds.map(() => '?').join(',')
    const needUnits = () => {
      if (!unitIds.length) return false
      return true
    }
    if (body.table === 'notifications') {
      where.push('user_id = ?')
      params.push(profile.id)
    } else if (body.table === 'notice_reads') {
      where.push('user_id = ?')
      params.push(profile.id)
    } else if (body.table === 'user_timeline') {
      where.push("user_id = ? AND visibility = 'User'")
      params.push(profile.id)
    } else if (body.table === 'business_units') {
      if (!needUnits()) return json({ data: [], total: 0 }, 200, req)
      where.push(`id IN (${marks})`)
      params.push(...unitIds)
    } else if (
      ['tasks', 'projects', 'notices', 'departments', 'recurring_rules', 'task_timers', 'work_plans', 'work_holidays', 'working_calendars', 'task_elapsed_clocks', 'staff_break_intervals', 'work_achievements', 'attendance', 'leave_requests', 'chat_messages'].includes(body.table)
    ) {
      if (!needUnits()) return json({ data: [], total: 0 }, 200, req)
      where.push(`unit_id IN (${marks})`)
      params.push(...unitIds)
      if ((body.table === 'attendance' || body.table === 'leave_requests') && profile.role === 'staff') {
        where.push('user_id = ?')
        params.push(profile.id)
      }
    } else if (body.table === 'unit_memberships') {
      if (!needUnits()) return json({ data: [], total: 0 }, 200, req)
      where.push(`unit_id IN (${marks})`)
      params.push(...unitIds)
    } else if (body.table === 'profiles') {
      if (!needUnits()) {
        where.push('id = ?')
        params.push(profile.id)
      } else {
        where.push(`(id = ? OR id IN (SELECT user_id FROM taskms_unit_memberships WHERE unit_id IN (${marks}) AND status = 'Active'))`)
        params.push(profile.id, ...unitIds)
      }
    } else if (body.table === 'project_milestones') {
      if (!needUnits()) return json({ data: [], total: 0 }, 200, req)
      where.push(`project_id IN (SELECT id FROM taskms_projects WHERE unit_id IN (${marks}))`)
      params.push(...unitIds)
    } else if (body.table === 'work_plan_items') {
      if (!needUnits()) return json({ data: [], total: 0 }, 200, req)
      where.push(`plan_id IN (SELECT id FROM taskms_work_plans WHERE unit_id IN (${marks}))`)
      params.push(...unitIds)
    } else if (
      ['task_notes', 'task_timeline', 'task_checklist', 'task_evidence', 'task_reviews', 'task_assignees', 'task_timer_events', 'task_time_reviews', 'task_followups'].includes(body.table)
    ) {
      if (!needUnits()) return json({ data: [], total: 0 }, 200, req)
      where.push(`task_id IN (SELECT id FROM taskms_tasks WHERE unit_id IN (${marks}))`)
      params.push(...unitIds)
      if (body.table === 'task_notes' && profile.role === 'staff') {
        where.push("visibility = 'Team'")
      } else if (body.table === 'task_notes' && profile.role === 'manager') {
        where.push("visibility != 'Admin'")
      }
    } else if (body.table === 'task_note_edits') {
      if (!needUnits()) return json({ data: [], total: 0 }, 200, req)
      const visFilter = profile.role === 'staff' ? "AND visibility = 'Team'" : profile.role === 'manager' ? "AND visibility != 'Admin'" : ''
      where.push(`note_id IN (SELECT id FROM taskms_task_notes WHERE task_id IN (SELECT id FROM taskms_tasks WHERE unit_id IN (${marks})) ${visFilter})`)
      params.push(...unitIds)
    }
  } else if (body.table === 'notifications') {
    where.push('user_id = ?')
    params.push(profile.id)
  }

  for (const f of body.filters || []) {
    if (!f.col || f.col.includes('.')) continue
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
      if (!f.val.length) return json({ data: [], total: 0 }, 200, req)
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

  const whereSql = where.length ? ` WHERE ${where.join(' AND ')}` : ''
  const orderSql = (body.order || [])
    .filter((o) => isValidIdent(o.col))
    .map((o) => `${o.col} ${o.ascending === false ? 'DESC' : 'ASC'}`)
    .join(', ')
  const lim = Math.min(Math.max(Number(body.limit) || 500, 1), 1000)
  const off = Math.max(Math.trunc(Number(body.offset) || 0), 0)

  const sql = `SELECT * FROM ${dbTable}${whereSql}${orderSql ? ` ORDER BY ${orderSql}` : ''} LIMIT ${lim} OFFSET ${off}`
  const res = await env.DB.prepare(sql).bind(...params).all<Record<string, unknown>>()
  let rows = (res.results || []).map(normalizeRow)

  let total: number | undefined
  if (body.includeCount) {
    const cnt = await env.DB.prepare(`SELECT COUNT(*) as c FROM ${dbTable}${whereSql}`).bind(...params).first<{ c: number }>()
    total = cnt?.c ?? rows.length
  }

  // Scoped ID-based relation hydration (NO full-table scans!)
  const sel = body.select || '*'
  if (body.table === 'profiles' && rows.length) {
    const deptIds = uniqueIds(rows.map((r) => r.department_id))
    const userIds = uniqueIds(rows.map((r) => r.id))
    const [depts, members] = await Promise.all([
      sel.includes('departments') ? selectByIds(env, 'taskms_departments', 'id', deptIds, 'id, name') : Promise.resolve([]),
      sel.includes('unit_memberships') ? selectByIds(env, 'taskms_unit_memberships', 'user_id', userIds, 'unit_id, user_id, role, status') : Promise.resolve([]),
    ])
    const deptMap = new Map(depts.map((d) => [String(d.id), { name: d.name }]))
    const memMap = new Map<string, Record<string, unknown>[]>()
    for (const m of members) {
      const uid = String(m.user_id)
      if (!memMap.has(uid)) memMap.set(uid, [])
      memMap.get(uid)!.push(m)
    }
    rows = rows.map((r) => ({
      ...r,
      ...(sel.includes('departments') ? { departments: r.department_id ? deptMap.get(String(r.department_id)) || null : null } : {}),
      ...(sel.includes('unit_memberships') ? { unit_memberships: memMap.get(String(r.id)) || [] } : {}),
    }))
    const mFilters = (body.filters || []).filter((f) => f.col.startsWith('unit_memberships.'))
    if (mFilters.length) {
      rows = rows.filter((r) => {
        const ms = (r.unit_memberships as Record<string, unknown>[]) || []
        return ms.some((m) => mFilters.every((mf) => m[mf.col.split('.')[1]] === mf.val))
      })
    }
  } else if (body.table === 'tasks' && rows.length) {
    const projIds = uniqueIds(rows.map((r) => r.project_id))
    const taskIds = uniqueIds(rows.map((r) => r.id))
    const [projs, assn] = await Promise.all([
      sel.includes('projects') ? selectByIds(env, 'taskms_projects', 'id', projIds, 'id, name') : Promise.resolve([]),
      sel.includes('task_assignees') ? selectByIds(env, 'taskms_task_assignees', 'task_id', taskIds, 'task_id, user_id, progress') : Promise.resolve([]),
    ])
    const assigneeIds = sel.includes('profiles') ? uniqueIds(assn.map((a) => a.user_id)) : []
    const profs = assigneeIds.length ? await selectByIds(env, 'taskms_profiles', 'id', assigneeIds, 'id, full_name') : []
    const projMap = new Map(projs.map((p) => [String(p.id), { name: p.name }]))
    const profMap = new Map(profs.map((p) => [String(p.id), { full_name: p.full_name }]))
    const assnMap = new Map<string, Record<string, unknown>[]>()
    for (const a of assn) {
      const tid = String(a.task_id)
      if (!assnMap.has(tid)) assnMap.set(tid, [])
      assnMap.get(tid)!.push({ user_id: a.user_id, progress: a.progress, profiles: profMap.get(String(a.user_id)) || null })
    }
    rows = rows.map((r) => ({
      ...r,
      ...(sel.includes('projects') ? { projects: r.project_id ? projMap.get(String(r.project_id)) || null : null } : {}),
      ...(sel.includes('task_assignees') ? { task_assignees: assnMap.get(String(r.id)) || [] } : {}),
    }))
  } else if (body.table === 'notices' && rows.length && sel.includes('notice_reads')) {
    const noticeIds = uniqueIds(rows.map((r) => r.id))
    const reads = await selectByIds(env, 'taskms_notice_reads', 'notice_id', noticeIds, 'notice_id, user_id')
    const rMap = new Map<string, { user_id: unknown }[]>()
    for (const nr of reads) {
      const nid = String(nr.notice_id)
      if (!rMap.has(nid)) rMap.set(nid, [])
      rMap.get(nid)!.push({ user_id: nr.user_id })
    }
    rows = rows.map((r) => ({ ...r, notice_reads: rMap.get(String(r.id)) || [] }))
  } else if (body.table === 'task_followups' && rows.length && sel.includes('tasks')) {
    const taskIds = uniqueIds(rows.map((r) => r.task_id))
    const tasks = await selectByIds(env, 'taskms_tasks', 'id', taskIds, 'id, task_no, title, unit_id')
    const tMap = new Map(tasks.map((t) => [String(t.id), t]))
    rows = rows
      .map((r) => ({ ...r, tasks: tMap.get(String(r.task_id)) || null }))
      .filter((r) => unitIds === null || (r.tasks && unitIds.includes(String((r.tasks as Record<string, unknown>).unit_id))))
  } else if (body.table === 'task_timers' && rows.length) {
    const userIds = uniqueIds(rows.map((r) => r.user_id))
    const taskIds = uniqueIds(rows.map((r) => r.task_id))
    const [profs, tasks] = await Promise.all([
      selectByIds(env, 'taskms_profiles', 'id', userIds, 'id, full_name'),
      selectByIds(env, 'taskms_tasks', 'id', taskIds, 'id, title, task_no, status, priority, due_date, estimated_minutes'),
    ])
    const pMap = new Map(profs.map((p) => [String(p.id), { full_name: p.full_name }]))
    const tMap = new Map(tasks.map((t) => [String(t.id), t]))
    rows = rows.map((r) => ({
      ...r,
      profiles: pMap.get(String(r.user_id)) || null,
      tasks: tMap.get(String(r.task_id)) || null,
    }))
  } else if (body.table === 'work_plan_items' && rows.length) {
    const planIds = uniqueIds(rows.map((r) => r.plan_id))
    const taskIds = uniqueIds(rows.map((r) => r.task_id))
    const [plans, tasks, assn] = await Promise.all([
      selectByIds(env, 'taskms_work_plans', 'id', planIds, 'id, unit_id'),
      selectByIds(env, 'taskms_tasks', 'id', taskIds, 'id, title, task_no, status, completed_at, due_date, progress'),
      selectByIds(env, 'taskms_task_assignees', 'task_id', taskIds, 'task_id, user_id'),
    ])
    const plMap = new Map(plans.map((p) => [String(p.id), { unit_id: p.unit_id }]))
    const tMap = new Map(tasks.map((t) => [String(t.id), t]))
    const aMap = new Map<string, { user_id: unknown }[]>()
    for (const a of assn) {
      const tid = String(a.task_id)
      if (!aMap.has(tid)) aMap.set(tid, [])
      aMap.get(tid)!.push({ user_id: a.user_id })
    }
    rows = rows.map((r) => {
      const t = tMap.get(String(r.task_id))
      return {
        ...r,
        work_plans: plMap.get(String(r.plan_id)) || null,
        tasks: t ? { ...t, task_assignees: aMap.get(String(r.task_id)) || [] } : null,
      }
    }).filter((r) => unitIds === null || (r.work_plans && unitIds.includes(String((r.work_plans as { unit_id: string }).unit_id))))
  } else if ((body.table === 'attendance' || body.table === 'leave_requests') && rows.length && sel.includes('profiles')) {
    const userIds = uniqueIds(rows.map((r) => r.user_id))
    const profs = await selectByIds(env, 'taskms_profiles', 'id', userIds, 'id, full_name, user_code')
    const pMap = new Map(profs.map((p) => [String(p.id), { full_name: p.full_name, user_code: p.user_code }]))
    rows = rows.map((r) => ({ ...r, profiles: pMap.get(String(r.user_id)) || null }))
  } else if (body.table === 'chat_messages' && rows.length && sel.includes('profiles')) {
    const senderIds = uniqueIds(rows.map((r) => r.sender_id))
    const profs = await selectByIds(env, 'taskms_profiles', 'id', senderIds, 'id, full_name, user_code, role')
    const pMap = new Map(profs.map((p) => [String(p.id), { full_name: p.full_name, user_code: p.user_code, role: p.role }]))
    rows = rows.map((r) => ({ ...r, profiles: pMap.get(String(r.sender_id)) || null }))
  }

  return json({ data: rows, ...(total !== undefined ? { total } : {}) }, 200, req)
}

async function handleTaskApi(req: Request, env: Env): Promise<Response> {
  if (req.method !== 'POST') return err('Method not allowed', 405, req)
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
    const ids = Array.isArray(raw) ? uniqueIds(raw) : []
    if (!ids.length) throw new Error('Select at least one assignee')
    const marks = ids.map(() => '?').join(',')
    const profs = await env.DB.prepare(`SELECT id, status FROM taskms_profiles WHERE id IN (${marks})`).bind(...ids).all<{ id: string; status: string }>()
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
      const primaryUnitId = await mustUnit(body.unit_id)
      const requestedUnitIds = Array.isArray(body.unit_ids) ? uniqueIds(body.unit_ids) : []
      const targetUnitIds = uniqueIds([primaryUnitId, ...requestedUnitIds])
      const validUnits = await selectByIds(env, 'taskms_business_units', 'id', targetUnitIds, 'id, org_id, status')
      const allowedUnitIds = validUnits
        .filter((u) => u.status === 'Active' && String(u.org_id || 'org-global-era') === (profile.org_id || 'org-global-era'))
        .map((u) => String(u.id))
      const finalUnitIds = allowedUnitIds.length ? allowedUnitIds : [primaryUnitId]
      const newId = crypto.randomUUID()
      const userCode = await nextCode(env, 'user_code', 'EMP')
      const tempPassword = randHex(8) + 'A!'
      const salt = randHex(18)
      const hash = await pbkdf2Hash(tempPassword, salt)
      const orgId = profile.org_id || 'org-global-era'
      const org = await env.DB.prepare('SELECT max_users FROM taskms_organizations WHERE id=?').bind(orgId).first<{ max_users: number }>()
      const curCount = await env.DB.prepare('SELECT COUNT(*) as c FROM taskms_profiles WHERE org_id=?').bind(orgId).first<{ c: number }>()
      if (org && Number(profile.is_super_admin) !== 1 && (curCount?.c ?? 0) >= org.max_users) throw new Error(`User limit reached (${curCount?.c ?? 0}/${org.max_users}). Contact Super Admin to upgrade.`)
      const dutyStart = /^\d{2}:\d{2}$/.test(String(body.duty_start_time || '')) ? String(body.duty_start_time) : null
      const dutyEnd = /^\d{2}:\d{2}$/.test(String(body.duty_end_time || '')) ? String(body.duty_end_time) : null
      const weeklyOff = Object.hasOwn(body, 'weekly_off_days') ? safeText(body.weekly_off_days, 20).replace(/[^0-6,]/g, '') : null
      await env.DB.batch([
        env.DB.prepare(
          `INSERT INTO taskms_profiles (id, org_id, user_code, full_name, email, password_hash, password_salt, phone, alternate_phone, address, joining_date, designation, department_id, manager_id, role, status, duty_start_time, duty_end_time, weekly_off_days, created_at, updated_at)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'Active',?,?,?,?,?)`
        ).bind(
          newId, orgId, userCode, full_name, email, hash, salt,
          safeText(body.phone, 30) || null, safeText(body.alternate_phone, 30) || null,
          safeText(body.address, 500) || null, body.joining_date || null,
          safeText(body.designation, 80) || null, body.department_id || null,
          body.manager_id || null, role, dutyStart, dutyEnd, weeklyOff, ts, ts,
        ),
        ...finalUnitIds.map((uid) =>
          env.DB.prepare(
            "INSERT OR IGNORE INTO taskms_unit_memberships (id, unit_id, user_id, role, status, created_at) VALUES (?,?,?,?,'Active',?)"
          ).bind(crypto.randomUUID(), uid, newId, role === 'admin' ? 'unit_admin' : role === 'manager' ? 'manager' : 'staff', ts)
        ),
      ])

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
      return json({ user: { id: newId, user_code: userCode, full_name, email, role }, ...access }, 200, req)
    }
    case 'update_user': {
      adminOnly()
      const id = String(body.user_id || '')
      const allowed = ['full_name', 'phone', 'alternate_phone', 'address', 'joining_date', 'designation', 'department_id', 'manager_id', 'status', 'role', 'duty_start_time', 'duty_end_time', 'weekly_off_days']
      const sets: string[] = []
      const params: unknown[] = []
      for (const k of allowed) {
        if (Object.hasOwn(body, k)) {
          if (id === myId && k === 'status' && body[k] !== 'Active') throw new Error('Cannot deactivate yourself')
          if (id === myId && k === 'role' && body[k] !== 'admin') throw new Error('Cannot demote yourself')
          if (k === 'status' && !['Active', 'Inactive', 'Suspended'].includes(String(body[k]))) throw new Error('Invalid status')
          if (k === 'role' && !['admin', 'manager', 'staff'].includes(String(body[k]))) throw new Error('Invalid role')
          if ((k === 'duty_start_time' || k === 'duty_end_time') && body[k] && !/^\d{2}:\d{2}$/.test(String(body[k]))) throw new Error('Duty time must be HH:MM')
          if (k === 'weekly_off_days') {
            sets.push(`${k} = ?`)
            params.push(body[k] === null || body[k] === undefined ? null : safeText(body[k], 20).replace(/[^0-6,]/g, ''))
            continue
          }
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
      return json({ user }, 200, req)
    }
    case 'add_user_note': {
      const id = String(body.user_id || '')
      const note = safeText(body.note, 2500)
      if (!note) throw new Error('Note is required')
      if (profile.role !== 'admin' && id !== myId) throw new Error('Cannot add notes to this profile')
      const visibility = body.visibility === 'Admin' && profile.role === 'admin' ? 'Admin' : 'User'
      await addUserTimeline(env, id, myId, 'Note', note, visibility)
      return json({ success: true }, 200, req)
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
        return json({ link_token: token, temporary_pin: pin, restored: true }, 200, req)
      }
      const token = await hmacHex(getLinkSecret(env), `${uid}:${String(link.nonce)}`)
      return json({ link_token: token }, 200, req)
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
      return json({ link_token: token }, 200, req)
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
      return json({ temporary_pin: pin }, 200, req)
    }
    case 'change_pin': {
      if (profile.role !== 'staff') throw new Error('PIN change is for QR staff users')
      if (!isPin(body.current_pin) || !isPin(body.new_pin) || body.current_pin === body.new_pin) throw new Error('Supply current and different new 4-digit PINs')
      const l = await env.DB.prepare('SELECT pin_hash, pin_salt FROM taskms_user_access_links WHERE user_id=?').bind(myId).first<{ pin_hash: string; pin_salt: string }>()
      if (!l || !timingSafeEq(await pbkdf2Hash(body.current_pin, l.pin_salt), l.pin_hash)) throw new Error('Current PIN incorrect')
      const salt = randHex(18)
      await env.DB.prepare('UPDATE taskms_user_access_links SET pin_hash=?, pin_salt=?, updated_at=? WHERE user_id=?').bind(await pbkdf2Hash(body.new_pin, salt), salt, ts, myId).run()
      return json({ success: true }, 200, req)
    }
    case 'create_task': {
      const isSelfCreate = profile.role === 'staff'
      const unitId = await mustUnit(body.unit_id)
      if (isSelfCreate) {
        await canView(unitId)
      } else {
        managerOnly()
        await canManage(unitId)
      }
      const title = safeText(body.title, 220)
      if (title.length < 3) throw new Error('Task title must be at least 3 characters')
      const assignees = isSelfCreate ? [myId] : await checkAssignees(body.assignees, unitId)
      const reqId = String(body.client_request_id || crypto.randomUUID())
      const dup = await env.DB.prepare('SELECT id, task_no, title FROM taskms_tasks WHERE client_request_id=?').bind(reqId).first()
      if (dup) return json({ task: dup, duplicate: true }, 200, req)
      const taskId = crypto.randomUUID()
      const taskNo = await nextCode(env, 'task_no', 'TSK')
      const priority = ['Low', 'Normal', 'High', 'Urgent'].includes(String(body.priority)) ? String(body.priority) : 'Normal'
      const orgId = profile.org_id || 'org-global-era'
      const batch: D1PreparedStatement[] = [
        env.DB.prepare(
          `INSERT INTO taskms_tasks (id, org_id, unit_id, task_no, title, description, project_id, priority, status, progress, start_date, due_date, due_time, estimated_minutes, created_by, supervisor_id, client_request_id, created_at, updated_at)
           VALUES (?,?,?,?,?,?,?,?,'Assigned',0,?,?,?,?,?,?,?,?,?)`
        ).bind(
          taskId, orgId, unitId, taskNo, title, safeText(body.description, 8000) || null, body.project_id || null, priority,
          body.start_date || null, body.due_date || null, body.due_time || null,
          Math.max(0, Math.min(100000, Math.trunc(Number(body.estimated_minutes) || 0))),
          myId, body.supervisor_id || myId, reqId, ts, ts,
        ),
        ...assignees.map((uid) =>
          env.DB.prepare('INSERT INTO taskms_task_assignees (id, task_id, user_id, assigned_by, progress, created_at) VALUES (?,?,?,?,0,?)')
            .bind(crypto.randomUUID(), taskId, uid, myId, ts)
        ),
        ...assignees.map((uid) =>
          env.DB.prepare('INSERT INTO taskms_user_timeline (id, user_id, actor_id, entry_type, description, visibility, created_at) VALUES (?,?,?,?,?,?,?)')
            .bind(crypto.randomUUID(), uid, myId, 'Task Assigned', `Assigned ${taskNo}: ${title}`, 'User', ts)
        ),
        env.DB.prepare('INSERT INTO taskms_task_timeline (id, task_id, actor_id, entry_type, description, visibility, created_at) VALUES (?,?,?,?,?,?,?)')
          .bind(crypto.randomUUID(), taskId, myId, 'Task Created', 'Task created and assigned', 'Team', ts),
      ]
      await env.DB.batch(batch)
      await notifyUsers(env, assignees, 'New Task Assigned', `${taskNo} · ${title}`, taskId)
      if (priority === 'Urgent' && env.AAKASH_SMS_TOKEN) {
        const orgRow = await env.DB.prepare('SELECT sms_enabled, sms_on_urgent_task FROM taskms_organizations WHERE id=?').bind(orgId).first<{ sms_enabled: number; sms_on_urgent_task: number }>()
        if (orgRow?.sms_enabled && orgRow?.sms_on_urgent_task) {
          const phones = await selectByIds(env, 'taskms_profiles', 'id', assignees, 'phone')
          for (const p of phones) {
            if (p.phone) await sendAakashSms(env, orgId, String(p.phone), `Urgent Task (${taskNo}): ${title}`, 'urgent_task', myId)
          }
        }
      }
      await addAudit(env, myId, 'TASK_CREATED', 'task', taskId, { assignees })
      return json({ task: { id: taskId, task_no: taskNo, title } }, 200, req)
    }
    case 'update_task': {
      const t = await taskManager()
      if (['Completed', 'Cancelled'].includes(t.status)) throw new Error('Reopen task before editing')
      const allowed = ['title', 'description', 'priority', 'due_date', 'due_time', 'start_date', 'project_id', 'estimated_minutes']
      const sets: string[] = []
      const params: unknown[] = []
      for (const k of allowed) {
        if (Object.hasOwn(body, k)) {
          if (k === 'priority' && !['Low', 'Normal', 'High', 'Urgent'].includes(String(body[k]))) throw new Error('Invalid priority')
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
      return json({ success: true }, 200, req)
    }
    case 'assign_task': {
      const t = await taskManager()
      const ids = await checkAssignees(body.assignees, t.unit_id)
      const prev = await env.DB.prepare('SELECT user_id FROM taskms_task_assignees WHERE task_id=?').bind(t.id).all<{ user_id: string }>()
      const old = (prev.results || []).map((x) => x.user_id)
      const additions = ids.filter((id) => !old.includes(id))
      const removals = old.filter((id) => !ids.includes(id))
      const stmts: D1PreparedStatement[] = [
        ...additions.map((uid) =>
          env.DB.prepare('INSERT OR IGNORE INTO taskms_task_assignees (id, task_id, user_id, assigned_by, progress, created_at) VALUES (?,?,?,?,0,?)')
            .bind(crypto.randomUUID(), t.id, uid, myId, ts)
        ),
        ...removals.map((uid) =>
          env.DB.prepare('DELETE FROM taskms_task_assignees WHERE task_id=? AND user_id=?').bind(t.id, uid)
        ),
      ]
      if (stmts.length) await env.DB.batch(stmts)
      await addTimeline(env, t.id, myId, 'Reassigned', `Assignees updated (+${additions.length}, -${removals.length})`)
      await notifyUsers(env, additions, 'New Task Assigned', t.title, t.id)
      return json({ success: true }, 200, req)
    }
    case 'update_progress': {
      const t = await task()
      if (['Completed', 'Cancelled', 'Review'].includes(t.status)) throw new Error('Progress cannot change in current status')
      const value = Number(body.progress)
      if (!Number.isInteger(value) || value < 0 || value > 100) throw new Error('Progress must be 0–100')
      const assignee = String(body.assignee_id || myId)
      if (profile.role === 'staff' && assignee !== myId) throw new Error('You cannot update another user progress')
      await env.DB.prepare('UPDATE taskms_task_assignees SET progress=? WHERE task_id=? AND user_id=?').bind(value, t.id, assignee).run()
      const all = await env.DB.prepare('SELECT progress FROM taskms_task_assignees WHERE task_id=?').bind(t.id).all<{ progress: number }>()
      const list = all.results || []
      const mean = Math.round(list.reduce((a, b) => a + Number(b.progress || 0), 0) / Math.max(list.length, 1))
      await env.DB.prepare("UPDATE taskms_tasks SET progress=?, status=CASE WHEN status='Assigned' THEN 'In Progress' ELSE status END, updated_at=? WHERE id=?")
        .bind(mean, ts, t.id).run()
      await addTimeline(env, t.id, myId, 'Progress Updated', `Progress updated to ${value}% (overall ${mean}%)`)
      return json({ progress: mean }, 200, req)
    }
    case 'timer_transition': {
      const t = await task()
      const act = String(body.timer_action || '')
      if (!['start', 'pause', 'resume', 'stop'].includes(act)) throw new Error('Invalid timer control')
      const target = String(body.user_id || myId)
      const mRole = await getMemberRole(env, myId, t.unit_id)
      const canControl = profile.role === 'admin' || (mRole && ['manager', 'unit_admin'].includes(mRole))
      if (!canControl && target !== myId) throw new Error('Staff can only control their own timer')
      if (act === 'stop' && !canControl) throw new Error('Only Admin/Manager can stop a work timer')
      const reason = safeText(body.reason, 500) || null
      if (act === 'pause' && !reason) throw new Error('Pause reason required')
      const reqId = String(body.request_id || crypto.randomUUID())
      const timer = await runTimerTransition(env, t.id, target, myId, act, reason, reqId)
      await addAudit(env, myId, `TIMER_${act.toUpperCase()}`, 'task', t.id, { staff_id: target, reason })
      return json({ timer, success: true }, 200, req)
    }
    case 'verify_task_time': {
      const t = await taskManager()
      const staff = String(body.user_id || '')
      const timer = await env.DB.prepare('SELECT elapsed_seconds, state FROM taskms_task_timers WHERE task_id=? AND user_id=?').bind(t.id, staff).first<{ elapsed_seconds: number; state: string }>()
      if (!timer || timer.state !== 'stopped') throw new Error('Stopped staff timer not found')
      const seconds = Number(body.verified_seconds)
      if (!Number.isInteger(seconds) || seconds < 0 || seconds > 315360000) throw new Error('Invalid verified time')
      const remarks = safeText(body.remarks, 1000)
      await env.DB.prepare('INSERT INTO taskms_task_time_reviews (id, task_id, user_id, reviewer_id, logged_seconds, verified_seconds, remarks, created_at) VALUES (?,?,?,?,?,?,?,?)')
        .bind(crypto.randomUUID(), t.id, staff, myId, timer.elapsed_seconds, seconds, remarks, ts).run()
      await addTimeline(env, t.id, myId, 'Time Verified', `Staff time verified: ${seconds}s. ${remarks}`)
      return json({ success: true }, 200, req)
    }
    case 'change_status': {
      const t = await task()
      const next = String(body.status || '')
      const assnCheck =
        profile.role === 'staff' && t.created_by === myId
          ? await env.DB.prepare('SELECT COUNT(*) AS n, MIN(user_id) AS uid FROM taskms_task_assignees WHERE task_id=?')
              .bind(t.id)
              .first<{ n: number; uid: string | null }>()
          : null
      const isOwnSelfTask = Boolean(assnCheck && assnCheck.n === 1 && assnCheck.uid === myId)
      const isDirectSelfComplete = isOwnSelfTask && next === 'Completed' && ['Assigned', 'In Progress', 'Waiting', 'On Hold', 'Review'].includes(t.status)
      if (!isDirectSelfComplete && !TRANSITIONS[t.status]?.includes(next)) throw new Error(`Invalid transition ${t.status} → ${next}`)
      if (next === 'Completed' || t.status === 'Completed' || next === 'Cancelled') {
        if (!isDirectSelfComplete) await canManage(t.unit_id)
      }
      if (t.status === 'Review' && next === 'Completed' && !isDirectSelfComplete) throw new Error('Use Review Approve action')
      if (next === 'Review' || isDirectSelfComplete) {
        const stopReason = isDirectSelfComplete ? 'Completed (Self Task)' : 'Submitted for review'
        const active = await env.DB.prepare("SELECT user_id FROM taskms_task_timers WHERE task_id=? AND state IN ('running','paused')").bind(t.id).all<{ user_id: string }>()
        for (const r of active.results || []) {
          await runTimerTransition(env, t.id, r.user_id, myId, 'stop', stopReason, crypto.randomUUID())
        }
        await env.DB.prepare('UPDATE taskms_task_elapsed_clocks SET stopped_at=?, stop_reason=? WHERE task_id=? AND stopped_at IS NULL')
          .bind(ts, stopReason, t.id).run()
      }
      if (isDirectSelfComplete) {
        await env.DB.prepare('UPDATE taskms_tasks SET status=?, progress=100, completed_at=?, completed_by=?, updated_at=? WHERE id=?')
          .bind(next, ts, myId, ts, t.id).run()
        await env.DB.prepare('UPDATE taskms_task_assignees SET progress=100 WHERE task_id=? AND user_id=?')
          .bind(t.id, myId).run()
      } else {
        await env.DB.prepare('UPDATE taskms_tasks SET status=?, completed_at=?, completed_by=?, updated_at=? WHERE id=?')
          .bind(next, next === 'Completed' ? ts : null, next === 'Completed' ? myId : null, ts, t.id).run()
      }
      await addTimeline(env, t.id, myId, isDirectSelfComplete ? 'Self Task Completed' : 'Status Changed', `${t.status} → ${next}`)
      return json({ success: true }, 200, req)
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
      return json({ success: true }, 200, req)
    }
    case 'add_note': {
      const t = await task()
      const content = safeText(body.body, 4000)
      if (!content) throw new Error('Note required')
      const visibility = ['Team', 'Manager', 'Admin'].includes(String(body.visibility)) ? String(body.visibility) : 'Team'
      if (visibility === 'Admin' && profile.role !== 'admin') throw new Error('Admin-only notes require Admin access')
      if (visibility === 'Manager' && !['admin', 'manager'].includes(profile.role)) throw new Error('Manager notes require manager access')
      const noteType = ['General', 'Work Update', 'Issue', 'Instruction', 'Follow-up', 'Important'].includes(String(body.note_type)) ? String(body.note_type) : 'General'
      const attachment = safeText(body.attachment_url, 1000) || null
      if (attachment && !isSafeUrl(attachment)) throw new Error('Use a valid HTTPS or uploaded file link')
      await env.DB.prepare('INSERT INTO taskms_task_notes (id, task_id, author_id, body, visibility, note_type, attachment_url, is_pinned, created_at) VALUES (?,?,?,?,?,?,?,0,?)')
        .bind(crypto.randomUUID(), t.id, myId, content, visibility, noteType, attachment, ts).run()
      await addTimeline(env, t.id, myId, 'Note Added', `${noteType} note added`, visibility)
      // Notify any watchers (excluding the author)
      if (visibility === 'Team') {
        const wRes = await env.DB.prepare('SELECT user_id FROM taskms_task_watchers WHERE task_id=? AND user_id!=?').bind(t.id, myId).all<{ user_id: string }>()
        const wIds = (wRes.results || []).map((w) => w.user_id)
        if (wIds.length) await notifyUsers(env, wIds, `Comment on ${t.task_no || 'Task'}`, `${profile.full_name}: ${content.slice(0, 120)}`, t.id)
      }
      return json({ success: true }, 200, req)
    }
    case 'edit_task_note': {
      const t = await task()
      const noteId = String(body.note_id || '')
      const content = safeText(body.body, 4000)
      if (!content) throw new Error('Note cannot be empty')
      const note = await env.DB.prepare('SELECT * FROM taskms_task_notes WHERE id=? AND task_id=?').bind(noteId, t.id).first<Record<string, unknown>>()
      if (!note) throw new Error('Note not found')
      if (note.author_id !== myId && profile.role !== 'admin') throw new Error('Only note author or Admin can edit')
      await env.DB.batch([
        env.DB.prepare('UPDATE taskms_task_notes SET body=?, edited_at=? WHERE id=?').bind(content, ts, noteId),
        env.DB.prepare('INSERT INTO taskms_task_note_edits (id, note_id, editor_id, old_body, new_body, created_at) VALUES (?,?,?,?,?,?)')
          .bind(crypto.randomUUID(), noteId, myId, String(note.body), content, ts),
      ])
      return json({ success: true }, 200, req)
    }
    case 'pin_task_note': {
      const t = await taskManager()
      await env.DB.prepare('UPDATE taskms_task_notes SET is_pinned=? WHERE id=? AND task_id=?').bind(body.is_pinned ? 1 : 0, String(body.note_id || ''), t.id).run()
      return json({ success: true }, 200, req)
    }
    case 'add_followup': {
      const t = await task()
      const when = String(body.followup_at || '')
      if (!when || Number.isNaN(Date.parse(when))) throw new Error('Valid follow-up date/time required')
      await env.DB.prepare('INSERT INTO taskms_task_followups (id, task_id, created_by, followup_at, method, remarks, outcome, created_at) VALUES (?,?,?,?,?,?,?,?)')
        .bind(crypto.randomUUID(), t.id, myId, when, safeText(body.method, 35) || 'Call', safeText(body.remarks, 1500), safeText(body.outcome, 500) || null, ts).run()
      await addTimeline(env, t.id, myId, 'Follow-up Added', `Follow-up scheduled: ${when}`)
      return json({ success: true }, 200, req)
    }
    case 'complete_followup': {
      const id = String(body.followup_id || '')
      const f = await env.DB.prepare('SELECT id, task_id, created_by FROM taskms_task_followups WHERE id=?').bind(id).first<{ id: string; task_id: string; created_by: string }>()
      if (!f) throw new Error('Follow-up not found')
      await requireTaskAccess(env, profile, f.task_id, true)
      if (profile.role === 'staff' && f.created_by !== myId) throw new Error('Only own follow-up can be completed')
      await env.DB.prepare('UPDATE taskms_task_followups SET completed_at=?, outcome=? WHERE id=?').bind(ts, safeText(body.outcome, 500) || 'Completed', id).run()
      return json({ success: true }, 200, req)
    }
    case 'add_checklist': {
      const t = await task()
      const label = safeText(body.label, 400)
      if (label.length < 2) throw new Error('Checklist item required')
      const id = crypto.randomUUID()
      await env.DB.prepare('INSERT INTO taskms_task_checklist (id, task_id, label, is_done, created_by, created_at) VALUES (?,?,?,0,?,?)')
        .bind(id, t.id, label, myId, ts).run()
      return json({ id }, 200, req)
    }
    case 'toggle_checklist': {
      const t = await task()
      const done = Boolean(body.is_done)
      await env.DB.prepare('UPDATE taskms_task_checklist SET is_done=?, done_by=?, done_at=? WHERE id=? AND task_id=?')
        .bind(done ? 1 : 0, done ? myId : null, done ? ts : null, String(body.item_id || ''), t.id).run()
      return json({ success: true }, 200, req)
    }
    case 'add_evidence': {
      const t = await task()
      const label = safeText(body.label, 180)
      const url = safeText(body.url, 2000)
      if (!label || !isSafeUrl(url)) throw new Error('Evidence requires label and valid HTTPS or uploaded file link')
      const id = crypto.randomUUID()
      const r2Key = url.startsWith('/api/files/') ? decodeURIComponent(url.slice('/api/files/'.length)) : null
      await env.DB.prepare('INSERT INTO taskms_task_evidence (id, task_id, label, url, kind, r2_key, created_by, created_at) VALUES (?,?,?,?,?,?,?,?)')
        .bind(id, t.id, label, url, r2Key ? 'File' : 'Link', r2Key, myId, ts).run()
      await addTimeline(env, t.id, myId, 'Evidence Added', label)
      return json({ id }, 200, req)
    }
    case 'create_notice': {
      adminOnly()
      const unitId = await mustUnit(body.unit_id)
      const id = crypto.randomUUID()
      const orgId = profile.org_id || 'org-global-era'
      const hexOk = (v: unknown) => (typeof v === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(v.trim()) ? v.trim() : null)
      const allowedStyles = new Set(['fixed', 'scroll', 'card', 'hidden'])
      const displayStyle = allowedStyles.has(String(body.display_style || '')) ? String(body.display_style) : 'card'
      const isActive = displayStyle === 'hidden' ? 0 : 1
      await env.DB.prepare(
        'INSERT INTO taskms_notices (id, org_id, unit_id, title, message, priority, target_type, target_user_id, target_department_id, target_manager_id, start_date, end_date, is_active, created_by, created_at, bg_color, text_color, display_style, project_id, start_time, end_time) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)'
      ).bind(
        id, orgId, unitId,
        safeText(body.title, 180), safeText(body.message, 4000),
        body.priority || 'Normal', body.target_type || 'all',
        body.target_user_id || null, body.target_department_id || null, body.target_manager_id || null,
        body.start_date || null, body.end_date || null,
        isActive, myId, ts,
        hexOk(body.bg_color), hexOk(body.text_color), displayStyle,
        body.project_id ? String(body.project_id) : null,
        body.start_time ? String(body.start_time).slice(0, 5) : null,
        body.end_time ? String(body.end_time).slice(0, 5) : null,
      ).run()
      return json({ id }, 200, req)
    }
    case 'toggle_notice': {
      const n = await env.DB.prepare('SELECT unit_id FROM taskms_notices WHERE id=?').bind(String(body.notice_id || '')).first<{ unit_id: string }>()
      if (!n) throw new Error('Notice not found')
      await canManage(n.unit_id)
      await env.DB.prepare('UPDATE taskms_notices SET is_active=? WHERE id=?').bind(body.is_active ? 1 : 0, String(body.notice_id)).run()
      return json({ success: true }, 200, req)
    }
    case 'read_notice': {
      const id = String(body.notice_id || '')
      const n = await env.DB.prepare('SELECT * FROM taskms_notices WHERE id=?').bind(id).first<Record<string, unknown>>()
      if (!n || !n.is_active) throw new Error('Notice unavailable')
      await canView(String(n.unit_id))
      const allowed = profile.role === 'admin' || n.target_type === 'all' || (n.target_type === 'user' && n.target_user_id === myId) || (n.target_type === 'department' && n.target_department_id === profile.department_id) || (n.target_type === 'manager_team' && (n.target_manager_id === profile.manager_id || n.target_manager_id === myId))
      if (!allowed) throw new Error('Not authorized to read notice')
      await env.DB.prepare('INSERT OR IGNORE INTO taskms_notice_reads (notice_id, user_id, read_at) VALUES (?,?,?)').bind(id, myId, ts).run()
      return json({ success: true }, 200, req)
    }
    case 'create_project': {
      const unitId = await mustUnit(body.unit_id)
      await canManage(unitId)
      const name = safeText(body.name, 180)
      if (name.length < 3) throw new Error('Project name too short')
      const id = crypto.randomUUID()
      const project_no = await nextCode(env, 'project_no', 'PRJ')
      const orgId = profile.org_id || 'org-global-era'
      const orgPrj = await env.DB.prepare('SELECT max_projects FROM taskms_organizations WHERE id=?').bind(orgId).first<{ max_projects: number }>()
      const curPrj = await env.DB.prepare('SELECT COUNT(*) as c FROM taskms_projects WHERE org_id=?').bind(orgId).first<{ c: number }>()
      if (orgPrj && Number(profile.is_super_admin) !== 1 && (curPrj?.c ?? 0) >= (orgPrj.max_projects ?? 5)) {
        throw new Error(`Project limit reached (${curPrj?.c ?? 0}/${orgPrj.max_projects}). Contact Super Admin to upgrade.`)
      }
      await env.DB.prepare("INSERT INTO taskms_projects (id, org_id, unit_id, project_no, name, description, status, manager_id, created_at, updated_at) VALUES (?,?,?,?,?,?,'Active',?,?,?)")
        .bind(id, orgId, unitId, project_no, name, safeText(body.description, 1500) || null, body.manager_id || myId, ts, ts).run()
      return json({ project: { id, project_no, name } }, 200, req)
    }
    case 'create_milestone': {
      const p = await env.DB.prepare('SELECT id, unit_id FROM taskms_projects WHERE id=?').bind(String(body.project_id || '')).first<{ id: string; unit_id: string }>()
      if (!p) throw new Error('Project not found')
      await canManage(p.unit_id)
      const id = crypto.randomUUID()
      await env.DB.prepare('INSERT INTO taskms_project_milestones (id, project_id, title, due_date, is_done, created_at) VALUES (?,?,?,?,0,?)')
        .bind(id, p.id, safeText(body.title, 180), body.due_date || null, ts).run()
      return json({ id }, 200, req)
    }
    case 'complete_milestone': {
      const m = await env.DB.prepare('SELECT m.id, p.unit_id FROM taskms_project_milestones m JOIN taskms_projects p ON p.id = m.project_id WHERE m.id=?')
        .bind(String(body.milestone_id || '')).first<{ id: string; unit_id: string }>()
      if (!m) throw new Error('Milestone not found')
      await canManage(m.unit_id)
      await env.DB.prepare('UPDATE taskms_project_milestones SET is_done=? WHERE id=?').bind(body.is_done ? 1 : 0, m.id).run()
      return json({ success: true }, 200, req)
    }
    case 'create_department': {
      const unitId = await mustUnit(body.unit_id)
      await canManage(unitId)
      const id = crypto.randomUUID()
      const name = safeText(body.name, 100)
      if (name.length < 2) throw new Error('Department name required')
      const orgId = profile.org_id || 'org-global-era'
      await env.DB.prepare('INSERT INTO taskms_departments (id, org_id, unit_id, name, created_at) VALUES (?,?,?,?,?)').bind(id, orgId, unitId, name, ts).run()
      return json({ department: { id, name } }, 200, req)
    }
    case 'create_unit': {
      adminOnly()
      const id = crypto.randomUUID()
      const name = safeText(body.name, 160)
      const code = safeText(body.code, 40).toUpperCase().replace(/[^A-Z0-9_]/g, '_')
      const color = /^#[a-f0-9]{6}$/i.test(String(body.color)) ? String(body.color) : '#2463eb'
      const orgId = profile.org_id || 'org-global-era'
      const orgWs = await env.DB.prepare('SELECT max_workspaces FROM taskms_organizations WHERE id=?').bind(orgId).first<{ max_workspaces: number }>()
      const curWs = await env.DB.prepare('SELECT COUNT(*) as c FROM taskms_business_units WHERE org_id=?').bind(orgId).first<{ c: number }>()
      if (orgWs && Number(profile.is_super_admin) !== 1 && (curWs?.c ?? 0) >= (orgWs.max_workspaces ?? 2)) {
        throw new Error(`Workspace limit reached (${curWs?.c ?? 0}/${orgWs.max_workspaces}). Contact Super Admin to upgrade.`)
      }
      await env.DB.batch([
        env.DB.prepare("INSERT INTO taskms_business_units (id, org_id, code, name, description, color, status, created_at, updated_at) VALUES (?,?,?,?,?,?,'Active',?,?)")
          .bind(id, orgId, code, name, safeText(body.description, 1000) || null, color, ts, ts),
        env.DB.prepare("INSERT OR IGNORE INTO taskms_working_calendars (unit_id, weekly_off) VALUES (?, '[6]')").bind(id),
      ])
      return json({ unit: { id, name, code } }, 200, req)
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
      return json({ success: true }, 200, req)
    }
    case 'set_unit_member': {
      adminOnly()
      const unitId = await mustUnit(body.unit_id)
      const uid = String(body.user_id || '')
      const role = String(body.role || 'staff')
      const status = body.status === 'Inactive' ? 'Inactive' : 'Active'
      if (!['unit_admin', 'manager', 'staff', 'viewer'].includes(role)) throw new Error('Invalid unit role')
      await env.DB.prepare(
        `INSERT INTO taskms_unit_memberships (id, unit_id, user_id, role, status, created_at) VALUES (?,?,?,?,?,?)
         ON CONFLICT(unit_id, user_id) DO UPDATE SET role=excluded.role, status=excluded.status`
      ).bind(crypto.randomUUID(), unitId, uid, role, status, ts).run()
      return json({ success: true }, 200, req)
    }
    case 'create_recurring_rule': {
      const unitId = await mustUnit(body.unit_id)
      await canManage(unitId)
      const id = crypto.randomUUID()
      await env.DB.prepare(
        'INSERT INTO taskms_recurring_rules (id, unit_id, title, description, priority, assignee_id, frequency, next_run, holiday_behavior, active, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?,1,?,?)'
      ).bind(id, unitId, safeText(body.title, 180), safeText(body.description, 3000), body.priority || 'Normal', String(body.assignee_id), String(body.frequency), String(body.next_run), String(body.holiday_behavior || 'Next Working Day'), myId, ts).run()
      return json({ id }, 200, req)
    }
    case 'toggle_recurring_rule': {
      const r = await env.DB.prepare('SELECT id, unit_id FROM taskms_recurring_rules WHERE id=?').bind(String(body.rule_id || '')).first<{ id: string; unit_id: string }>()
      if (!r) throw new Error('Recurring rule not found')
      await canManage(r.unit_id)
      await env.DB.prepare('UPDATE taskms_recurring_rules SET active=? WHERE id=?').bind(body.active ? 1 : 0, r.id).run()
      return json({ success: true }, 200, req)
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
        const d = new Date(`${String(r.next_run)}T12:00:00Z`)
        if (r.frequency === 'Daily') d.setUTCDate(d.getUTCDate() + 1)
        else if (r.frequency === 'Weekly') d.setUTCDate(d.getUTCDate() + 7)
        else d.setUTCMonth(d.getUTCMonth() + 1)
        await env.DB.batch([
          env.DB.prepare("INSERT INTO taskms_tasks (id, unit_id, task_no, title, description, priority, status, progress, start_date, due_date, created_by, supervisor_id, created_at, updated_at) VALUES (?,?,?,?,?,?,'Assigned',0,?,?,?,?,?,?)")
            .bind(taskId, String(r.unit_id), taskNo, String(r.title), String(r.description || ''), String(r.priority || 'Normal'), today, today, myId, myId, ts, ts),
          env.DB.prepare('INSERT INTO taskms_task_assignees (id, task_id, user_id, assigned_by, progress, created_at) VALUES (?,?,?,?,0,?)')
            .bind(crypto.randomUUID(), taskId, String(r.assignee_id), myId, ts),
          env.DB.prepare('INSERT INTO taskms_recurring_runs (rule_id, run_date, task_id, created_at) VALUES (?,?,?,?)').bind(String(r.id), today, taskId, ts),
          env.DB.prepare('UPDATE taskms_recurring_rules SET next_run=? WHERE id=?').bind(d.toISOString().slice(0, 10), String(r.id)),
        ])
        created++
      }
      return json({ created }, 200, req)
    }
    case 'set_work_calendar': {
      adminOnly()
      const unitId = await mustUnit(body.unit_id)
      const weekly = Array.isArray(body.weekly_off) ? body.weekly_off.map(Number) : [6]
      await env.DB.prepare(
        'INSERT INTO taskms_working_calendars (unit_id, weekly_off, updated_by, updated_at) VALUES (?,?,?,?) ON CONFLICT(unit_id) DO UPDATE SET weekly_off=excluded.weekly_off, updated_by=excluded.updated_by, updated_at=excluded.updated_at'
      ).bind(unitId, JSON.stringify(weekly), myId, ts).run()
      return json({ success: true }, 200, req)
    }
    case 'create_holiday': {
      adminOnly()
      const unitId = await mustUnit(body.unit_id)
      const id = crypto.randomUUID()
      await env.DB.prepare('INSERT INTO taskms_work_holidays (id, unit_id, title, start_date, end_date, notes, active, created_by, created_at) VALUES (?,?,?,?,?,?,1,?,?)')
        .bind(id, unitId, safeText(body.title, 180), String(body.start_date), String(body.end_date || body.start_date), safeText(body.notes, 1000) || null, myId, ts).run()
      return json({ holiday: { id } }, 200, req)
    }
    case 'set_holiday_active': {
      adminOnly()
      const hOrg = profile.org_id || 'org-global-era'
      await env.DB.prepare('UPDATE taskms_work_holidays SET active=? WHERE id=? AND unit_id IN (SELECT id FROM taskms_business_units WHERE org_id=?)')
        .bind(body.active === true ? 1 : 0, String(body.holiday_id), hOrg).run()
      return json({ success: true }, 200, req)
    }
    case 'authorize_holiday_work': {
      const t = await taskManager()
      await env.DB.prepare(
        'INSERT INTO taskms_holiday_work_authorizations (id, unit_id, task_id, user_id, work_date, reason, authorized_by, created_at) VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(task_id, user_id, work_date) DO UPDATE SET reason=excluded.reason'
      ).bind(crypto.randomUUID(), t.unit_id, t.id, String(body.user_id), String(body.work_date), safeText(body.reason, 1000), myId, ts).run()
      return json({ success: true }, 200, req)
    }
    case 'create_work_plan': {
      managerOnly()
      const unitId = await mustUnit(body.unit_id)
      await canManage(unitId)
      const id = crypto.randomUUID()
      await env.DB.prepare("INSERT INTO taskms_work_plans (id, unit_id, title, description, period_type, period_start, period_end, status, created_by, created_at, updated_at) VALUES (?,?,?,?,?,?,?,'Draft',?,?,?)")
        .bind(id, unitId, safeText(body.title, 180), safeText(body.description, 1000) || null, String(body.period_type), String(body.period_start), String(body.period_end), myId, ts, ts).run()
      return json({ plan: { id } }, 200, req)
    }
    case 'set_work_plan_status': {
      const plan = await env.DB.prepare('SELECT id, unit_id FROM taskms_work_plans WHERE id=?').bind(String(body.plan_id || '')).first<{ id: string; unit_id: string }>()
      if (!plan) throw new Error('Plan not found')
      await canManage(plan.unit_id)
      const status = String(body.status || '')
      if (!['Draft', 'Published', 'Archived'].includes(status)) throw new Error('Invalid plan status')
      await env.DB.prepare('UPDATE taskms_work_plans SET status=?, updated_at=? WHERE id=?').bind(status, ts, plan.id).run()
      return json({ success: true }, 200, req)
    }
    case 'add_work_plan_item': {
      const plan = await env.DB.prepare('SELECT id, unit_id, status FROM taskms_work_plans WHERE id=?').bind(String(body.plan_id || '')).first<{ id: string; unit_id: string; status: string }>()
      if (!plan) throw new Error('Plan not found')
      await canManage(plan.unit_id)
      if (plan.status === 'Archived') throw new Error('Cannot edit an archived plan')
      const id = crypto.randomUUID()
      await env.DB.prepare('INSERT INTO taskms_work_plan_items (id, plan_id, task_id, planned_date, planned_minutes, target_outcome, created_at) VALUES (?,?,?,?,?,?,?)')
        .bind(id, plan.id, String(body.task_id), String(body.planned_date), Number(body.planned_minutes || 0), safeText(body.target_outcome, 1000) || null, ts).run()
      return json({ item: { id } }, 200, req)
    }
    case 'carry_forward_plan_item': {
      const src = await env.DB.prepare('SELECT i.*, p.unit_id FROM taskms_work_plan_items i JOIN taskms_work_plans p ON p.id = i.plan_id WHERE i.id=?').bind(String(body.item_id || '')).first<Record<string, unknown>>()
      const target = await env.DB.prepare('SELECT id, unit_id, status FROM taskms_work_plans WHERE id=?').bind(String(body.target_plan_id || '')).first<{ id: string; unit_id: string; status: string }>()
      if (!src || !target) throw new Error('Plan item or target plan not found')
      await canManage(target.unit_id)
      if (String(src.unit_id) !== target.unit_id) throw new Error('Cannot carry forward across business units')
      if (target.status === 'Archived') throw new Error('Target plan is archived')
      const id = crypto.randomUUID()
      await env.DB.prepare('INSERT INTO taskms_work_plan_items (id, plan_id, task_id, planned_date, planned_minutes, target_outcome, carried_from_id, created_at) VALUES (?,?,?,?,?,?,?,?)')
        .bind(id, target.id, String(src.task_id), String(body.planned_date), Number(src.planned_minutes || 0), src.target_outcome || null, String(src.id), ts).run()
      return json({ item: { id } }, 200, req)
    }
    case 'create_achievement': {
      adminOnly()
      const unitId = await mustUnit(body.unit_id)
      const id = crypto.randomUUID()
      const title = safeText(body.title, 220)
      const evUrl = safeText(body.evidence_url, 1000) || null
      if (evUrl && !isSafeUrl(evUrl)) throw new Error('Invalid evidence URL')
      await env.DB.prepare('INSERT INTO taskms_work_achievements (id, unit_id, title, description, achieved_at, project_id, task_id, evidence_url, created_by, request_id, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)')
        .bind(id, unitId, title, safeText(body.description, 5000), String(body.achieved_at || ts), body.project_id || null, body.task_id || null, evUrl, myId, String(body.request_id || crypto.randomUUID()), ts, ts).run()
      return json({ achievement: { id, title } }, 200, req)
    }
    case 'update_achievement': {
      adminOnly()
      const aOrg = profile.org_id || 'org-global-era'
      const id = String(body.achievement_id || '')
      if (Object.hasOwn(body, 'archived')) {
        await env.DB.prepare('UPDATE taskms_work_achievements SET archived_at=?, updated_at=? WHERE id=? AND unit_id IN (SELECT id FROM taskms_business_units WHERE org_id=?)')
          .bind(body.archived ? ts : null, ts, id, aOrg).run()
      } else {
        await env.DB.prepare('UPDATE taskms_work_achievements SET title=?, description=?, updated_at=? WHERE id=? AND unit_id IN (SELECT id FROM taskms_business_units WHERE org_id=?)')
          .bind(safeText(body.title, 220), safeText(body.description, 5000), ts, id, aOrg).run()
      }
      return json({ success: true }, 200, req)
    }
    case 'admin_reset_password': {
      adminOnly()
      const uid = String(body.user_id || '')
      const target = await env.DB.prepare('SELECT id, role, email FROM taskms_profiles WHERE id=?').bind(uid).first<{ id: string; role: string; email: string }>()
      if (!target) throw new Error('User not found')
      if (target.role === 'staff') throw new Error('Use Reset PIN for staff QR accounts')
      const tempPassword = 'TaskMS#' + (1000 + (crypto.getRandomValues(new Uint32Array(1))[0] % 9000)) + '!' + randHex(2).toUpperCase()
      const salt = randHex(18)
      const hash = await pbkdf2Hash(tempPassword, salt)
      await env.DB.prepare('UPDATE taskms_profiles SET password_hash=?, password_salt=?, token_valid_after=?, updated_at=? WHERE id=?')
        .bind(hash, salt, Math.floor(Date.now() / 1000), ts, uid).run()
      await addUserTimeline(env, uid, myId, 'Password Reset', 'Temporary password issued by administrator')
      await addAudit(env, myId, 'PASSWORD_RESET', 'profile', uid)
      return json({ temporary_password: tempPassword }, 200, req)
    }
    case 'get_attendance_security': {
      const orgId = profile.org_id || 'org-global-era'
      const org = await env.DB.prepare(
        'SELECT office_lat, office_lng, office_radius_m, office_ip_allowlist, attendance_mode FROM taskms_organizations WHERE id=?'
      ).bind(orgId).first<{ office_lat: number | null; office_lng: number | null; office_radius_m: number | null; office_ip_allowlist: string | null; attendance_mode: string | null }>()
      const currentIp = req.headers.get('CF-Connecting-IP') || ''
      return json({
        security: {
          office_lat: org?.office_lat ?? null,
          office_lng: org?.office_lng ?? null,
          office_radius_m: org?.office_radius_m ?? 120,
          office_ip_allowlist: org?.office_ip_allowlist ?? '',
          attendance_mode: org?.attendance_mode || 'open',
        },
        current_ip: currentIp,
      }, 200, req)
    }
    case 'save_attendance_security': {
      adminOnly()
      const orgId = profile.org_id || 'org-global-era'
      const lat = body.office_lat === null || body.office_lat === '' || body.office_lat === undefined ? null : Number(body.office_lat)
      const lng = body.office_lng === null || body.office_lng === '' || body.office_lng === undefined ? null : Number(body.office_lng)
      if (lat !== null && (!Number.isFinite(lat) || lat < -90 || lat > 90)) throw new Error('Invalid office latitude')
      if (lng !== null && (!Number.isFinite(lng) || lng < -180 || lng > 180)) throw new Error('Invalid office longitude')
      const radius = Math.min(5000, Math.max(20, Number(body.office_radius_m) || 120))
      const ips = safeText(body.office_ip_allowlist, 500)
        .split(/[,\s]+/)
        .map((s) => s.trim())
        .filter((s) => /^[0-9a-fA-F.:]+$/.test(s))
        .join(', ')
      const allowedModes = new Set(['open', 'gps', 'ip', 'both', 'either'])
      const mode = allowedModes.has(String(body.attendance_mode || '')) ? String(body.attendance_mode) : 'open'
      await env.DB.prepare(
        'UPDATE taskms_organizations SET office_lat=?, office_lng=?, office_radius_m=?, office_ip_allowlist=?, attendance_mode=? WHERE id=?'
      ).bind(lat, lng, radius, ips || null, mode, orgId).run()
      return json({ success: true, attendance_mode: mode, office_radius_m: radius, office_ip_allowlist: ips }, 200, req)
    }
    case 'set_profile_avatar': {
      const targetId = String(body.user_id || myId)
      const orgId = profile.org_id || 'org-global-era'
      if (targetId !== myId) adminOnly()
      const target = await env.DB.prepare('SELECT id, org_id FROM taskms_profiles WHERE id=?').bind(targetId).first<{ id: string; org_id: string }>()
      if (!target || (target.org_id || 'org-global-era') !== orgId) throw new Error('User not found')
      const urlVal = body.avatar_url ? safeText(body.avatar_url, 1000) : null
      if (urlVal && !isSafeUrl(urlVal)) throw new Error('Invalid avatar URL')
      await env.DB.prepare('UPDATE taskms_profiles SET avatar_url=? WHERE id=?').bind(urlVal, targetId).run()
      return json({ success: true, avatar_url: urlVal }, 200, req)
    }
    case 'list_biometric_devices': {
      adminOnly()
      const orgId = profile.org_id || 'org-global-era'
      const res = await env.DB.prepare(
        'SELECT id, org_id, unit_id, name, serial_no, is_active, last_seen_at, last_punch_count, created_at FROM taskms_biometric_devices WHERE org_id=? ORDER BY created_at DESC'
      ).bind(orgId).all()
      return json({ devices: res.results || [] }, 200, req)
    }
    case 'create_biometric_device': {
      adminOnly()
      const orgId = profile.org_id || 'org-global-era'
      const orgBio = await env.DB.prepare('SELECT max_biometric_devices FROM taskms_organizations WHERE id=?').bind(orgId).first<{ max_biometric_devices: number }>()
      const curBio = await env.DB.prepare('SELECT COUNT(*) as c FROM taskms_biometric_devices WHERE org_id=?').bind(orgId).first<{ c: number }>()
      if (orgBio && Number(profile.is_super_admin) !== 1 && (curBio?.c ?? 0) >= (orgBio.max_biometric_devices ?? 1)) {
        throw new Error(`Biometric device limit reached (${curBio?.c ?? 0}/${orgBio.max_biometric_devices}). Contact Super Admin to upgrade.`)
      }
      const unitId = await mustUnit(body.unit_id)
      const name = safeText(body.name, 120)
      const serialNo = safeText(body.serial_no, 80).toUpperCase().replace(/[^A-Z0-9_-]/g, '')
      if (!name || name.length < 2) throw new Error('Device name is required')
      if (!serialNo || serialNo.length < 3) throw new Error('Valid device Serial Number (SN) is required')
      const rawToken = randomToken(24)
      const tokenHash = await sha256Hex(rawToken)
      const id = crypto.randomUUID()
      await env.DB.prepare(
        'INSERT INTO taskms_biometric_devices (id, org_id, unit_id, name, serial_no, api_token_hash, is_active, last_punch_count, created_at) VALUES (?,?,?,?,?,?,1,0,?)'
      ).bind(id, orgId, unitId, name, serialNo, tokenHash, ts).run()
      return json({ device: { id, name, serial_no: serialNo, unit_id: unitId, is_active: 1 }, api_token: rawToken }, 200, req)
    }
    case 'toggle_biometric_device': {
      adminOnly()
      const orgId = profile.org_id || 'org-global-era'
      const id = String(body.device_id || '')
      await env.DB.prepare('UPDATE taskms_biometric_devices SET is_active=? WHERE id=? AND org_id=?')
        .bind(body.is_active ? 1 : 0, id, orgId).run()
      return json({ success: true }, 200, req)
    }
    case 'clock_in': {
      const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Kathmandu' })
      const existing = await env.DB.prepare('SELECT id, check_in_at FROM taskms_attendance WHERE user_id=? AND work_date=?').bind(myId, today).first<{ id: string; check_in_at: string }>()
      if (existing) return json({ attendance: existing, already: true }, 200, req)
      const unitId = await mustUnit(body.unit_id)
      await canView(unitId)
      const orgId = profile.org_id || 'org-global-era'
      const clientIp = (req.headers.get('CF-Connecting-IP') || '').trim()
      const lat = body.lat === null || body.lat === undefined || body.lat === '' ? null : Number(body.lat)
      const lng = body.lng === null || body.lng === undefined || body.lng === '' ? null : Number(body.lng)

      const sec = await env.DB.prepare(
        'SELECT office_lat, office_lng, office_radius_m, office_ip_allowlist, attendance_mode FROM taskms_organizations WHERE id=?'
      ).bind(orgId).first<{ office_lat: number | null; office_lng: number | null; office_radius_m: number | null; office_ip_allowlist: string | null; attendance_mode: string | null }>()
      const mode = sec?.attendance_mode || 'open'
      const radiusM = Math.max(20, Number(sec?.office_radius_m) || 120)

      let distanceM: number | null = null
      let gpsOk = false
      if (sec?.office_lat != null && sec?.office_lng != null && lat !== null && lng !== null && Number.isFinite(lat) && Number.isFinite(lng)) {
        const R = 6371000
        const dLat = ((lat - sec.office_lat) * Math.PI) / 180
        const dLng = ((lng - sec.office_lng) * Math.PI) / 180
        const a = Math.sin(dLat / 2) ** 2 + Math.cos((sec.office_lat * Math.PI) / 180) * Math.cos((lat * Math.PI) / 180) * Math.sin(dLng / 2) ** 2
        distanceM = Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)))
        gpsOk = distanceM <= radiusM
      }
      const allowIps = (sec?.office_ip_allowlist || '').split(/[,\s]+/).map((s) => s.trim()).filter(Boolean)
      const ipOk = Boolean(clientIp && allowIps.includes(clientIp))

      if (mode === 'gps' && !gpsOk) {
        if (lat === null || lng === null) throw new Error('GPS location is required for Check-In. Please allow location access and try again.')
        throw new Error(`Check-In denied: you are ${distanceM ?? '?'}m away from office (allowed: ${radiusM}m).`)
      }
      if (mode === 'ip' && !ipOk) {
        throw new Error(`Check-In denied: connect to Office Wi-Fi to check in. (Your IP: ${clientIp || 'unknown'})`)
      }
      if (mode === 'both' && (!gpsOk || !ipOk)) {
        const why = [!gpsOk ? `GPS (${distanceM !== null ? `${distanceM}m > ${radiusM}m` : 'missing'})` : '', !ipOk ? `Wi-Fi IP (${clientIp || 'unknown'})` : ''].filter(Boolean).join(' & ')
        throw new Error(`Check-In denied: verify ${why}.`)
      }
      if (mode === 'either' && !gpsOk && !ipOk) {
        throw new Error(`Check-In denied: must be inside office GPS (${radiusM}m) OR on Office Wi-Fi.`)
      }

      const id = crypto.randomUUID()
      await env.DB.prepare("INSERT INTO taskms_attendance (id, org_id, unit_id, user_id, work_date, check_in_at, status, notes, created_at, check_in_lat, check_in_lng, check_in_ip, distance_m) VALUES (?,?,?,?,?,?,'Present',?,?,?,?,?,?)")
        .bind(id, orgId, unitId, myId, today, ts, safeText(body.notes, 300) || null, ts, Number.isFinite(lat as number) ? lat : null, Number.isFinite(lng as number) ? lng : null, clientIp || null, distanceM).run()
      return json({ attendance: { id, work_date: today, check_in_at: ts, distance_m: distanceM, check_in_ip: clientIp || null } }, 200, req)
    }
    case 'clock_out': {
      const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Kathmandu' })
      const existing = await env.DB.prepare('SELECT id, check_in_at, check_out_at FROM taskms_attendance WHERE user_id=? AND work_date=?').bind(myId, today).first<{ id: string; check_in_at: string; check_out_at: string | null }>()
      if (!existing) throw new Error('Please check in first')
      if (existing.check_out_at) return json({ attendance: existing, already: true }, 200, req)
      const mins = Math.max(0, Math.round((Date.now() - new Date(existing.check_in_at).getTime()) / 60000))
      await env.DB.prepare('UPDATE taskms_attendance SET check_out_at=?, worked_minutes=? WHERE id=?').bind(ts, mins, existing.id).run()
      // Auto-pause any running task timers when staff checks out
      const runningTimers = await env.DB.prepare("SELECT task_id FROM taskms_task_timers WHERE user_id=? AND state='running'").bind(myId).all<{ task_id: string }>()
      for (const rt of runningTimers.results || []) {
        await runTimerTransition(env, rt.task_id, myId, myId, 'pause', 'Checked out (Duty ended)', crypto.randomUUID())
      }
      return json({ attendance: { id: existing.id, check_out_at: ts, worked_minutes: mins }, paused_timers: runningTimers.results?.length || 0 }, 200, req)
    }
    case 'request_leave': {
      const unitId = await mustUnit(body.unit_id)
      await canView(unitId)
      const start = String(body.start_date || '')
      const end = String(body.end_date || start)
      const reason = safeText(body.reason, 1000)
      const leaveType = ['Casual', 'Sick', 'Annual', 'Unpaid', 'Other'].includes(String(body.leave_type)) ? String(body.leave_type) : 'Casual'
      if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || !/^\d{4}-\d{2}-\d{2}$/.test(end) || end < start) throw new Error('Valid leave date range required')
      if (reason.length < 3) throw new Error('Please provide a reason for leave')
      const id = crypto.randomUUID()
      const orgId = profile.org_id || 'org-global-era'
      await env.DB.prepare("INSERT INTO taskms_leave_requests (id, org_id, unit_id, user_id, leave_type, start_date, end_date, reason, status, created_at) VALUES (?,?,?,?,?,?,?,?,'Pending',?)")
        .bind(id, orgId, unitId, myId, leaveType, start, end, reason, ts).run()
      await addAudit(env, myId, 'LEAVE_REQUESTED', 'leave', id, { unit_id: unitId, start, end, leaveType })
      return json({ leave: { id, status: 'Pending' } }, 200, req)
    }
    case 'decide_leave': {
      const id = String(body.leave_id || '')
      const lv = await env.DB.prepare('SELECT id, unit_id, user_id, status FROM taskms_leave_requests WHERE id=?').bind(id).first<{ id: string; unit_id: string; user_id: string; status: string }>()
      if (!lv) throw new Error('Leave request not found')
      await canManage(lv.unit_id)
      if (lv.user_id === myId && profile.role !== 'admin') throw new Error('Cannot approve your own leave request')
      const decision = String(body.decision || '')
      if (!['Approved', 'Rejected'].includes(decision)) throw new Error('Decision must be Approved or Rejected')
      const remarks = safeText(body.remarks, 500) || null
      await env.DB.prepare('UPDATE taskms_leave_requests SET status=?, reviewed_by=?, reviewed_at=?, remarks=? WHERE id=?')
        .bind(decision, myId, ts, remarks, id).run()
      await notifyUsers(env, [lv.user_id], `Leave ${decision}`, remarks || `Your leave request was ${decision.toLowerCase()}.`)
      if (env.AAKASH_SMS_TOKEN) {
        const staffProf = await env.DB.prepare('SELECT phone, org_id FROM taskms_profiles WHERE id=?').bind(lv.user_id).first<{ phone: string | null; org_id: string | null }>()
        const lvOrgId = staffProf?.org_id || 'org-global-era'
        const orgRow = await env.DB.prepare('SELECT sms_enabled, sms_on_leave FROM taskms_organizations WHERE id=?').bind(lvOrgId).first<{ sms_enabled: number; sms_on_leave: number }>()
        if (staffProf?.phone && orgRow?.sms_enabled && orgRow?.sms_on_leave) {
          await sendAakashSms(env, lvOrgId, staffProf.phone, `TaskMS: Your leave request has been ${decision}.${remarks ? ' ' + remarks : ''}`, 'leave', myId)
        }
      }
      await addAudit(env, myId, `LEAVE_${decision.toUpperCase()}`, 'leave', id, { remarks })
      return json({ success: true }, 200, req)
    }
    // ========== TEAM COMMUNICATION (WORKSPACE & PROJECT CHAT) ==========
    case 'send_message': {
      const unitId = await mustUnit(body.unit_id)
      await canView(unitId)
      const orgId = profile.org_id || 'org-global-era'
      const recipientId = body.recipient_id ? String(body.recipient_id) : null
      if (recipientId) {
        const rec = await env.DB.prepare('SELECT id, org_id, full_name FROM taskms_profiles WHERE id=?').bind(recipientId).first<{ id: string; org_id: string; full_name: string }>()
        if (!rec || (rec.org_id || 'org-global-era') !== orgId) {
          throw new Error('Recipient not found in your organization')
        }
      }
      const projectId = !recipientId && body.project_id ? String(body.project_id) : null
      if (projectId) {
        const proj = await env.DB.prepare('SELECT id, unit_id, org_id FROM taskms_projects WHERE id=?').bind(projectId).first<{ id: string; unit_id: string; org_id: string }>()
        if (!proj || proj.unit_id !== unitId || (proj.org_id || 'org-global-era') !== orgId) {
          throw new Error('Project does not belong to this workspace')
        }
      }
      const msgBody = safeText(body.body, 3000)
      const attachmentUrl = safeText(body.attachment_url, 1000) || null
      if (!msgBody && !attachmentUrl) throw new Error('Message or attachment is required')
      if (attachmentUrl && !isSafeUrl(attachmentUrl)) throw new Error('Invalid attachment link')
      const id = crypto.randomUUID()
      await env.DB.prepare(
        'INSERT INTO taskms_chat_messages (id, org_id, unit_id, project_id, sender_id, recipient_id, body, attachment_url, attachment_name, reply_to_id, is_pinned, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,0,?)'
      ).bind(id, orgId, unitId, projectId, myId, recipientId, msgBody || 'Shared an attachment', attachmentUrl, safeText(body.attachment_name, 160) || null, body.reply_to_id ? String(body.reply_to_id) : null, ts).run()

      // Auto-save shared chat attachments into sender's personal folder (Staff Drive / Name · EMP-XXXX)
      if (attachmentUrl) {
        try {
          const personalFolderId = await ensurePersonalDriveFolder(env, orgId, myId, profile.full_name, String(profile.user_code || ''), ts)
          const fName = safeText(body.attachment_name, 200) || attachmentUrl.split('/').pop() || 'Chat Attachment'
          const note = recipientId ? 'Shared in Direct Message' : projectId ? 'Shared in Project Chat' : 'Shared in Team Chat'
          await env.DB.prepare(
            'INSERT INTO taskms_drive_files (id, org_id, folder_id, name, file_url, mime_type, size_bytes, notes, is_starred, uploaded_by, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,0,?,?,?)'
          ).bind(crypto.randomUUID(), orgId, personalFolderId, fName, attachmentUrl, null, 0, note, myId, ts, ts).run()
        } catch { /* non-blocking drive link */ }
      }

      if (recipientId && recipientId !== myId) {
        await notifyUsers(env, [recipientId], `Direct message from ${profile.full_name}`, (msgBody || 'Sent an attachment').slice(0, 120))
      } else {
        // Auto @mention notifications inside the same workspace
        const mentions = msgBody.match(/@([A-Za-z0-9_.-]{2,30})/g) || []
        if (mentions.length) {
          const members = await env.DB.prepare(
            "SELECT p.id, p.full_name FROM taskms_profiles p JOIN taskms_unit_memberships m ON m.user_id = p.id WHERE m.unit_id=? AND m.status='Active' AND p.org_id=?"
          ).bind(unitId, orgId).all<{ id: string; full_name: string }>()
          const mentionedIds = (members.results || [])
            .filter((m) => m.id !== myId && mentions.some((tag) => m.full_name.toLowerCase().includes(tag.slice(1).toLowerCase())))
            .map((m) => m.id)
          if (mentionedIds.length) {
            await notifyUsers(env, mentionedIds, `Mentioned by ${profile.full_name}`, msgBody.slice(0, 120))
          }
        }
      }
      return json({ message: { id, created_at: ts } }, 200, req)
    }
    case 'pin_message': {
      const id = String(body.message_id || '')
      const msg = await env.DB.prepare('SELECT id, unit_id, org_id FROM taskms_chat_messages WHERE id=?').bind(id).first<{ id: string; unit_id: string; org_id: string }>()
      if (!msg || (msg.org_id || 'org-global-era') !== (profile.org_id || 'org-global-era')) throw new Error('Message not found')
      await canManage(msg.unit_id)
      await env.DB.prepare('UPDATE taskms_chat_messages SET is_pinned=? WHERE id=?').bind(body.is_pinned ? 1 : 0, id).run()
      return json({ success: true }, 200, req)
    }
    case 'ai_summarize_chat': {
      const unitId = await mustUnit(body.unit_id)
      await canView(unitId)
      const projectId = body.project_id ? String(body.project_id) : null
      const orgId = profile.org_id || 'org-global-era'
      const msgs = projectId
        ? await env.DB.prepare('SELECT p.full_name, m.body, m.created_at FROM taskms_chat_messages m LEFT JOIN taskms_profiles p ON p.id=m.sender_id WHERE m.org_id=? AND m.unit_id=? AND m.project_id=? AND m.recipient_id IS NULL ORDER BY m.created_at DESC LIMIT 60').bind(orgId, unitId, projectId).all()
        : await env.DB.prepare('SELECT p.full_name, m.body, m.created_at FROM taskms_chat_messages m LEFT JOIN taskms_profiles p ON p.id=m.sender_id WHERE m.org_id=? AND m.unit_id=? AND m.project_id IS NULL AND m.recipient_id IS NULL ORDER BY m.created_at DESC LIMIT 60').bind(orgId, unitId).all()
      const list = (msgs.results || []).reverse()
      if (!list.length) return json({ summary: 'No messages to summarize yet.' }, 200, req)
      const lang = body.language === 'en' ? 'English' : 'Nepali (Devanagari)'
      const prompt = `Summarize this internal team chat discussion in ${lang} in 3–5 concise bullet points: key decisions made, blockers/questions, and clear action items.
Messages: ${JSON.stringify(list)}`
      const summary = await callGemini(env, orgId, myId, 'summarize_chat', prompt, body.language === 'en' ? 'en' : 'ne', false)
      return json({ summary }, 200, req)
    }
    case 'mark_notification_read': {
      await env.DB.prepare('UPDATE taskms_notifications SET read_at=? WHERE id=? AND user_id=?').bind(ts, String(body.notification_id), myId).run()
      return json({ success: true }, 200, req)
    }
    // ========== SUPER ADMIN (MULTI-TENANT SAAS) ==========
    case 'sa_stats': {
      if (Number(profile.is_super_admin) !== 1) throw new Error('Super Admin access required')
      const monthStart = new Date().toISOString().slice(0, 7) + '-01T00:00:00.000Z'
      const [orgs, users, units, projects, tasks, smsMonth, aiMonth, storageRows, bioRows, locRows] = await Promise.all([
        env.DB.prepare('SELECT id, code, name, plan, status, max_users, max_workspaces, max_projects, max_storage_mb, max_file_size_mb, sms_monthly_limit, ai_monthly_limit, max_biometric_devices, max_office_locations, sms_enabled, sms_on_leave, sms_on_urgent_task, ai_enabled, features_json, expires_at, created_at FROM taskms_organizations ORDER BY created_at DESC').all<Record<string, unknown>>(),
        env.DB.prepare('SELECT org_id, COUNT(*) as c FROM taskms_profiles GROUP BY org_id').all<{ org_id: string; c: number }>(),
        env.DB.prepare('SELECT org_id, COUNT(*) as c FROM taskms_business_units GROUP BY org_id').all<{ org_id: string; c: number }>(),
        env.DB.prepare('SELECT org_id, COUNT(*) as c FROM taskms_projects GROUP BY org_id').all<{ org_id: string; c: number }>(),
        env.DB.prepare('SELECT org_id, COUNT(*) as c FROM taskms_tasks GROUP BY org_id').all<{ org_id: string; c: number }>(),
        env.DB.prepare("SELECT org_id, COUNT(*) as c FROM taskms_sms_logs WHERE status='sent' AND created_at >= ? GROUP BY org_id").bind(monthStart).all<{ org_id: string; c: number }>(),
        env.DB.prepare("SELECT org_id, COUNT(*) as c FROM taskms_ai_logs WHERE status='ok' AND created_at >= ? GROUP BY org_id").bind(monthStart).all<{ org_id: string; c: number }>(),
        env.DB.prepare('SELECT org_id, COALESCE(SUM(size_bytes), 0) as s FROM taskms_drive_files WHERE deleted_at IS NULL GROUP BY org_id').all<{ org_id: string; s: number }>(),
        env.DB.prepare('SELECT org_id, COUNT(*) as c FROM taskms_biometric_devices GROUP BY org_id').all<{ org_id: string; c: number }>(),
        env.DB.prepare('SELECT org_id, COUNT(*) as c FROM taskms_org_locations GROUP BY org_id').all<{ org_id: string; c: number }>(),
      ])
      const uMap = new Map((users.results || []).map((x) => [x.org_id, x.c]))
      const wMap = new Map((units.results || []).map((x) => [x.org_id, x.c]))
      const pMap = new Map((projects.results || []).map((x) => [x.org_id, x.c]))
      const tMap = new Map((tasks.results || []).map((x) => [x.org_id, x.c]))
      const sMap = new Map((smsMonth.results || []).map((x) => [x.org_id, x.c]))
      const aMap = new Map((aiMonth.results || []).map((x) => [x.org_id, x.c]))
      const stMap = new Map((storageRows.results || []).map((x) => [x.org_id, x.s]))
      const bMap = new Map((bioRows.results || []).map((x) => [x.org_id, x.c]))
      const lMap = new Map((locRows.results || []).map((x) => [x.org_id, x.c]))
      const list = (orgs.results || []).map((o) => {
        let features: Record<string, boolean> = {}
        try { features = JSON.parse(String(o.features_json || '{}')) as Record<string, boolean> } catch { features = {} }
        return {
          ...normalizeRow(o),
          features,
          user_count: uMap.get(String(o.id)) || 0,
          workspace_count: wMap.get(String(o.id)) || 0,
          project_count: pMap.get(String(o.id)) || 0,
          task_count: tMap.get(String(o.id)) || 0,
          sms_used_month: sMap.get(String(o.id)) || 0,
          ai_used_month: aMap.get(String(o.id)) || 0,
          storage_used_mb: Math.round(((stMap.get(String(o.id)) || 0) / 1048576) * 10) / 10,
          biometric_count: bMap.get(String(o.id)) || 0,
          location_count: lMap.get(String(o.id)) || 0,
        }
      })
      return json({
        organizations: list,
        integrations: {
          aakash_sms: Boolean(env.AAKASH_SMS_TOKEN),
          gemini_ai: Boolean(env.GEMINI_API_KEY),
          turnstile: Boolean(env.TURNSTILE_SECRET_KEY),
        },
        totals: {
          companies: list.length,
          active: list.filter((o) => o.status === 'Active').length,
          suspended: list.filter((o) => o.status !== 'Active').length,
          users: list.reduce((s, o) => s + Number(o.user_count || 0), 0),
          tasks: list.reduce((s, o) => s + Number(o.task_count || 0), 0),
        },
      }, 200, req)
    }
    case 'sa_create_org': {
      if (Number(profile.is_super_admin) !== 1) throw new Error('Super Admin access required')
      const name = safeText(body.name, 140)
      const code = safeText(body.code || name, 32).toUpperCase().replace(/[^A-Z0-9_]/g, '_')
      const adminEmail = safeText(body.admin_email, 254).toLowerCase()
      const adminName = safeText(body.admin_name, 120) || `${name} Admin`
      const plan = ['Trial', 'Basic', 'Pro', 'Enterprise'].includes(String(body.plan)) ? String(body.plan) : 'Trial'
      const maxUsers = Math.max(1, Math.min(2000, Math.trunc(Number(body.max_users) || 5)))
      const maxWorkspaces = Math.max(1, Math.min(200, Math.trunc(Number(body.max_workspaces) || 2)))
      const maxProjects = Math.max(1, Math.min(1000, Math.trunc(Number(body.max_projects) || 5)))
      const maxStorageMb = Math.max(10, Math.min(100000, Math.trunc(Number(body.max_storage_mb) || 100)))
      const maxFileSizeMb = Math.max(1, Math.min(200, Math.trunc(Number(body.max_file_size_mb) || 10)))
      const smsLimit = Math.max(0, Math.min(50000, Math.trunc(Number(body.sms_monthly_limit) ?? 50)))
      const aiLimit = Math.max(0, Math.min(50000, Math.trunc(Number(body.ai_monthly_limit) ?? 50)))
      const maxBio = Math.max(0, Math.min(100, Math.trunc(Number(body.max_biometric_devices) ?? 1)))
      const maxLoc = Math.max(0, Math.min(100, Math.trunc(Number(body.max_office_locations) ?? 1)))
      const featuresJson = body.features && typeof body.features === 'object' ? JSON.stringify(body.features) : '{}'
      if (name.length < 2 || code.length < 2) throw new Error('Company name and code are required')
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(adminEmail)) throw new Error('Valid Company Admin email is required')

      const orgId = `org-${crypto.randomUUID().slice(0, 8)}`
      const unitId = `unit-${crypto.randomUUID().slice(0, 8)}`
      const deptId = `dept-${crypto.randomUUID().slice(0, 8)}`
      const adminId = crypto.randomUUID()
      const userCode = await nextCode(env, 'user_code', 'EMP')
      const tempPassword = 'TaskMS#' + (1000 + (crypto.getRandomValues(new Uint32Array(1))[0] % 9000)) + '!' + randHex(2).toUpperCase()
      const salt = randHex(18)
      const hash = await pbkdf2Hash(tempPassword, salt)

      await env.DB.batch([
        env.DB.prepare(
          "INSERT INTO taskms_organizations (id, code, name, plan, status, max_users, max_workspaces, max_projects, max_storage_mb, max_file_size_mb, sms_monthly_limit, ai_monthly_limit, max_biometric_devices, max_office_locations, features_json, created_at, updated_at) VALUES (?,?,?,?,'Active',?,?,?,?,?,?,?,?,?,?,?,?)"
        ).bind(orgId, code, name, plan, maxUsers, maxWorkspaces, maxProjects, maxStorageMb, maxFileSizeMb, smsLimit, aiLimit, maxBio, maxLoc, featuresJson, ts, ts),
        env.DB.prepare(
          "INSERT INTO taskms_business_units (id, org_id, code, name, description, color, status, created_at, updated_at) VALUES (?,?,?,?,?,'#2463eb','Active',?,?)"
        ).bind(unitId, orgId, `${code}_HQ`, 'Head Office', `Primary branch for ${name}`, ts, ts),
        env.DB.prepare("INSERT OR IGNORE INTO taskms_working_calendars (unit_id, weekly_off) VALUES (?, '[6]')").bind(unitId),
        env.DB.prepare('INSERT INTO taskms_departments (id, org_id, unit_id, name, created_at) VALUES (?,?,?,?,?)')
          .bind(deptId, orgId, unitId, 'Management', ts),
        env.DB.prepare(
          `INSERT INTO taskms_profiles (id, org_id, is_super_admin, user_code, full_name, email, password_hash, password_salt, phone, designation, department_id, role, status, created_at, updated_at)
           VALUES (?,?,0,?,?,?,?,?,?,?,?,'admin','Active',?,?)`
        ).bind(adminId, orgId, userCode, adminName, adminEmail, hash, salt, safeText(body.admin_phone, 30) || null, 'Company Admin', deptId, ts, ts),
        env.DB.prepare("INSERT INTO taskms_unit_memberships (id, unit_id, user_id, role, status, created_at) VALUES (?,?,?,'unit_admin','Active',?)")
          .bind(crypto.randomUUID(), unitId, adminId, ts),
      ])

      let smsResult: unknown = null
      if (body.send_sms && body.admin_phone) {
        smsResult = await sendAakashSms(env, orgId, String(body.admin_phone), `Welcome to Global Era TaskMS (${name}). Login: ${adminEmail}, Temp Password: ${tempPassword}`, 'onboarding', myId)
      }
      await addAudit(env, myId, 'ORG_CREATED', 'organization', orgId, { name, code, plan, adminEmail })
      return json({ organization: { id: orgId, code, name, plan }, admin: { id: adminId, email: adminEmail, temporary_password: tempPassword }, sms: smsResult }, 200, req)
    }
    case 'sa_update_org': {
      if (Number(profile.is_super_admin) !== 1) throw new Error('Super Admin access required')
      const orgId = String(body.org_id || '')
      if (!orgId) throw new Error('org_id is required')
      const sets: string[] = []
      const params: unknown[] = []
      const quotaCols = ['max_users', 'max_workspaces', 'max_projects', 'max_storage_mb', 'max_file_size_mb', 'sms_monthly_limit', 'ai_monthly_limit', 'max_biometric_devices', 'max_office_locations']
      for (const k of ['name', 'plan', 'status', 'expires_at', 'sms_enabled', 'ai_enabled', ...quotaCols]) {
        if (Object.hasOwn(body, k)) {
          let val: unknown = body[k]
          if (k === 'sms_enabled' || k === 'ai_enabled') val = body[k] ? 1 : 0
          else if (quotaCols.includes(k)) val = Math.max(0, Math.trunc(Number(body[k]) || 0))
          sets.push(`${k}=?`)
          params.push(val === '' ? null : val)
        }
      }
      if (Object.hasOwn(body, 'features') && body.features && typeof body.features === 'object') {
        sets.push('features_json=?')
        params.push(JSON.stringify(body.features))
      } else if (Object.hasOwn(body, 'features_json')) {
        sets.push('features_json=?')
        params.push(String(body.features_json || '{}'))
      }
      if (sets.length) {
        sets.push('updated_at=?')
        params.push(ts, orgId)
        await env.DB.prepare(`UPDATE taskms_organizations SET ${sets.join(', ')} WHERE id=?`).bind(...params).run()
      }
      await addAudit(env, myId, 'ORG_UPDATED', 'organization', orgId, { keys: Object.keys(body) })
      return json({ success: true }, 200, req)
    }
    case 'sa_list_users': {
      if (Number(profile.is_super_admin) !== 1) throw new Error('Super Admin access required')
      const res = await env.DB.prepare(
        `SELECT p.id, p.org_id, o.name as org_name, o.code as org_code, p.user_code, p.full_name, p.email, p.phone, p.role, p.is_super_admin, p.status,
                CASE WHEN p.app_pin_hash IS NOT NULL AND p.app_pin_salt IS NOT NULL THEN 1 ELSE 0 END as has_pin,
                p.created_at
         FROM taskms_profiles p
         LEFT JOIN taskms_organizations o ON o.id = p.org_id
         ORDER BY p.is_super_admin DESC, o.name ASC, p.created_at DESC`
      ).all<Record<string, unknown>>()
      return json({ users: (res.results || []).map((u) => ({ ...normalizeRow(u), has_pin: Number(u.has_pin) === 1, is_super_admin: Number(u.is_super_admin) === 1 })) }, 200, req)
    }
    case 'sa_create_user': {
      if (Number(profile.is_super_admin) !== 1) throw new Error('Super Admin access required')
      const orgId = String(body.org_id || 'org-global-era')
      const fullName = safeText(body.full_name, 120)
      const role = ['admin', 'manager', 'staff'].includes(String(body.role)) ? String(body.role) : 'staff'
      const email = safeText(body.email, 254).toLowerCase() || `user-${randHex(6)}@example.invalid`
      const phone = safeText(body.phone, 30) || null
      if (fullName.length < 2) throw new Error('Full name is required')
      const newId = crypto.randomUUID()
      const userCode = await nextCode(env, 'user_code', 'EMP')
      const tempPassword = 'TaskMS#' + (1000 + (crypto.getRandomValues(new Uint32Array(1))[0] % 9000)) + '!' + randHex(2).toUpperCase()
      const salt = randHex(18)
      const hash = await pbkdf2Hash(tempPassword, salt)
      const hq = await env.DB.prepare("SELECT id FROM taskms_business_units WHERE org_id=? ORDER BY created_at ASC LIMIT 1").bind(orgId).first<{ id: string }>()
      await env.DB.batch([
        env.DB.prepare(
          `INSERT INTO taskms_profiles (id, org_id, is_super_admin, user_code, full_name, email, password_hash, password_salt, phone, designation, role, status, created_at, updated_at)
           VALUES (?,?,0,?,?,?,?,?,?,?,?, 'Active',?,?)`
        ).bind(newId, orgId, userCode, fullName, email, hash, salt, phone, safeText(body.designation, 80) || (role === 'admin' ? 'Company Admin' : role === 'manager' ? 'Manager' : 'Staff'), role, ts, ts),
        ...(hq ? [env.DB.prepare("INSERT OR IGNORE INTO taskms_unit_memberships (id, unit_id, user_id, role, status, created_at) VALUES (?,?,?,?,'Active',?)")
          .bind(crypto.randomUUID(), hq.id, newId, role === 'admin' ? 'unit_admin' : role === 'manager' ? 'manager' : 'staff', ts)] : []),
      ])
      await addAudit(env, myId, 'SA_USER_CREATED', 'user', newId, { orgId, role, email, phone })
      return json({ user: { id: newId, user_code: userCode, full_name: fullName, email, phone, role, org_id: orgId }, temporary_password: tempPassword }, 200, req)
    }
    case 'sa_update_user': {
      if (Number(profile.is_super_admin) !== 1) throw new Error('Super Admin access required')
      const uid = String(body.user_id || '')
      if (!uid) throw new Error('user_id is required')
      const sets: string[] = []
      const params: unknown[] = []
      if (Object.hasOwn(body, 'status') && ['Active', 'Inactive'].includes(String(body.status))) {
        sets.push('status=?'); params.push(String(body.status))
      }
      if (Object.hasOwn(body, 'role') && ['admin', 'manager', 'staff'].includes(String(body.role))) {
        sets.push('role=?'); params.push(String(body.role))
      }
      if (Object.hasOwn(body, 'phone')) { sets.push('phone=?'); params.push(safeText(body.phone, 30) || null) }
      if (Object.hasOwn(body, 'full_name') && safeText(body.full_name, 120).length >= 2) { sets.push('full_name=?'); params.push(safeText(body.full_name, 120)) }
      if (body.reset_pin) { sets.push('app_pin_hash=NULL', 'app_pin_salt=NULL') }
      let tempPassword: string | null = null
      if (body.reset_password) {
        tempPassword = 'TaskMS#' + (1000 + (crypto.getRandomValues(new Uint32Array(1))[0] % 9000)) + '!' + randHex(2).toUpperCase()
        const salt = randHex(18)
        const hash = await pbkdf2Hash(tempPassword, salt)
        sets.push('password_hash=?', 'password_salt=?'); params.push(hash, salt)
      }
      if (sets.length) {
        sets.push('updated_at=?'); params.push(ts, uid)
        await env.DB.prepare(`UPDATE taskms_profiles SET ${sets.join(', ')} WHERE id=?`).bind(...params).run()
      }
      await addAudit(env, myId, 'SA_USER_UPDATED', 'user', uid, { keys: Object.keys(body) })
      return json({ success: true, ...(tempPassword ? { temporary_password: tempPassword } : {}) }, 200, req)
    }
    // ========== MULTI-BRANCH OFFICE GPS LOCATIONS ==========
    case 'list_org_locations': {
      const orgId = (Number(profile.is_super_admin) === 1 && body.org_id) ? String(body.org_id) : (profile.org_id || 'org-global-era')
      const res = await env.DB.prepare('SELECT * FROM taskms_org_locations WHERE org_id=? ORDER BY created_at DESC').bind(orgId).all()
      return json({ locations: (res.results || []).map((r) => normalizeRow(r as Record<string, unknown>)) }, 200, req)
    }
    case 'create_org_location': {
      adminOnly()
      const orgId = profile.org_id || 'org-global-era'
      const orgLoc = await env.DB.prepare('SELECT max_office_locations FROM taskms_organizations WHERE id=?').bind(orgId).first<{ max_office_locations: number }>()
      const curLoc = await env.DB.prepare('SELECT COUNT(*) as c FROM taskms_org_locations WHERE org_id=?').bind(orgId).first<{ c: number }>()
      if (orgLoc && Number(profile.is_super_admin) !== 1 && (curLoc?.c ?? 0) >= (orgLoc.max_office_locations ?? 1)) {
        throw new Error(`Office location limit reached (${curLoc?.c ?? 0}/${orgLoc.max_office_locations}). Contact Super Admin to upgrade.`)
      }
      const name = safeText(body.name, 120)
      const lat = Number(body.lat)
      const lng = Number(body.lng)
      const radiusM = Math.max(20, Math.min(5000, Math.trunc(Number(body.radius_m) || 120)))
      if (name.length < 2 || !Number.isFinite(lat) || !Number.isFinite(lng)) throw new Error('Valid location name, latitude and longitude required')
      const id = crypto.randomUUID()
      await env.DB.prepare('INSERT INTO taskms_org_locations (id, org_id, name, address, lat, lng, radius_m, is_active, created_by, created_at) VALUES (?,?,?,?,?,?,?,1,?,?)')
        .bind(id, orgId, name, safeText(body.address, 250) || null, lat, lng, radiusM, myId, ts).run()
      return json({ location: { id, name, lat, lng, radius_m: radiusM } }, 200, req)
    }
    case 'delete_org_location': {
      adminOnly()
      const orgId = profile.org_id || 'org-global-era'
      await env.DB.prepare('DELETE FROM taskms_org_locations WHERE id=? AND org_id=?').bind(String(body.location_id || ''), orgId).run()
      return json({ success: true }, 200, req)
    }
    case 'sa_get_ota': {
      if (Number(profile.is_super_admin) !== 1) throw new Error('Super Admin access required')
      const row = await env.DB.prepare("SELECT id, version, build_number, force_update, apk_url, release_notes, updated_at FROM taskms_app_releases WHERE id='android'").first<Record<string, unknown>>()
      return json({
        release: row ? { ...row, force_update: Number(row.force_update) === 1 } : {
          id: 'android', version: '2.1.0', build_number: 3, force_update: false,
          apk_url: 'https://github.com/globalgemss/globalera-taskms/actions',
          release_notes: 'Super Admin Console & Auto-Update OTA.',
        },
      }, 200, req)
    }
    case 'sa_update_ota': {
      if (Number(profile.is_super_admin) !== 1) throw new Error('Super Admin access required')
      const version = safeText(body.version, 32)
      const buildNumber = Math.max(1, Math.trunc(Number(body.build_number) || 1))
      const forceUpdate = body.force_update ? 1 : 0
      const apkUrl = safeText(body.apk_url, 1000)
      const releaseNotes = safeText(body.release_notes, 1000)
      if (!version || !isSafeUrl(apkUrl)) throw new Error('Valid version and APK URL required')
      await env.DB.prepare(
        `INSERT INTO taskms_app_releases (id, version, build_number, force_update, apk_url, release_notes, updated_by, updated_at)
         VALUES ('android', ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET version=excluded.version, build_number=excluded.build_number,
           force_update=excluded.force_update, apk_url=excluded.apk_url, release_notes=excluded.release_notes,
           updated_by=excluded.updated_by, updated_at=excluded.updated_at`
      ).bind(version, buildNumber, forceUpdate, apkUrl, releaseNotes, myId, ts).run()
      await addAudit(env, myId, 'OTA_UPDATED', 'app_release', 'android', { version, buildNumber, forceUpdate })
      return json({ success: true }, 200, req)
    }
    // ========== ORG SMS SETTINGS & TEST ==========
    case 'org_settings_status': {
      const orgId = profile.org_id || 'org-global-era'
      const [org, smsUsed, recentSms] = await Promise.all([
        env.DB.prepare('SELECT id, code, name, plan, status, max_users, sms_monthly_limit, sms_enabled, sms_on_leave, sms_on_urgent_task, ai_enabled, duty_start_time, duty_end_time, weekly_off_days FROM taskms_organizations WHERE id=?')
          .bind(orgId).first<Record<string, unknown>>(),
        getMonthlySmsUsage(env, orgId),
        env.DB.prepare('SELECT id, recipient, kind, message_preview, status, created_at FROM taskms_sms_logs WHERE org_id=? ORDER BY created_at DESC LIMIT 15')
          .bind(orgId).all(),
      ])
      return json({
        organization: org ? normalizeRow(org) : null,
        sms_used_month: smsUsed,
        recent_sms: recentSms.results || [],
        integrations: {
          aakash_sms_configured: Boolean(env.AAKASH_SMS_TOKEN),
          gemini_ai_configured: Boolean(env.GEMINI_API_KEY),
        },
      }, 200, req)
    }
    case 'update_org_settings': {
      adminOnly()
      const orgId = profile.org_id || 'org-global-era'
      const sets: string[] = []
      const params: unknown[] = []
      for (const k of ['sms_on_leave', 'sms_on_urgent_task']) {
        if (Object.hasOwn(body, k)) {
          sets.push(`${k}=?`)
          params.push(body[k] ? 1 : 0)
        }
      }
      for (const k of ['duty_start_time', 'duty_end_time']) {
        if (Object.hasOwn(body, k)) {
          const val = String(body[k] || '')
          if (!/^\d{2}:\d{2}$/.test(val)) throw new Error('Duty time must be HH:MM')
          sets.push(`${k}=?`)
          params.push(val)
        }
      }
      if (Object.hasOwn(body, 'weekly_off_days')) {
        sets.push('weekly_off_days=?')
        params.push(safeText(body.weekly_off_days, 20).replace(/[^0-6,]/g, ''))
      }
      if (sets.length) {
        sets.push('updated_at=?')
        params.push(ts, orgId)
        await env.DB.prepare(`UPDATE taskms_organizations SET ${sets.join(', ')} WHERE id=?`).bind(...params).run()
      }
      return json({ success: true }, 200, req)
    }
    case 'send_morning_digest': {
      managerOnly()
      const orgId = profile.org_id || 'org-global-era'
      const phone = safeText(body.phone || profile.phone, 25)
      if (!phone || !normalizeNepalPhone(phone)) throw new Error('Enter a valid 10-digit Nepal mobile number')
      const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Kathmandu' })
      const [tasksRes, leaveRes, attRes] = await Promise.all([
        env.DB.prepare('SELECT status, due_date FROM taskms_tasks WHERE org_id=?').bind(orgId).all<{ status: string; due_date: string | null }>(),
        env.DB.prepare("SELECT COUNT(*) as c FROM taskms_leave_requests WHERE org_id=? AND status='Pending'").bind(orgId).first<{ c: number }>(),
        env.DB.prepare('SELECT COUNT(*) as c FROM taskms_attendance WHERE org_id=? AND work_date=?').bind(orgId, today).first<{ c: number }>(),
      ])
      const tList = tasksRes.results || []
      const active = tList.filter((t) => !['Completed', 'Cancelled'].includes(t.status)).length
      const overdue = tList.filter((t) => !['Completed', 'Cancelled'].includes(t.status) && t.due_date && t.due_date < today).length
      const pendingLv = leaveRes?.c ?? 0
      const present = attRes?.c ?? 0
      const msg = `TaskMS Daily Digest (${today}): ${active} active, ${overdue} overdue, ${pendingLv} pending leave, ${present} checked-in today.`
      const res = await sendAakashSms(env, orgId, phone, msg, 'morning_digest', myId)
      return json({ ...res, message: msg }, 200, req)
    }
    case 'send_test_sms': {
      adminOnly()
      const orgId = profile.org_id || 'org-global-era'
      const phone = safeText(body.phone, 25)
      if (!normalizeNepalPhone(phone)) throw new Error('Enter a valid 10-digit Nepal mobile number (e.g. 98XXXXXXXX)')
      const res = await sendAakashSms(env, orgId, phone, 'Global Era TaskMS: Aakash SMS test notification successful.', 'test', myId)
      return json(res, 200, req)
    }
    // ========== GEMINI AI FEATURES (ORG-SCOPED) ==========
    case 'ai_parse_task': {
      managerOnly()
      const orgId = profile.org_id || 'org-global-era'
      const input = safeText(body.text, 1200)
      if (input.length < 5) throw new Error('Enter a task description (at least 5 characters)')
      const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Kathmandu' })
      const prompt = `You are a smart office task assistant. Today is ${today} (Asia/Kathmandu).
Parse this Nepali/Romanized Nepali/English task instruction into strict JSON with keys:
{"title":"concise task title","description":"clear details","priority":"Low|Normal|High|Urgent","due_date":"YYYY-MM-DD or empty string","estimated_minutes":60,"checklist":["step 1","step 2","step 3"]}
Instruction: """${input}"""`
      const raw = await callGemini(env, orgId, myId, 'parse_task', prompt, 'auto', true)
      const parsed = JSON.parse(raw) as Record<string, unknown>
      return json({ task: parsed }, 200, req)
    }
    case 'ai_executive_summary': {
      managerOnly()
      const orgId = profile.org_id || 'org-global-era'
      const lang = body.language === 'en' ? 'English' : 'Nepali (Devanagari)'
      const [tasksRes, attRes, lvRes] = await Promise.all([
        env.DB.prepare('SELECT title, status, priority, due_date, progress FROM taskms_tasks WHERE org_id=? ORDER BY updated_at DESC LIMIT 80').bind(orgId).all(),
        env.DB.prepare('SELECT work_date, COUNT(*) as c FROM taskms_attendance WHERE org_id=? GROUP BY work_date ORDER BY work_date DESC LIMIT 7').bind(orgId).all(),
        env.DB.prepare("SELECT status, COUNT(*) as c FROM taskms_leave_requests WHERE org_id=? GROUP BY status").bind(orgId).all(),
      ])
      const prompt = `Write a concise, professional executive management summary in ${lang} (bullet points, under 220 words) using ONLY this live company data. Include: progress highlights, overdue/urgent risks, attendance/leave snapshot, and 3 clear action items for tomorrow.
Tasks: ${JSON.stringify(tasksRes.results || [])}
Attendance (recent days): ${JSON.stringify(attRes.results || [])}
Leave requests: ${JSON.stringify(lvRes.results || [])}`
      const summary = await callGemini(env, orgId, myId, 'executive_summary', prompt, body.language === 'en' ? 'en' : 'ne', false)
      return json({ summary }, 200, req)
    }
    case 'ai_draft_notice': {
      adminOnly()
      const orgId = profile.org_id || 'org-global-era'
      const topic = safeText(body.topic, 400)
      if (topic.length < 3) throw new Error('Enter a notice topic')
      const lang = body.language === 'en' ? 'English' : 'Nepali (Devanagari)'
      const prompt = `Draft a polite, professional office notice in ${lang} for this topic. Return strict JSON: {"title":"short title","message":"notice body","priority":"Normal|Important|Urgent"}.
Topic: """${topic}"""`
      const raw = await callGemini(env, orgId, myId, 'draft_notice', prompt, body.language === 'en' ? 'en' : 'ne', true)
      const draft = JSON.parse(raw) as { title?: string; message?: string; priority?: string }
      return json({ draft }, 200, req)
    }

    // ========== FISCAL YEAR (SHRAWAN-ASHADH), PAYROLL & RENT ==========
    case 'payroll_overview': {
      const orgId = profile.org_id || 'org-global-era'
      const BS_MONTHS = ['Shrawan', 'Bhadra', 'Ashwin', 'Kartik', 'Mangsir', 'Poush', 'Magh', 'Falgun', 'Chaitra', 'Baisakh', 'Jestha', 'Ashadh']
      let fyRows = (await env.DB.prepare('SELECT * FROM taskms_fiscal_years WHERE org_id=? ORDER BY bs_start_year DESC').bind(orgId).all<Record<string, unknown>>()).results || []
      if (!fyRows.length) {
        // Default Nepal FY from today's AD date (Shrawan starts ~July 16)
        const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Kathmandu' })
        const [yStr, mStr] = today.split('-')
        const y = Number(yStr)
        const m = Number(mStr)
        const bsStart = m >= 7 ? y + 57 : y + 56
        const adStartYear = m >= 7 ? y : y - 1
        const fyId = crypto.randomUUID()
        const label = `${bsStart}/${String((bsStart + 1) % 100).padStart(2, '0')}`
        await env.DB.prepare(
          "INSERT INTO taskms_fiscal_years (id, org_id, label, bs_start_year, start_date, end_date, status, created_at) VALUES (?,?,?,?,?,?,'Open',?)"
        ).bind(fyId, orgId, label, bsStart, `${adStartYear}-07-16`, `${adStartYear + 1}-07-15`, ts).run()
        fyRows = (await env.DB.prepare('SELECT * FROM taskms_fiscal_years WHERE org_id=? ORDER BY bs_start_year DESC').bind(orgId).all<Record<string, unknown>>()).results || []
      }
      const requestedFyId = String(body.fiscal_year_id || '')
      const activeFy = fyRows.find((r) => String(r.id) === requestedFyId) || fyRows.find((r) => r.status === 'Open') || fyRows[0]
      const fyId = String(activeFy.id)

      if (profile.role !== 'admin') {
        // Staff / Manager: strictly own salary slips only!
        const mySlips = (await env.DB.prepare(
          'SELECT * FROM taskms_payroll_entries WHERE org_id=? AND fiscal_year_id=? AND user_id=? ORDER BY month_no DESC'
        ).bind(orgId, fyId, myId).all()).results || []
        return json({
          fiscal_years: fyRows,
          active_fy: activeFy,
          months: BS_MONTHS,
          payroll_entries: mySlips,
          is_admin: false,
        }, 200, req)
      }

      const [staffRes, salProfRes, payRes, rentAgrRes, rentEntRes] = await Promise.all([
        env.DB.prepare("SELECT id, user_code, full_name, role, designation, phone, status, weekly_off_days FROM taskms_profiles WHERE org_id=? ORDER BY full_name").bind(orgId).all(),
        env.DB.prepare('SELECT * FROM taskms_salary_profiles WHERE org_id=?').bind(orgId).all(),
        env.DB.prepare('SELECT * FROM taskms_payroll_entries WHERE org_id=? AND fiscal_year_id=? ORDER BY month_no DESC, user_id').bind(orgId, fyId).all(),
        env.DB.prepare('SELECT * FROM taskms_rent_agreements WHERE org_id=? ORDER BY status, property_name').bind(orgId).all(),
        env.DB.prepare('SELECT * FROM taskms_rent_entries WHERE org_id=? AND fiscal_year_id=? ORDER BY month_no DESC, agreement_id').bind(orgId, fyId).all(),
      ])
      return json({
        fiscal_years: fyRows,
        active_fy: activeFy,
        months: BS_MONTHS,
        staff: staffRes.results || [],
        salary_profiles: salProfRes.results || [],
        payroll_entries: payRes.results || [],
        rent_agreements: rentAgrRes.results || [],
        rent_entries: rentEntRes.results || [],
        is_admin: true,
      }, 200, req)
    }
    case 'close_fiscal_year': {
      adminOnly()
      const orgId = profile.org_id || 'org-global-era'
      const fyId = String(body.fiscal_year_id || '')
      const fy = await env.DB.prepare('SELECT * FROM taskms_fiscal_years WHERE id=? AND org_id=?').bind(fyId, orgId).first<{ id: string; label: string; bs_start_year: number; start_date: string; end_date: string; status: string }>()
      if (!fy) throw new Error('Fiscal year not found')
      if (fy.status === 'Closed') throw new Error('Fiscal year is already closed')
      await env.DB.prepare("UPDATE taskms_fiscal_years SET status='Closed', closed_at=?, closed_by=? WHERE id=?").bind(ts, myId, fy.id).run()

      // Auto-open next fiscal year (e.g. 2083/84 -> 2084/85)
      const nextBs = Number(fy.bs_start_year) + 1
      const nextLabel = `${nextBs}/${String((nextBs + 1) % 100).padStart(2, '0')}`
      const nextAdYear = Number(String(fy.start_date).slice(0, 4)) + 1
      const existingNext = await env.DB.prepare('SELECT id FROM taskms_fiscal_years WHERE org_id=? AND label=?').bind(orgId, nextLabel).first<{ id: string }>()
      let nextFyId = existingNext?.id || crypto.randomUUID()
      if (!existingNext) {
        await env.DB.prepare(
          "INSERT INTO taskms_fiscal_years (id, org_id, label, bs_start_year, start_date, end_date, status, created_at) VALUES (?,?,?,?,?,?,'Open',?)"
        ).bind(nextFyId, orgId, nextLabel, nextBs, `${nextAdYear}-07-16`, `${nextAdYear + 1}-07-15`, ts).run()
      }
      // Apply annual increment % on active rent agreements
      const agrs = (await env.DB.prepare("SELECT id, monthly_rent, annual_increment_pct FROM taskms_rent_agreements WHERE org_id=? AND status='Active' AND annual_increment_pct > 0").bind(orgId).all<{ id: string; monthly_rent: number; annual_increment_pct: number }>()).results || []
      for (const a of agrs) {
        const nextRent = Math.round(Number(a.monthly_rent) * (1 + Number(a.annual_increment_pct) / 100))
        await env.DB.prepare('UPDATE taskms_rent_agreements SET monthly_rent=?, updated_at=? WHERE id=?').bind(nextRent, ts, a.id).run()
      }
      await addAudit(env, myId, 'FISCAL_YEAR_CLOSED', 'fiscal_year', fy.id, { closed: fy.label, opened: nextLabel })
      return json({ closed: fy.label, next_fiscal_year_id: nextFyId, next_label: nextLabel }, 200, req)
    }
    case 'save_salary_profile': {
      adminOnly()
      const orgId = profile.org_id || 'org-global-era'
      const userId = String(body.user_id || '')
      if (!userId) throw new Error('Staff user required')
      const basic = Math.max(0, Number(body.basic_salary) || 0)
      const allowance = Math.max(0, Number(body.allowance) || 0)
      const taxPct = Math.min(50, Math.max(0, Number(body.tax_percent) || 0))
      const account = safeText(body.payment_account, 120) || null
      await env.DB.prepare(
        `INSERT INTO taskms_salary_profiles (id, org_id, user_id, basic_salary, allowance, tax_percent, payment_account, updated_at)
         VALUES (?,?,?,?,?,?,?,?)
         ON CONFLICT(org_id, user_id) DO UPDATE SET basic_salary=excluded.basic_salary, allowance=excluded.allowance, tax_percent=excluded.tax_percent, payment_account=excluded.payment_account, updated_at=excluded.updated_at`
      ).bind(crypto.randomUUID(), orgId, userId, basic, allowance, taxPct, account, ts).run()
      return json({ success: true }, 200, req)
    }
    case 'generate_payroll_month': {
      adminOnly()
      const orgId = profile.org_id || 'org-global-era'
      const BS_MONTHS = ['Shrawan', 'Bhadra', 'Ashwin', 'Kartik', 'Mangsir', 'Poush', 'Magh', 'Falgun', 'Chaitra', 'Baisakh', 'Jestha', 'Ashadh']
      const fyId = String(body.fiscal_year_id || '')
      const monthNo = Math.min(12, Math.max(1, Number(body.month_no) || 1))
      const monthName = BS_MONTHS[monthNo - 1]
      const fy = await env.DB.prepare('SELECT * FROM taskms_fiscal_years WHERE id=? AND org_id=?').bind(fyId, orgId).first<{ id: string; start_date: string; status: string }>()
      if (!fy) throw new Error('Fiscal year not found')
      if (fy.status === 'Closed') throw new Error('This fiscal year is closed and locked')

      // Compute AD window for this Shrawan-based month (month 1 = July 16..Aug 15, etc.)
      const startAdYear = Number(String(fy.start_date).slice(0, 4))
      const winStart = new Date(Date.UTC(startAdYear, 6 + (monthNo - 1), 16))
      const winEnd = new Date(Date.UTC(startAdYear, 6 + monthNo, 15))
      const startStr = winStart.toISOString().slice(0, 10)
      const endStr = winEnd.toISOString().slice(0, 10)
      const todayStr = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Kathmandu' })
      const countEndStr = endStr > todayStr && startStr <= todayStr ? todayStr : endStr

      const orgRow = await env.DB.prepare('SELECT weekly_off_days FROM taskms_organizations WHERE id=?').bind(orgId).first<{ weekly_off_days: string | null }>()
      const defaultOff = String(orgRow?.weekly_off_days ?? '6')

      const [staffRes, salRes, attRes, lvRes, exRes] = await Promise.all([
        env.DB.prepare("SELECT id, weekly_off_days FROM taskms_profiles WHERE org_id=? AND status='Active'").bind(orgId).all<{ id: string; weekly_off_days: string | null }>(),
        env.DB.prepare('SELECT * FROM taskms_salary_profiles WHERE org_id=?').bind(orgId).all<{ user_id: string; basic_salary: number; allowance: number; tax_percent: number }>(),
        env.DB.prepare("SELECT user_id, work_date FROM taskms_attendance WHERE org_id=? AND work_date>=? AND work_date<=? AND status='Present'").bind(orgId, startStr, endStr).all<{ user_id: string; work_date: string }>(),
        env.DB.prepare("SELECT user_id, start_date, end_date FROM taskms_leave_requests WHERE org_id=? AND status='Approved' AND end_date>=? AND start_date<=?").bind(orgId, startStr, endStr).all<{ user_id: string; start_date: string; end_date: string }>(),
        env.DB.prepare('SELECT id, user_id, manual_deduction, bonus FROM taskms_payroll_entries WHERE fiscal_year_id=? AND month_no=?').bind(fyId, monthNo).all<{ id: string; user_id: string; manual_deduction: number; bonus: number }>(),
      ])

      const salMap = new Map((salRes.results || []).map((s) => [s.user_id, s]))
      const exMap = new Map((exRes.results || []).map((e) => [e.user_id, e]))
      const attMap = new Map<string, Set<string>>()
      for (const a of attRes.results || []) {
        if (!attMap.has(a.user_id)) attMap.set(a.user_id, new Set())
        attMap.get(a.user_id)!.add(a.work_date)
      }

      const stmts: D1PreparedStatement[] = []
      let count = 0
      for (const st of staffRes.results || []) {
        const sp = salMap.get(st.id)
        const basic = Number(sp?.basic_salary || 0)
        const allowance = Number(sp?.allowance || 0)
        const taxPct = Number(sp?.tax_percent || 0)
        const offSet = new Set((st.weekly_off_days ?? defaultOff).split(',').map((x) => Number(x.trim())).filter((n) => Number.isInteger(n)))

        let totalWorkDays = 0
        let elapsedWorkDays = 0
        let approvedLeaveDays = 0
        const myLeaves = (lvRes.results || []).filter((l) => l.user_id === st.id)
        for (let d = new Date(winStart); d <= winEnd; d.setUTCDate(d.getUTCDate() + 1)) {
          const day = d.getUTCDay()
          if (offSet.has(day)) continue
          totalWorkDays++
          const ds = d.toISOString().slice(0, 10)
          if (ds <= countEndStr) elapsedWorkDays++
          if (myLeaves.some((l) => ds >= l.start_date && ds <= l.end_date)) approvedLeaveDays++
        }
        const presentDays = attMap.get(st.id)?.size || 0
        const absentDays = startStr > todayStr ? 0 : Math.max(0, elapsedWorkDays - presentDays - approvedLeaveDays)
        const dailyRate = totalWorkDays > 0 ? basic / totalWorkDays : 0
        const absentDed = Math.round(absentDays * dailyRate)

        const existing = exMap.get(st.id)
        const manDed = Number(existing?.manual_deduction || 0)
        const bonus = Number(existing?.bonus || 0)
        const taxable = Math.max(0, basic + allowance + bonus - absentDed - manDed)
        const taxAmt = Math.round((taxable * taxPct) / 100)
        const net = Math.max(0, Math.round(taxable - taxAmt))

        if (existing) {
          stmts.push(
            env.DB.prepare(
              `UPDATE taskms_payroll_entries SET working_days=?, present_days=?, approved_leave_days=?, absent_days=?, basic_salary=?, allowance=?, absent_deduction=?, tax_amount=?, net_payable=?, updated_at=? WHERE id=?`
            ).bind(totalWorkDays, presentDays, approvedLeaveDays, absentDays, basic, allowance, absentDed, taxAmt, net, ts, existing.id)
          )
        } else {
          stmts.push(
            env.DB.prepare(
              `INSERT INTO taskms_payroll_entries (id, org_id, fiscal_year_id, user_id, month_no, month_name, working_days, present_days, approved_leave_days, absent_days, basic_salary, allowance, absent_deduction, manual_deduction, bonus, tax_amount, net_payable, paid_amount, status, created_at, updated_at)
               VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,0,0,?,?,0,'Pending',?,?)`
            ).bind(crypto.randomUUID(), orgId, fyId, st.id, monthNo, monthName, totalWorkDays, presentDays, approvedLeaveDays, absentDays, basic, allowance, absentDed, taxAmt, net, ts, ts)
          )
        }
        count++
      }
      if (stmts.length) await env.DB.batch(stmts)
      return json({ generated: count, month_name: monthName, window: { start: startStr, end: endStr } }, 200, req)
    }
    case 'update_payroll_entry': {
      adminOnly()
      const orgId = profile.org_id || 'org-global-era'
      const id = String(body.id || '')
      const row = await env.DB.prepare('SELECT * FROM taskms_payroll_entries WHERE id=? AND org_id=?').bind(id, orgId).first<Record<string, unknown>>()
      if (!row) throw new Error('Payroll entry not found')
      const fy = await env.DB.prepare('SELECT status FROM taskms_fiscal_years WHERE id=?').bind(row.fiscal_year_id).first<{ status: string }>()
      if (fy?.status === 'Closed') throw new Error('Closed fiscal year cannot be edited')
      const sal = await env.DB.prepare('SELECT tax_percent FROM taskms_salary_profiles WHERE org_id=? AND user_id=?').bind(orgId, row.user_id).first<{ tax_percent: number }>()
      const taxPct = Number(sal?.tax_percent || 0)

      const basic = Object.hasOwn(body, 'basic_salary') ? Math.max(0, Number(body.basic_salary) || 0) : Number(row.basic_salary || 0)
      const allowance = Object.hasOwn(body, 'allowance') ? Math.max(0, Number(body.allowance) || 0) : Number(row.allowance || 0)
      const absentDed = Object.hasOwn(body, 'absent_deduction') ? Math.max(0, Number(body.absent_deduction) || 0) : Number(row.absent_deduction || 0)
      const manDed = Object.hasOwn(body, 'manual_deduction') ? Math.max(0, Number(body.manual_deduction) || 0) : Number(row.manual_deduction || 0)
      const bonus = Object.hasOwn(body, 'bonus') ? Math.max(0, Number(body.bonus) || 0) : Number(row.bonus || 0)
      const taxable = Math.max(0, basic + allowance + bonus - absentDed - manDed)
      const taxAmt = Object.hasOwn(body, 'tax_amount') ? Math.max(0, Number(body.tax_amount) || 0) : Math.round((taxable * taxPct) / 100)
      const net = Math.max(0, Math.round(taxable - taxAmt))
      const paid = Object.hasOwn(body, 'paid_amount') ? Math.max(0, Number(body.paid_amount) || 0) : Number(row.paid_amount || 0)
      const status = body.status && ['Pending', 'Partial', 'Paid'].includes(String(body.status)) ? String(body.status) : (paid >= net && net > 0 ? 'Paid' : paid > 0 ? 'Partial' : 'Pending')

      await env.DB.prepare(
        `UPDATE taskms_payroll_entries SET basic_salary=?, allowance=?, absent_deduction=?, manual_deduction=?, deduction_note=?, bonus=?, bonus_note=?, tax_amount=?, net_payable=?, paid_amount=?, status=?, payment_method=?, paid_at=?, reference_note=?, updated_at=? WHERE id=?`
      ).bind(
        basic, allowance, absentDed, manDed,
        safeText(body.deduction_note ?? row.deduction_note ?? '', 250) || null,
        bonus,
        safeText(body.bonus_note ?? row.bonus_note ?? '', 250) || null,
        taxAmt, net, paid, status,
        safeText(body.payment_method ?? row.payment_method ?? '', 40) || null,
        status === 'Paid' ? (row.paid_at || ts) : (status === 'Partial' ? (row.paid_at || ts) : null),
        safeText(body.reference_note ?? row.reference_note ?? '', 250) || null,
        ts, id
      ).run()
      // Auto-send Aakash SMS when salary transitions to Paid
      if (status === 'Paid' && String(row.status) !== 'Paid') {
        try {
          const staffRow = await env.DB.prepare('SELECT full_name, phone FROM taskms_profiles WHERE id=?').bind(row.user_id).first<{ full_name: string; phone: string | null }>()
          if (staffRow?.phone && normalizeNepalPhone(staffRow.phone)) {
            await sendAakashSms(env, orgId, staffRow.phone, `Global Era TaskMS: Dear ${staffRow.full_name}, your salary for ${row.month_name} (NPR ${Math.round(paid)}) has been marked PAID. Check My Payslips.`, 'salary_paid', myId)
          }
        } catch { /* non-blocking SMS */ }
      }
      return json({ success: true, net_payable: net, status }, 200, req)
    }
    case 'send_rent_reminder': {
      adminOnly()
      const orgId = profile.org_id || 'org-global-era'
      const rentId = String(body.rent_entry_id || '')
      const rentRow = await env.DB.prepare('SELECT * FROM taskms_rent_entries WHERE id=? AND org_id=?').bind(rentId, orgId).first<{ month_name: string; total_payable: number; paid_amount: number; agreement_id: string }>()
      if (!rentRow) throw new Error('Rent entry not found')
      const agr = await env.DB.prepare('SELECT property_name, landlord_name, landlord_phone FROM taskms_rent_agreements WHERE id=?').bind(rentRow.agreement_id).first<{ property_name: string; landlord_name: string | null; landlord_phone: string | null }>()
      const targetPhone = safeText(body.phone || profile.phone || agr?.landlord_phone || '', 25)
      if (!normalizeNepalPhone(targetPhone)) throw new Error('Add a valid 10-digit Nepal mobile number first')
      const due = Math.max(0, Math.round(Number(rentRow.total_payable) - Number(rentRow.paid_amount)))
      const msg = `Global Era TaskMS Rent Reminder: ${agr?.property_name || 'Property'} (${rentRow.month_name}) — NPR ${due} due.`
      const res = await sendAakashSms(env, orgId, targetPhone, msg, 'rent_reminder', myId)
      return json({ ...res, message: msg }, 200, req)
    }
    case 'save_rent_agreement': {
      adminOnly()
      const orgId = profile.org_id || 'org-global-era'
      const propertyName = safeText(body.property_name, 140)
      if (propertyName.length < 2) throw new Error('Property name is required')
      const monthlyRent = Math.max(0, Number(body.monthly_rent) || 0)
      const deposit = Math.max(0, Number(body.deposit_amount) || 0)
      const tdsPct = Math.min(30, Math.max(0, Number(body.tds_percent ?? 10)))
      const incPct = Math.min(50, Math.max(0, Number(body.annual_increment_pct) || 0))
      const dueDay = Math.min(30, Math.max(1, Number(body.due_day) || 5))
      const status = body.status === 'Inactive' ? 'Inactive' : 'Active'
      const id = String(body.id || '')
      if (id) {
        await env.DB.prepare(
          'UPDATE taskms_rent_agreements SET property_name=?, landlord_name=?, landlord_phone=?, monthly_rent=?, deposit_amount=?, tds_percent=?, annual_increment_pct=?, due_day=?, status=?, updated_at=? WHERE id=? AND org_id=?'
        ).bind(propertyName, safeText(body.landlord_name, 120) || null, safeText(body.landlord_phone, 30) || null, monthlyRent, deposit, tdsPct, incPct, dueDay, status, ts, id, orgId).run()
        return json({ id }, 200, req)
      }
      const newId = crypto.randomUUID()
      await env.DB.prepare(
        'INSERT INTO taskms_rent_agreements (id, org_id, unit_id, property_name, landlord_name, landlord_phone, monthly_rent, deposit_amount, tds_percent, annual_increment_pct, due_day, status, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)'
      ).bind(newId, orgId, body.unit_id || null, propertyName, safeText(body.landlord_name, 120) || null, safeText(body.landlord_phone, 30) || null, monthlyRent, deposit, tdsPct, incPct, dueDay, status, ts, ts).run()
      return json({ id: newId }, 200, req)
    }
    case 'generate_rent_month': {
      adminOnly()
      const orgId = profile.org_id || 'org-global-era'
      const BS_MONTHS = ['Shrawan', 'Bhadra', 'Ashwin', 'Kartik', 'Mangsir', 'Poush', 'Magh', 'Falgun', 'Chaitra', 'Baisakh', 'Jestha', 'Ashadh']
      const fyId = String(body.fiscal_year_id || '')
      const monthNo = Math.min(12, Math.max(1, Number(body.month_no) || 1))
      const monthName = BS_MONTHS[monthNo - 1]
      const fy = await env.DB.prepare('SELECT status FROM taskms_fiscal_years WHERE id=? AND org_id=?').bind(fyId, orgId).first<{ status: string }>()
      if (!fy) throw new Error('Fiscal year not found')
      if (fy.status === 'Closed') throw new Error('This fiscal year is closed and locked')
      const agrs = (await env.DB.prepare("SELECT * FROM taskms_rent_agreements WHERE org_id=? AND status='Active'").bind(orgId).all<{ id: string; monthly_rent: number; tds_percent: number }>()).results || []
      let created = 0
      for (const a of agrs) {
        const exists = await env.DB.prepare('SELECT id FROM taskms_rent_entries WHERE fiscal_year_id=? AND agreement_id=? AND month_no=?').bind(fyId, a.id, monthNo).first()
        if (exists) continue
        const rentAmt = Number(a.monthly_rent || 0)
        const tdsAmt = Math.round((rentAmt * Number(a.tds_percent || 0)) / 100)
        const total = Math.max(0, rentAmt)
        await env.DB.prepare(
          `INSERT INTO taskms_rent_entries (id, org_id, fiscal_year_id, agreement_id, month_no, month_name, rent_amount, tds_amount, electricity_amount, water_amount, internet_amount, other_amount, total_payable, paid_amount, status, created_at, updated_at)
           VALUES (?,?,?,?,?,?,?,?,0,0,0,0,?,0,'Pending',?,?)`
        ).bind(crypto.randomUUID(), orgId, fyId, a.id, monthNo, monthName, rentAmt, tdsAmt, total, ts, ts).run()
        created++
      }
      return json({ created, month_name: monthName }, 200, req)
    }
    case 'update_rent_entry': {
      adminOnly()
      const orgId = profile.org_id || 'org-global-era'
      const id = String(body.id || '')
      const row = await env.DB.prepare('SELECT * FROM taskms_rent_entries WHERE id=? AND org_id=?').bind(id, orgId).first<Record<string, unknown>>()
      if (!row) throw new Error('Rent entry not found')
      const fy = await env.DB.prepare('SELECT status FROM taskms_fiscal_years WHERE id=?').bind(row.fiscal_year_id).first<{ status: string }>()
      if (fy?.status === 'Closed') throw new Error('Closed fiscal year cannot be edited')
      const rentAmt = Object.hasOwn(body, 'rent_amount') ? Math.max(0, Number(body.rent_amount) || 0) : Number(row.rent_amount || 0)
      const tdsAmt = Object.hasOwn(body, 'tds_amount') ? Math.max(0, Number(body.tds_amount) || 0) : Number(row.tds_amount || 0)
      const elec = Object.hasOwn(body, 'electricity_amount') ? Math.max(0, Number(body.electricity_amount) || 0) : Number(row.electricity_amount || 0)
      const water = Object.hasOwn(body, 'water_amount') ? Math.max(0, Number(body.water_amount) || 0) : Number(row.water_amount || 0)
      const internet = Object.hasOwn(body, 'internet_amount') ? Math.max(0, Number(body.internet_amount) || 0) : Number(row.internet_amount || 0)
      const other = Object.hasOwn(body, 'other_amount') ? Math.max(0, Number(body.other_amount) || 0) : Number(row.other_amount || 0)
      const total = Math.round(rentAmt + elec + water + internet + other)
      const paid = Object.hasOwn(body, 'paid_amount') ? Math.max(0, Number(body.paid_amount) || 0) : Number(row.paid_amount || 0)
      const status = body.status && ['Pending', 'Partial', 'Paid'].includes(String(body.status)) ? String(body.status) : (paid >= total && total > 0 ? 'Paid' : paid > 0 ? 'Partial' : 'Pending')

      await env.DB.prepare(
        `UPDATE taskms_rent_entries SET rent_amount=?, tds_amount=?, electricity_amount=?, water_amount=?, internet_amount=?, other_amount=?, other_note=?, total_payable=?, paid_amount=?, status=?, payment_method=?, paid_at=?, reference_note=?, updated_at=? WHERE id=?`
      ).bind(
        rentAmt, tdsAmt, elec, water, internet, other,
        safeText(body.other_note ?? row.other_note ?? '', 200) || null,
        total, paid, status,
        safeText(body.payment_method ?? row.payment_method ?? '', 40) || null,
        status === 'Paid' || status === 'Partial' ? (row.paid_at || ts) : null,
        safeText(body.reference_note ?? row.reference_note ?? '', 250) || null,
        ts, id
      ).run()
      return json({ success: true, total_payable: total, status }, 200, req)
    }

    // ========== TRELLO-STYLE FEATURES (LABELS, COVERS, ARCHIVE, WATCH, TEMPLATES) ==========
    case 'trello_meta': {
      const orgId = profile.org_id || 'org-global-era'
      let labels = (await env.DB.prepare('SELECT id, name, color FROM taskms_task_labels WHERE org_id=? ORDER BY name').bind(orgId).all()).results || []
      if (!labels.length) {
        const defaults = [
          { name: 'Caregiver', color: '#059669' },
          { name: 'Silai', color: '#7c3aed' },
          { name: 'Parlour', color: '#db2777' },
          { name: 'CTEVT', color: '#d97706' },
        ]
        for (const d of defaults) {
          await env.DB.prepare('INSERT OR IGNORE INTO taskms_task_labels (id, org_id, name, color, created_at) VALUES (?,?,?,?,?)')
            .bind(crypto.randomUUID(), orgId, d.name, d.color, ts).run()
        }
        labels = (await env.DB.prepare('SELECT id, name, color FROM taskms_task_labels WHERE org_id=? ORDER BY name').bind(orgId).all()).results || []
      }
      const [tplRes, watchRes] = await Promise.all([
        env.DB.prepare('SELECT id, unit_id, name, title, description, priority, estimated_minutes, checklist_json, cover_value, labels_json, created_at FROM taskms_task_templates WHERE org_id=? ORDER BY created_at DESC LIMIT 60').bind(orgId).all(),
        env.DB.prepare('SELECT task_id FROM taskms_task_watchers WHERE user_id=?').bind(myId).all<{ task_id: string }>(),
      ])
      return json({
        labels,
        templates: tplRes.results || [],
        watched_task_ids: (watchRes.results || []).map((w) => w.task_id),
      }, 200, req)
    }
    case 'save_task_label': {
      managerOnly()
      const orgId = profile.org_id || 'org-global-era'
      const name = safeText(body.name, 40)
      if (name.length < 2) throw new Error('Label name required')
      const color = /^#[0-9a-fA-F]{6}$/.test(String(body.color || '')) ? String(body.color) : '#2563eb'
      const id = crypto.randomUUID()
      await env.DB.prepare(
        'INSERT INTO taskms_task_labels (id, org_id, name, color, created_at) VALUES (?,?,?,?,?) ON CONFLICT(org_id, name) DO UPDATE SET color=excluded.color'
      ).bind(id, orgId, name, color, ts).run()
      return json({ success: true, id, name, color }, 200, req)
    }
    case 'update_task_meta': {
      const t = await task()
      const isSelfOwner = profile.role === 'staff' && t.created_by === myId
      if (profile.role === 'staff' && !isSelfOwner) throw new Error('Only Admin/Manager or Self Task owner can update card metadata')
      const sets: string[] = []
      const params: unknown[] = []
      if (Object.hasOwn(body, 'archived')) {
        sets.push('archived_at=?')
        params.push(body.archived ? ts : null)
      }
      if (Object.hasOwn(body, 'cover_value')) {
        const cv = safeText(body.cover_value, 600)
        if (cv && !cv.startsWith('#') && !cv.startsWith('linear-gradient(') && !isSafeUrl(cv)) {
          throw new Error('Invalid cover value')
        }
        sets.push('cover_value=?')
        params.push(cv || null)
      }
      if (Object.hasOwn(body, 'labels_json')) {
        const raw = typeof body.labels_json === 'string' ? body.labels_json : JSON.stringify(Array.isArray(body.labels_json) ? body.labels_json : [])
        sets.push('labels_json=?')
        params.push(raw.slice(0, 2000))
      }
      if (sets.length) {
        sets.push('updated_at=?')
        params.push(ts, t.id)
        await env.DB.prepare(`UPDATE taskms_tasks SET ${sets.join(', ')} WHERE id=?`).bind(...params).run()
        if (Object.hasOwn(body, 'archived')) {
          await addTimeline(env, t.id, myId, body.archived ? 'Archived' : 'Restored', body.archived ? 'Task archived' : 'Task restored from archive')
        }
      }
      return json({ success: true }, 200, req)
    }
    case 'toggle_task_watch': {
      const t = await task()
      const exists = await env.DB.prepare('SELECT 1 AS ok FROM taskms_task_watchers WHERE task_id=? AND user_id=?').bind(t.id, myId).first()
      if (exists) {
        await env.DB.prepare('DELETE FROM taskms_task_watchers WHERE task_id=? AND user_id=?').bind(t.id, myId).run()
        return json({ watching: false }, 200, req)
      }
      await env.DB.prepare('INSERT INTO taskms_task_watchers (task_id, user_id, created_at) VALUES (?,?,?)').bind(t.id, myId, ts).run()
      return json({ watching: true }, 200, req)
    }
    case 'save_task_template': {
      const orgId = profile.org_id || 'org-global-era'
      const t = await task()
      const tplName = safeText(body.name || t.title, 120)
      if (tplName.length < 2) throw new Error('Template name required')
      const clRes = await env.DB.prepare('SELECT label FROM taskms_task_checklist WHERE task_id=? ORDER BY sort_order').bind(t.id).all<{ label: string }>()
      const clJson = JSON.stringify((clRes.results || []).map((c) => c.label))
      const id = crypto.randomUUID()
      await env.DB.prepare(
        'INSERT INTO taskms_task_templates (id, org_id, unit_id, name, title, description, priority, estimated_minutes, checklist_json, cover_value, labels_json, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)'
      ).bind(id, orgId, t.unit_id, tplName, t.title, t.description || null, t.priority || 'Normal', t.estimated_minutes || 60, clJson, t.cover_value || null, t.labels_json || null, myId, ts).run()
      return json({ id, name: tplName }, 200, req)
    }
    case 'create_from_template': {
      const orgId = profile.org_id || 'org-global-era'
      const tplId = String(body.template_id || '')
      const tpl = await env.DB.prepare('SELECT * FROM taskms_task_templates WHERE id=? AND org_id=?').bind(tplId, orgId).first<Record<string, unknown>>()
      if (!tpl) throw new Error('Template not found')
      const unitId = await mustUnit(body.unit_id || tpl.unit_id)
      const taskId = crypto.randomUUID()
      const taskNo = await nextCode(env, 'task_no', 'TSK')
      await env.DB.prepare(
        `INSERT INTO taskms_tasks (id, org_id, unit_id, task_no, title, description, priority, status, progress, estimated_minutes, cover_value, labels_json, created_by, supervisor_id, client_request_id, created_at, updated_at)
         VALUES (?,?,?,?,?,?,?,'Assigned',0,?,?,?,?,?,?,?,?)`
      ).bind(
        taskId, orgId, unitId, taskNo,
        safeText(body.title || tpl.title, 220),
        tpl.description || null,
        String(tpl.priority || 'Normal'),
        Number(tpl.estimated_minutes || 60),
        tpl.cover_value || null,
        tpl.labels_json || null,
        myId, myId, crypto.randomUUID(), ts, ts
      ).run()
      await env.DB.prepare('INSERT INTO taskms_task_assignees (id, task_id, user_id, assigned_by, progress, assigned_at) VALUES (?,?,?,?,0,?)')
        .bind(crypto.randomUUID(), taskId, myId, myId, ts).run()
      let items: string[] = []
      try { items = JSON.parse(String(tpl.checklist_json || '[]')) } catch { items = [] }
      for (let idx = 0; idx < items.length; idx++) {
        await env.DB.prepare('INSERT INTO taskms_task_checklist (id, task_id, label, is_done, sort_order, created_by, created_at) VALUES (?,?,?,0,?,?,?)')
          .bind(crypto.randomUUID(), taskId, safeText(items[idx], 220), idx, myId, ts).run()
      }
      await addTimeline(env, taskId, myId, 'Created from Template', `Template: ${tpl.name}`)
      return json({ task: { id: taskId, task_no: taskNo } }, 200, req)
    }

    // ========== DOCUMENT DRIVE (NESTED FOLDERS + R2 FILES + SUPER PERMISSIONS) ==========
    case 'drive_list': {
      const orgId = profile.org_id || 'org-global-era'
      const cnt = await env.DB.prepare('SELECT COUNT(*) AS c FROM taskms_drive_folders WHERE org_id=?').bind(orgId).first<{ c: number }>()
      if ((cnt?.c ?? 0) === 0) {
        const defaults = [
          { name: 'CTEVT (4208)', color: '#d97706', visibility: 'manager' },
          { name: 'Caregiver Training', color: '#059669', visibility: 'team_upload' },
          { name: 'Silai & Parlour', color: '#db2777', visibility: 'team_upload' },
          { name: 'Admin & Legal', color: '#142b4c', visibility: 'admin' },
          { name: 'HR & Staff', color: '#4f46e5', visibility: 'admin' },
        ]
        for (const d of defaults) {
          await env.DB.prepare(
            'INSERT INTO taskms_drive_folders (id, org_id, parent_id, name, color, visibility, is_starred, created_by, created_at, updated_at) VALUES (?,?,NULL,?,?,?,0,?,?,?)'
          ).bind(crypto.randomUUID(), orgId, d.name, d.color, d.visibility, myId, ts, ts).run()
        }
      }
      const myPersonalId = await ensurePersonalDriveFolder(env, orgId, myId, profile.full_name, String(profile.user_code || ''), ts)
      const canSeeFolder = (f: Record<string, unknown>) => {
        const v = String(f.visibility || 'team_view')
        if (profile.role === 'admin') return true
        if (v === 'personal') return String(f.created_by) === myId
        if (profile.role === 'manager') return v !== 'admin'
        return v === 'team_view' || v === 'team_upload'
      }
      const [fRes, fiRes] = await Promise.all([
        env.DB.prepare('SELECT * FROM taskms_drive_folders WHERE org_id=? ORDER BY is_starred DESC, name').bind(orgId).all<Record<string, unknown>>(),
        env.DB.prepare('SELECT * FROM taskms_drive_files WHERE org_id=? ORDER BY is_starred DESC, created_at DESC LIMIT 500').bind(orgId).all<Record<string, unknown>>(),
      ])
      const allFolders = (fRes.results || []).filter(canSeeFolder)
      const visibleFolderIds = new Set(allFolders.map((f) => String(f.id)))
      const allFiles = (fiRes.results || []).filter((fi) => {
        if (!fi.folder_id) return true
        return visibleFolderIds.has(String(fi.folder_id))
      })
      return json({ folders: allFolders, files: allFiles, my_personal_folder_id: myPersonalId }, 200, req)
    }
    case 'drive_create_folder': {
      const orgId = profile.org_id || 'org-global-era'
      const name = safeText(body.name, 100)
      if (name.length < 2) throw new Error('Folder name is required')
      const parentId = body.parent_id ? String(body.parent_id) : null
      let rawVis = String(body.visibility || 'team_view')
      if (parentId) {
        const parent = await env.DB.prepare('SELECT id, visibility, created_by FROM taskms_drive_folders WHERE id=? AND org_id=?').bind(parentId, orgId).first<{ id: string; visibility: string; created_by: string | null }>()
        if (!parent) throw new Error('Parent folder not found')
        const isOwnPersonalParent = parent.visibility === 'personal' && String(parent.created_by) === myId
        if (profile.role === 'staff') {
          if (!isOwnPersonalParent) throw new Error('Staff can only create folders inside My Drive')
          rawVis = 'personal'
        } else {
          if (profile.role !== 'admin' && parent.visibility === 'admin') throw new Error('Access denied to Admin-Only folder')
          if (isOwnPersonalParent) rawVis = 'personal'
        }
      } else if (profile.role === 'staff') {
        throw new Error('Staff can only create folders inside My Drive')
      }
      const visibility = ['admin', 'manager', 'team_view', 'team_upload', 'personal'].includes(rawVis) ? rawVis : 'team_view'
      if (profile.role !== 'admin' && visibility === 'admin') throw new Error('Only Admin can create Admin-Only folders')
      const color = /^#[0-9a-fA-F]{6}$/.test(String(body.color || '')) ? String(body.color) : '#2563eb'
      const id = crypto.randomUUID()
      await env.DB.prepare(
        'INSERT INTO taskms_drive_folders (id, org_id, parent_id, name, color, visibility, is_starred, created_by, created_at, updated_at) VALUES (?,?,?,?,?,?,0,?,?,?)'
      ).bind(id, orgId, parentId, name, color, visibility, myId, ts, ts).run()
      return json({ id, name }, 200, req)
    }
    case 'drive_update_folder': {
      const orgId = profile.org_id || 'org-global-era'
      const id = String(body.id || '')
      const cur = await env.DB.prepare('SELECT * FROM taskms_drive_folders WHERE id=? AND org_id=?').bind(id, orgId).first<Record<string, unknown>>()
      if (!cur) throw new Error('Folder not found')
      const isOwnPersonal = String(cur.visibility) === 'personal' && String(cur.created_by) === myId
      if (profile.role === 'staff' && !isOwnPersonal) throw new Error('You can only edit folders inside My Drive')
      if (profile.role !== 'admin' && cur.visibility === 'admin') throw new Error('Admin-Only folder')
      const sets: string[] = []
      const params: unknown[] = []
      if (Object.hasOwn(body, 'name')) { sets.push('name=?'); params.push(safeText(body.name, 100) || cur.name) }
      if (Object.hasOwn(body, 'color') && /^#[0-9a-fA-F]{6}$/.test(String(body.color))) { sets.push('color=?'); params.push(String(body.color)) }
      if (Object.hasOwn(body, 'visibility')) {
        const v = String(body.visibility)
        if (!['admin', 'manager', 'team_view', 'team_upload'].includes(v)) throw new Error('Invalid visibility')
        if (profile.role !== 'admin' && v === 'admin') throw new Error('Only Admin can set Admin-Only')
        sets.push('visibility=?'); params.push(v)
      }
      if (Object.hasOwn(body, 'parent_id')) {
        const pid = body.parent_id ? String(body.parent_id) : null
        if (pid === id) throw new Error('Cannot move folder inside itself')
        sets.push('parent_id=?'); params.push(pid)
      }
      if (Object.hasOwn(body, 'is_starred')) { sets.push('is_starred=?'); params.push(body.is_starred ? 1 : 0) }
      if (Object.hasOwn(body, 'archived')) { sets.push('archived_at=?'); params.push(body.archived ? ts : null) }
      if (sets.length) {
        sets.push('updated_at=?'); params.push(ts, id)
        await env.DB.prepare(`UPDATE taskms_drive_folders SET ${sets.join(', ')} WHERE id=?`).bind(...params).run()
      }
      return json({ success: true }, 200, req)
    }
    case 'drive_add_file': {
      const orgId = profile.org_id || 'org-global-era'
      const folderId = body.folder_id ? String(body.folder_id) : null
      if (folderId) {
        const f = await env.DB.prepare('SELECT id, visibility, created_by FROM taskms_drive_folders WHERE id=? AND org_id=?').bind(folderId, orgId).first<{ id: string; visibility: string; created_by: string | null }>()
        if (!f) throw new Error('Folder not found')
        const isOwnPersonal = f.visibility === 'personal' && String(f.created_by) === myId
        if (f.visibility === 'personal' && !isOwnPersonal && profile.role !== 'admin') throw new Error('Access denied to private personal folder')
        if (profile.role === 'staff' && f.visibility !== 'team_upload' && !isOwnPersonal) throw new Error('This folder is view-only for staff')
        if (profile.role === 'manager' && f.visibility === 'admin') throw new Error('Access denied to Admin-Only folder')
      } else if (profile.role === 'staff') {
        throw new Error('Staff must upload inside a Team Upload folder')
      }
      const fileUrl = safeText(body.file_url, 1000)
      if (!fileUrl || !isSafeUrl(fileUrl)) throw new Error('Valid uploaded file URL required')
      const sizeBytes = Math.max(0, Number(body.size_bytes) || 0)
      const orgSto = await env.DB.prepare('SELECT max_storage_mb, max_file_size_mb FROM taskms_organizations WHERE id=?').bind(orgId).first<{ max_storage_mb: number; max_file_size_mb: number }>()
      if (orgSto && Number(profile.is_super_admin) !== 1) {
        const maxFileMb = orgSto.max_file_size_mb ?? 10
        if (sizeBytes > maxFileMb * 1024 * 1024) {
          throw new Error(`File too large (max ${maxFileMb} MB per file). Contact Super Admin to increase limit.`)
        }
        const usedRow = await env.DB.prepare('SELECT COALESCE(SUM(size_bytes), 0) as s FROM taskms_drive_files WHERE org_id=? AND deleted_at IS NULL').bind(orgId).first<{ s: number }>()
        const maxStoMb = orgSto.max_storage_mb ?? 100
        if ((usedRow?.s ?? 0) + sizeBytes > maxStoMb * 1024 * 1024) {
          throw new Error(`Storage limit reached (${Math.round((usedRow?.s ?? 0) / 1048576)}/${maxStoMb} MB). Contact Super Admin to upgrade.`)
        }
      }
      const id = crypto.randomUUID()
      await env.DB.prepare(
        'INSERT INTO taskms_drive_files (id, org_id, folder_id, name, file_url, mime_type, size_bytes, notes, is_starred, uploaded_by, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,0,?,?,?)'
      ).bind(
        id, orgId, folderId,
        safeText(body.name, 200) || 'Document',
        fileUrl,
        safeText(body.mime_type, 100) || null,
        sizeBytes,
        safeText(body.notes, 500) || null,
        myId, ts, ts
      ).run()
      return json({ id }, 200, req)
    }
    case 'drive_update_file': {
      const orgId = profile.org_id || 'org-global-era'
      const id = String(body.id || '')
      const cur = await env.DB.prepare('SELECT * FROM taskms_drive_files WHERE id=? AND org_id=?').bind(id, orgId).first<Record<string, unknown>>()
      if (!cur) throw new Error('File not found')
      const isOwner = String(cur.uploaded_by) === myId
      if (profile.role === 'staff' && !isOwner) throw new Error('You can only manage files you uploaded')
      const sets: string[] = []
      const params: unknown[] = []
      if (Object.hasOwn(body, 'name')) { sets.push('name=?'); params.push(safeText(body.name, 200) || cur.name) }
      if (Object.hasOwn(body, 'notes')) { sets.push('notes=?'); params.push(safeText(body.notes, 500) || null) }
      if (Object.hasOwn(body, 'folder_id')) { sets.push('folder_id=?'); params.push(body.folder_id ? String(body.folder_id) : null) }
      if (Object.hasOwn(body, 'is_starred')) { sets.push('is_starred=?'); params.push(body.is_starred ? 1 : 0) }
      if (Object.hasOwn(body, 'archived')) { sets.push('archived_at=?'); params.push(body.archived ? ts : null) }
      if (sets.length) {
        sets.push('updated_at=?'); params.push(ts, id)
        await env.DB.prepare(`UPDATE taskms_drive_files SET ${sets.join(', ')} WHERE id=?`).bind(...params).run()
      }
      return json({ success: true }, 200, req)
    }
    case 'drive_delete_permanent': {
      const orgId = profile.org_id || 'org-global-era'
      const kind = String(body.kind || 'file')
      const id = String(body.id || '')
      if (kind === 'folder') {
        managerOnly()
        const cur = await env.DB.prepare('SELECT id, visibility, archived_at FROM taskms_drive_folders WHERE id=? AND org_id=?').bind(id, orgId).first<{ id: string; visibility: string; archived_at: string | null }>()
        if (!cur) throw new Error('Folder not found')
        if (profile.role !== 'admin' && cur.visibility === 'admin') throw new Error('Admin-Only folder')
        if (!cur.archived_at) throw new Error('Move folder to Trash before permanent delete')
        await env.DB.batch([
          env.DB.prepare('UPDATE taskms_drive_folders SET parent_id=NULL WHERE parent_id=? AND org_id=?').bind(id, orgId),
          env.DB.prepare('UPDATE taskms_drive_files SET folder_id=NULL WHERE folder_id=? AND org_id=?').bind(id, orgId),
          env.DB.prepare('DELETE FROM taskms_drive_folders WHERE id=? AND org_id=?').bind(id, orgId),
        ])
        return json({ success: true, deleted: 'folder' }, 200, req)
      }
      const cur = await env.DB.prepare('SELECT id, file_url, uploaded_by, archived_at FROM taskms_drive_files WHERE id=? AND org_id=?').bind(id, orgId).first<{ id: string; file_url: string; uploaded_by: string | null; archived_at: string | null }>()
      if (!cur) throw new Error('File not found')
      if (profile.role === 'staff' && String(cur.uploaded_by) !== myId) throw new Error('You can only delete files you uploaded')
      if (!cur.archived_at) throw new Error('Move file to Trash before permanent delete')
      await env.DB.prepare('DELETE FROM taskms_drive_files WHERE id=? AND org_id=?').bind(id, orgId).run()
      // Best-effort cleanup in R2 bucket
      if (cur.file_url && cur.file_url.includes('/api/files/')) {
        const key = decodeURIComponent(cur.file_url.split('/api/files/')[1] || '').split('?')[0]
        if (key) { try { await env.FILES.delete(key) } catch { /* ignore */ } }
      }
      return json({ success: true, deleted: 'file' }, 200, req)
    }
    case 'drive_empty_trash': {
      adminOnly()
      const orgId = profile.org_id || 'org-global-era'
      const trashedFiles = (await env.DB.prepare('SELECT id, file_url FROM taskms_drive_files WHERE org_id=? AND archived_at IS NOT NULL').bind(orgId).all<{ id: string; file_url: string }>()).results || []
      await env.DB.batch([
        env.DB.prepare('DELETE FROM taskms_drive_files WHERE org_id=? AND archived_at IS NOT NULL').bind(orgId),
        env.DB.prepare('DELETE FROM taskms_drive_folders WHERE org_id=? AND archived_at IS NOT NULL').bind(orgId),
      ])
      for (const f of trashedFiles) {
        if (f.file_url && f.file_url.includes('/api/files/')) {
          const key = decodeURIComponent(f.file_url.split('/api/files/')[1] || '').split('?')[0]
          if (key) { try { await env.FILES.delete(key) } catch { /* ignore */ } }
        }
      }
      return json({ success: true, deleted_files: trashedFiles.length }, 200, req)
    }

    // ========== PERSONAL NOTES, STICKY NOTES & VOICE NOTES ==========
    case 'notes_list': {
      const orgId = profile.org_id || 'org-global-era'
      const rows = (await env.DB.prepare(
        'SELECT * FROM taskms_personal_notes WHERE org_id=? AND user_id=? ORDER BY is_pinned DESC, updated_at DESC LIMIT 300'
      ).bind(orgId, myId).all()).results || []
      return json({ notes: rows }, 200, req)
    }
    case 'notes_create': {
      const orgId = profile.org_id || 'org-global-era'
      const kind = ['note', 'sticky', 'voice'].includes(String(body.kind)) ? String(body.kind) : 'note'
      const title = safeText(body.title, 200) || (kind === 'sticky' ? 'Sticky Note' : kind === 'voice' ? 'Voice Memo' : 'Untitled Note')
      const audioUrl = safeText(body.audio_url, 1000) || null
      if (audioUrl && !isSafeUrl(audioUrl)) throw new Error('Invalid audio URL')
      const id = crypto.randomUUID()
      await env.DB.prepare(
        'INSERT INTO taskms_personal_notes (id, org_id, user_id, kind, title, body, tag, color, audio_url, audio_seconds, transcript, is_pinned, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,0,?,?)'
      ).bind(
        id, orgId, myId, kind, title,
        safeText(body.body, 8000) || null,
        safeText(body.tag, 40) || (kind === 'voice' ? 'Voice' : 'Personal'),
        safeText(body.color, 30) || '#fef9c3',
        audioUrl,
        Math.max(0, Math.round(Number(body.audio_seconds) || 0)),
        safeText(body.transcript, 4000) || null,
        ts, ts
      ).run()
      return json({ id }, 200, req)
    }
    case 'notes_update': {
      const orgId = profile.org_id || 'org-global-era'
      const id = String(body.id || '')
      const cur = await env.DB.prepare('SELECT id FROM taskms_personal_notes WHERE id=? AND org_id=? AND user_id=?').bind(id, orgId, myId).first()
      if (!cur) throw new Error('Note not found')
      const sets: string[] = []
      const params: unknown[] = []
      if (Object.hasOwn(body, 'title')) { sets.push('title=?'); params.push(safeText(body.title, 200) || 'Untitled Note') }
      if (Object.hasOwn(body, 'body')) { sets.push('body=?'); params.push(safeText(body.body, 8000) || null) }
      if (Object.hasOwn(body, 'tag')) { sets.push('tag=?'); params.push(safeText(body.tag, 40) || 'Personal') }
      if (Object.hasOwn(body, 'color')) { sets.push('color=?'); params.push(safeText(body.color, 30) || '#fef9c3') }
      if (Object.hasOwn(body, 'transcript')) { sets.push('transcript=?'); params.push(safeText(body.transcript, 4000) || null) }
      if (Object.hasOwn(body, 'is_pinned')) { sets.push('is_pinned=?'); params.push(body.is_pinned ? 1 : 0) }
      if (Object.hasOwn(body, 'archived')) { sets.push('archived_at=?'); params.push(body.archived ? ts : null) }
      if (sets.length) {
        sets.push('updated_at=?'); params.push(ts, id)
        await env.DB.prepare(`UPDATE taskms_personal_notes SET ${sets.join(', ')} WHERE id=?`).bind(...params).run()
      }
      return json({ success: true }, 200, req)
    }
    case 'notes_delete': {
      const orgId = profile.org_id || 'org-global-era'
      const id = String(body.id || '')
      const cur = await env.DB.prepare('SELECT audio_url FROM taskms_personal_notes WHERE id=? AND org_id=? AND user_id=?').bind(id, orgId, myId).first<{ audio_url: string | null }>()
      if (!cur) throw new Error('Note not found')
      await env.DB.prepare('DELETE FROM taskms_personal_notes WHERE id=? AND org_id=? AND user_id=?').bind(id, orgId, myId).run()
      if (cur.audio_url && cur.audio_url.includes('/api/files/')) {
        const key = decodeURIComponent(cur.audio_url.split('/api/files/')[1] || '').split('?')[0]
        if (key) { try { await env.FILES.delete(key) } catch { /* ignore */ } }
      }
      return json({ success: true }, 200, req)
    }
    case 'notes_share_to_chat': {
      const orgId = profile.org_id || 'org-global-era'
      const id = String(body.id || '')
      const note = await env.DB.prepare('SELECT * FROM taskms_personal_notes WHERE id=? AND org_id=? AND user_id=?').bind(id, orgId, myId).first<Record<string, unknown>>()
      if (!note) throw new Error('Note not found')
      const unitId = await mustUnit(body.unit_id)
      const recipientId = body.recipient_id ? String(body.recipient_id) : null
      const projectId = !recipientId && body.project_id ? String(body.project_id) : null
      const prefix = note.kind === 'voice' ? '[Voice Note]' : note.kind === 'sticky' ? '[Sticky Note]' : '[Note]'
      const text = `${prefix} ${String(note.title || '')}${note.body ? `\n${String(note.body).slice(0, 1200)}` : ''}${note.transcript ? `\n"${String(note.transcript).slice(0, 800)}"` : ''}`
      await env.DB.prepare(
        'INSERT INTO taskms_chat_messages (id, org_id, unit_id, project_id, sender_id, recipient_id, body, attachment_url, attachment_name, is_pinned, created_at) VALUES (?,?,?,?,?,?,?,?,?,0,?)'
      ).bind(
        crypto.randomUUID(), orgId, unitId, projectId, myId, recipientId,
        text.slice(0, 3000),
        note.audio_url ? String(note.audio_url) : null,
        note.audio_url ? `${String(note.title || 'Voice Note')}.webm` : null,
        ts
      ).run()
      if (recipientId && recipientId !== myId) {
        await notifyUsers(env, [recipientId], `Shared note from ${profile.full_name}`, String(note.title || 'Note').slice(0, 100))
      }
      return json({ success: true }, 200, req)
    }
    case 'notes_convert_to_task': {
      const orgId = profile.org_id || 'org-global-era'
      const id = String(body.id || '')
      const note = await env.DB.prepare('SELECT * FROM taskms_personal_notes WHERE id=? AND org_id=? AND user_id=?').bind(id, orgId, myId).first<Record<string, unknown>>()
      if (!note) throw new Error('Note not found')
      const unitId = await mustUnit(body.unit_id)
      const taskId = crypto.randomUUID()
      const taskNo = await nextCode(env, 'task_no', 'TSK')
      const title = safeText(note.title || note.body || 'New Task', 220)
      const desc = safeText(note.body || note.transcript || '', 4000) || null
      await env.DB.prepare(
        "INSERT INTO taskms_tasks (id, org_id, unit_id, task_no, title, description, priority, status, progress, estimated_minutes, created_by, supervisor_id, client_request_id, created_at, updated_at) VALUES (?,?,?,?,?,?,'Normal','Assigned',0,60,?,?,?,?,?)"
      ).bind(taskId, orgId, unitId, taskNo, title, desc, myId, myId, crypto.randomUUID(), ts, ts).run()
      await env.DB.prepare('INSERT INTO taskms_task_assignees (id, task_id, user_id, assigned_by, progress, assigned_at) VALUES (?,?,?,?,0,?)')
        .bind(crypto.randomUUID(), taskId, myId, myId, ts).run()
      await addTimeline(env, taskId, myId, 'Created from Note', `Converted from ${String(note.kind)}`)
      return json({ task: { id: taskId, task_no: taskNo } }, 200, req)
    }
    default:
      return err(`Unknown action: ${action}`, 400, req)
  }
}

async function handleFiles(req: Request, env: Env, url: URL): Promise<Response> {
  if (url.pathname === '/api/files/upload' && req.method === 'POST') {
    const { userId, profile } = await getActor(req, env)
    const orgId = profile.org_id || 'org-global-era'
    const rlKey = `upload:${userId}`
    if (!(await checkRateLimit(env, rlKey, 20, 300))) return err('Upload rate limit exceeded. Try again shortly.', 429, req)
    await recordAttempt(env, rlKey, 20, 300, 5)
    const form = await req.formData()
    const file = form.get('file')
    if (!(file instanceof File)) return err('File is required', 400, req)
    if (file.size > 10 * 1024 * 1024) return err('File exceeds 10MB limit', 413, req)
    if (!ALLOWED_UPLOAD_TYPES.has(file.type)) {
      return err('Unsupported file type. Allowed: PDF, PNG, JPG, WebP, Office docs, TXT, CSV.', 415, req)
    }
    const cleanName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80)
    const key = `taskms/${orgId}/${new Date().toISOString().slice(0, 10)}/${crypto.randomUUID()}-${cleanName}`
    await env.FILES.put(key, file.stream(), {
      httpMetadata: { contentType: file.type },
      customMetadata: { uploadedBy: userId, orgId },
    })
    return json({ key, url: `/api/files/${encodeURIComponent(key)}`, name: file.name, size: file.size }, 200, req)
  }
  if (req.method === 'GET' && url.pathname.startsWith('/api/files/')) {
    const { profile } = await getActor(req, env)
    const key = decodeURIComponent(url.pathname.slice('/api/files/'.length))
    if (!key.startsWith('taskms/') || key.includes('..')) return err('Invalid file key', 400, req)
    const orgId = profile.org_id || 'org-global-era'
    if (Number(profile.is_super_admin) !== 1 && key.startsWith('taskms/org-') && !key.startsWith(`taskms/${orgId}/`)) {
      return err('Not authorized to access this company file', 403, req)
    }
    // Verify ownership if linked as task evidence
    if (profile.role !== 'admin') {
      const ev = await env.DB.prepare('SELECT task_id FROM taskms_task_evidence WHERE r2_key = ? LIMIT 1').bind(key).first<{ task_id: string }>()
      if (ev) await requireTaskAccess(env, profile, ev.task_id, false)
    }
    const obj = await env.FILES.get(key)
    if (!obj) return err('File not found', 404, req)
    const headers = new Headers(buildSecurityHeaders(req))
    obj.writeHttpMetadata(headers)
    const ct = headers.get('content-type') || 'application/octet-stream'
    if (!ct.startsWith('image/')) headers.set('Content-Disposition', 'attachment')
    headers.set('Cache-Control', 'private, max-age=3600')
    headers.set('etag', obj.httpEtag)
    return new Response(obj.body, { headers })
  }
  return err('Not found', 404, req)
}

async function handleClientError(req: Request, env: Env): Promise<Response> {
  if (req.method !== 'POST') return err('Method not allowed', 405, req)
  const ipKey = `client_err:${getClientIp(req)}`
  if (!(await checkRateLimit(env, ipKey, 15, 60))) return json({ ok: false }, 429, req)
  await recordAttempt(env, ipKey, 15, 60, 1)
  const body = (await req.json().catch(() => ({}))) as { message?: string; stack?: string; path?: string }
  console.error(JSON.stringify({
    level: 'error',
    source: 'client',
    path: safeText(body.path, 200),
    message: safeText(body.message, 500),
    stack: safeText(body.stack, 1000),
  }))
  return json({ ok: true }, 200, req)
}

async function applyBiometricPunch(
  env: Env,
  device: { id: string; org_id: string; unit_id: string; name: string },
  enrollId: string,
  punchIso: string,
  clientIp: string,
): Promise<boolean> {
  const cleanPin = String(enrollId || '').trim()
  if (!cleanPin) return false
  const parsed = new Date(punchIso)
  const punchMs = Number.isFinite(parsed.getTime()) ? parsed.getTime() : Date.now()
  const tsIso = new Date(punchMs).toISOString()
  const workDate = new Date(punchMs).toLocaleDateString('sv-SE', { timeZone: 'Asia/Kathmandu' })

  const numPin = cleanPin.replace(/^0+/, '') || '0'
  const emp = await env.DB.prepare(
    "SELECT id, unit_id FROM taskms_profiles WHERE org_id=? AND status='Active' AND (biometric_enroll_id=? OR user_code=? OR user_code=?) LIMIT 1"
  ).bind(device.org_id, cleanPin, cleanPin.toUpperCase(), `EMP-${numPin.padStart(4, '0')}`).first<{ id: string; unit_id: string | null }>()
  if (!emp) return false

  const existing = await env.DB.prepare(
    'SELECT id, check_in_at FROM taskms_attendance WHERE user_id=? AND work_date=?'
  ).bind(emp.id, workDate).first<{ id: string; check_in_at: string }>()

  if (!existing) {
    await env.DB.prepare(
      "INSERT INTO taskms_attendance (id, org_id, unit_id, user_id, work_date, check_in_at, status, notes, created_at, check_in_ip) VALUES (?,?,?,?,?,?,'Present',?,?,?)"
    ).bind(crypto.randomUUID(), device.org_id, device.unit_id || emp.unit_id, emp.id, workDate, tsIso, `Biometric: ${device.name}`, new Date().toISOString(), clientIp || null).run()
    return true
  }
  const inMs = new Date(existing.check_in_at).getTime()
  // 2-minute duplicate tap protection so accidental double-punch doesn't immediately clock out
  if (punchMs - inMs < 120_000) return false
  const workedMins = Math.max(0, Math.round((punchMs - inMs) / 60000))
  await env.DB.prepare('UPDATE taskms_attendance SET check_out_at=?, worked_minutes=? WHERE id=?')
    .bind(tsIso, workedMins, existing.id).run()
  return true
}

async function handleBiometric(req: Request, env: Env, url: URL): Promise<Response> {
  const clientIp = (req.headers.get('CF-Connecting-IP') || '').trim()
  const nowIso = new Date().toISOString()

  // 1. ZKTeco / eSSL ADMS Protocol (/api/biometric/iclock or /iclock/cdata or /iclock/getrequest)
  if (url.pathname.includes('/iclock')) {
    const sn = (url.searchParams.get('SN') || '').trim().toUpperCase()
    if (!sn) return new Response('ERROR: Missing SN\n', { status: 400, headers: { 'Content-Type': 'text/plain' } })
    const dev = await env.DB.prepare(
      'SELECT id, org_id, unit_id, name, is_active FROM taskms_biometric_devices WHERE serial_no=?'
    ).bind(sn).first<{ id: string; org_id: string; unit_id: string; name: string; is_active: number }>()
    if (!dev || !dev.is_active) {
      return new Response('ERROR: Unauthorized device\n', { status: 403, headers: { 'Content-Type': 'text/plain' } })
    }
    if (req.method === 'GET') {
      await env.DB.prepare('UPDATE taskms_biometric_devices SET last_seen_at=? WHERE id=?').bind(nowIso, dev.id).run()
      return new Response(`OK\n`, { status: 200, headers: { 'Content-Type': 'text/plain' } })
    }
    if (req.method === 'POST') {
      const table = (url.searchParams.get('table') || 'ATTLOG').toUpperCase()
      if (table !== 'ATTLOG') return new Response('OK\n', { status: 200, headers: { 'Content-Type': 'text/plain' } })
      const text = await req.text()
      const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
      let applied = 0
      for (const line of lines.slice(0, 200)) {
        const parts = line.split('\t')
        if (parts.length < 2) continue
        const enrollId = parts[0].trim()
        // Convert local Nepal wall time "YYYY-MM-DD HH:MM:SS" -> ISO +05:45
        const rawTs = parts[1].trim().replace(' ', 'T')
        const isoTs = rawTs.includes('Z') || rawTs.includes('+') ? rawTs : `${rawTs}+05:45`
        if (await applyBiometricPunch(env, dev, enrollId, isoTs, clientIp)) applied++
      }
      await env.DB.prepare(
        'UPDATE taskms_biometric_devices SET last_seen_at=?, last_punch_count=last_punch_count+? WHERE id=?'
      ).bind(nowIso, applied, dev.id).run()
      return new Response(`OK: ${applied}\n`, { status: 200, headers: { 'Content-Type': 'text/plain' } })
    }
  }

  // 2. JSON Webhook (/api/biometric/push) authenticated by Device API Token
  if (url.pathname === '/api/biometric/push' && req.method === 'POST') {
    const authHdr = req.headers.get('Authorization') || ''
    const rawTok = (req.headers.get('x-device-token') || (authHdr.startsWith('Bearer ') ? authHdr.slice(7) : '')).trim()
    if (!rawTok) return json({ error: 'Missing device token' }, 401, req)
    const tokHash = await sha256Hex(rawTok)
    const dev = await env.DB.prepare(
      'SELECT id, org_id, unit_id, name, is_active FROM taskms_biometric_devices WHERE api_token_hash=?'
    ).bind(tokHash).first<{ id: string; org_id: string; unit_id: string; name: string; is_active: number }>()
    if (!dev || !dev.is_active) return json({ error: 'Unauthorized or disabled device token' }, 403, req)
    const body = await req.json<any>().catch(() => ({}))
    const list: { enroll_id?: string; timestamp?: string }[] = Array.isArray(body.punches)
      ? body.punches
      : body.enroll_id
      ? [{ enroll_id: body.enroll_id, timestamp: body.timestamp }]
      : []
    let applied = 0
    for (const p of list.slice(0, 200)) {
      if (!p.enroll_id) continue
      if (await applyBiometricPunch(env, dev, String(p.enroll_id), String(p.timestamp || nowIso), clientIp)) applied++
    }
    await env.DB.prepare(
      'UPDATE taskms_biometric_devices SET last_seen_at=?, last_punch_count=last_punch_count+? WHERE id=?'
    ).bind(nowIso, applied, dev.id).run()
    return json({ ok: true, received: list.length, applied }, 200, req)
  }

  return json({ error: 'Unknown biometric endpoint' }, 404, req)
}

async function handlePhoneAuth(req: Request, env: Env, sub: string): Promise<Response> {
  const findByPhone = async (raw: string) => {
    const clean = normalizeNepalPhone(raw)
    if (!clean) return { clean: '', user: null as (Profile & { app_pin_hash?: string | null; app_pin_salt?: string | null }) | null }
    const rows = (await env.DB.prepare("SELECT * FROM taskms_profiles WHERE phone IS NOT NULL AND status='Active'").all<Profile & { app_pin_hash?: string | null; app_pin_salt?: string | null }>()).results || []
    const user = rows.find((u) => normalizeNepalPhone(String(u.phone || '')) === clean) || null
    return { clean, user }
  }

  if (sub === 'check' && req.method === 'POST') {
    const body = (await req.json()) as { phone?: string }
    const { clean, user } = await findByPhone(String(body.phone || ''))
    if (!clean) return err('Enter a valid 10-digit Nepal mobile number', 400, req)
    if (!user) return json({ exists: false }, 200, req)
    return json({
      exists: true,
      has_pin: Boolean(user.app_pin_hash && user.app_pin_salt),
      role: user.role,
      is_super_admin: Number(user.is_super_admin) === 1,
      full_name_hint: String(user.full_name || '').split(' ')[0],
    }, 200, req)
  }

  if (sub === 'request-otp' && req.method === 'POST') {
    const body = (await req.json()) as { phone?: string }
    const { clean, user } = await findByPhone(String(body.phone || ''))
    if (!clean) return err('Enter a valid 10-digit Nepal mobile number', 400, req)
    if (!user) return err('No active account found for this phone number', 404, req)
    const rlKey = `otp_req:${clean}`
    if (!(await checkRateLimit(env, rlKey, 5, 900))) return err('Too many OTP requests. Please wait 15 minutes.', 429, req)
    await recordAttempt(env, rlKey, 5, 900)
    const code = String(100000 + (crypto.getRandomValues(new Uint32Array(1))[0] % 900000))
    const salt = randHex(16)
    const hash = await pbkdf2Hash(code, salt)
    const expiresAt = new Date(Date.now() + 5 * 60_000).toISOString()
    await env.DB.prepare(
      'INSERT INTO taskms_phone_otps (id, phone, user_id, code_hash, code_salt, expires_at, attempts, created_at) VALUES (?,?,?,?,?,?,0,?)'
    ).bind(crypto.randomUUID(), clean, user.id, hash, salt, expiresAt, nowIso()).run()
    const smsRes = await sendAakashSms(env, user.org_id || 'org-global-era', clean, `Your Global Era ERP login OTP is ${code}. Valid for 5 minutes. Do not share with anyone.`, 'app_otp', user.id)
    if (!smsRes.sent) return err(smsRes.reason || 'Failed to send SMS OTP. Try Email login.', 502, req)
    return json({ sent: true, expires_in_seconds: 300, role: user.role, is_super_admin: Number(user.is_super_admin) === 1 }, 200, req)
  }

  if (sub === 'verify-otp' && req.method === 'POST') {
    const body = (await req.json()) as { phone?: string; otp?: string }
    const { clean, user } = await findByPhone(String(body.phone || ''))
    const otp = String(body.otp || '').replace(/\D/g, '')
    if (!clean || otp.length !== 6) return err('Enter valid phone number and 6-digit OTP', 400, req)
    if (!user) return err('Account not found', 404, req)
    const rec = await env.DB.prepare(
      'SELECT * FROM taskms_phone_otps WHERE phone=? AND user_id=? AND consumed_at IS NULL ORDER BY created_at DESC LIMIT 1'
    ).bind(clean, user.id).first<{ id: string; code_hash: string; code_salt: string; expires_at: string; attempts: number }>()
    if (!rec) return err('No active OTP found. Request a new OTP.', 400, req)
    if (new Date(rec.expires_at).getTime() < Date.now()) return err('OTP expired. Request a new OTP.', 400, req)
    if (rec.attempts >= 5) return err('Too many wrong OTP attempts. Request a new OTP.', 429, req)
    const computed = await pbkdf2Hash(otp, rec.code_salt)
    if (!timingSafeEq(computed, rec.code_hash)) {
      await env.DB.prepare('UPDATE taskms_phone_otps SET attempts=attempts+1 WHERE id=?').bind(rec.id).run()
      return err('Incorrect OTP code', 401, req)
    }
    await env.DB.prepare('UPDATE taskms_phone_otps SET consumed_at=? WHERE id=?').bind(nowIso(), rec.id).run()
    const { token, expires_at } = await signJwt(env, user.id, user.role, user.email)
    const org = await env.DB.prepare('SELECT id, code, name, plan, status, max_users, sms_monthly_limit, sms_enabled, sms_on_leave, sms_on_urgent_task, ai_enabled, duty_start_time, duty_end_time, weekly_off_days FROM taskms_organizations WHERE id=?').bind(user.org_id || 'org-global-era').first()
    return json({
      session: { access_token: token, token_type: 'bearer', expires_at, user: { id: user.id, email: user.email, role: user.role } },
      profile: { ...sanitizeProfile(user), is_super_admin: Number(user.is_super_admin) === 1, organization: org || null },
      needs_pin_setup: !user.app_pin_hash,
    }, 200, req)
  }

  if (sub === 'pin-login' && req.method === 'POST') {
    const body = (await req.json()) as { phone?: string; pin?: string }
    const { clean, user } = await findByPhone(String(body.phone || ''))
    const pin = String(body.pin || '').replace(/\D/g, '')
    if (!clean || pin.length !== 6) return err('Enter valid phone number and 6-digit PIN', 400, req)
    const rlKey = `app_pin:${clean}`
    if (!(await checkRateLimit(env, rlKey, 8, 900))) return err('Too many wrong PIN attempts. Wait 15 minutes or login via SMS OTP.', 429, req)
    if (!user || !user.app_pin_hash || !user.app_pin_salt) {
      await recordAttempt(env, rlKey, 8, 900)
      return err('PIN not set yet. Use SMS OTP for first login.', 401, req)
    }
    const computed = await pbkdf2Hash(pin, user.app_pin_salt)
    if (!timingSafeEq(computed, user.app_pin_hash)) {
      await recordAttempt(env, rlKey, 8, 900)
      return err('Incorrect 6-digit PIN', 401, req)
    }
    await clearAttempt(env, rlKey)
    const { token, expires_at } = await signJwt(env, user.id, user.role, user.email)
    const org = await env.DB.prepare('SELECT id, code, name, plan, status, max_users, sms_monthly_limit, sms_enabled, sms_on_leave, sms_on_urgent_task, ai_enabled, duty_start_time, duty_end_time, weekly_off_days FROM taskms_organizations WHERE id=?').bind(user.org_id || 'org-global-era').first()
    return json({
      session: { access_token: token, token_type: 'bearer', expires_at, user: { id: user.id, email: user.email, role: user.role } },
      profile: { ...sanitizeProfile(user), is_super_admin: Number(user.is_super_admin) === 1, organization: org || null },
    }, 200, req)
  }

  if (sub === 'set-pin' && req.method === 'POST') {
    const actor = await getActor(req, env)
    const body = (await req.json()) as { pin?: string }
    const pin = String(body.pin || '').replace(/\D/g, '')
    if (pin.length !== 6) return err('PIN must be exactly 6 digits', 400, req)
    const salt = randHex(16)
    const hash = await pbkdf2Hash(pin, salt)
    await env.DB.prepare('UPDATE taskms_profiles SET app_pin_hash=?, app_pin_salt=?, updated_at=? WHERE id=?')
      .bind(hash, salt, nowIso(), actor.userId).run()
    return json({ success: true }, 200, req)
  }

  return err('Not found', 404, req)
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    if (req.method === 'OPTIONS') return new Response('ok', { headers: buildSecurityHeaders(req) })
    const url = new URL(req.url)
    try {
      if (url.pathname.startsWith('/api/') && !checkOriginCsrf(req)) {
        return err('Cross-origin request blocked', 403, req)
      }
      if (url.pathname === '/api/health') return json({ ok: true, backend: 'cloudflare-d1-r2', hardened: true }, 200, req)
      if (url.pathname === '/api/app/version') {
        const rel = await env.DB.prepare(
          "SELECT version, build_number, force_update, apk_url, release_notes, updated_at FROM taskms_app_releases WHERE id='android'"
        ).first<{ version: string; build_number: number; force_update: number; apk_url: string; release_notes: string; updated_at: string }>().catch(() => null)
        return json({
          version: rel?.version || '2.1.0',
          build_number: rel?.build_number ?? 3,
          force_update: Number(rel?.force_update || 0) === 1,
          apk_url: rel?.apk_url || 'https://github.com/globalgemss/globalera-taskms/actions',
          release_notes: rel?.release_notes || 'Super Admin Console (9 Quotas, 15 Module Toggles, Global Users) & Auto-Update OTA.',
          updated_at: rel?.updated_at || null,
        }, 200, req)
      }
      if (url.pathname.startsWith('/api/auth/phone/')) {
        return await handlePhoneAuth(req, env, url.pathname.slice('/api/auth/phone/'.length))
      }
      if (url.pathname.startsWith('/api/biometric/') || url.pathname.startsWith('/iclock/')) return await handleBiometric(req, env, url)
      if (url.pathname === '/api/client-error') return await handleClientError(req, env)
      if (url.pathname.startsWith('/api/auth/')) return await handleAuth(req, env, url.pathname.slice('/api/auth/'.length))
      if (url.pathname === '/api/staff-auth') return await handleStaffAuth(req, env)
      if (url.pathname === '/api/query') return await handleQuery(req, env)
      if (url.pathname === '/api/task-api') return await handleTaskApi(req, env)
      if (url.pathname.startsWith('/api/files/')) return await handleFiles(req, env, url)
      return env.ASSETS.fetch(req)
    } catch (e) {
      const msg = (e as Error)?.message || 'Server error'
      console.error(JSON.stringify({ level: 'error', path: url.pathname, error: msg }))
      const status = /^(Unauthorized|Session expired|Session revoked|Account inactive|Invalid token|Invalid signature|Invalid login)/i.test(msg)
        ? 401
        : /(Admin access|Manager access|Manager or Admin|permission|not permitted|not a member|not authorized|no access)/i.test(msg)
        ? 403
        : 400
      return err(msg, status, req)
    }
  },
  async scheduled(_event: ScheduledEvent, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil((async () => {
      try {
        const ts = nowIso()
        const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Kathmandu' })
        const due = await env.DB.prepare('SELECT * FROM taskms_recurring_rules WHERE active=1 AND next_run <= ?').bind(today).all<Record<string, unknown>>()
        let created = 0
        for (const r of due.results || []) {
          const already = await env.DB.prepare('SELECT 1 FROM taskms_recurring_runs WHERE rule_id=? AND run_date=?').bind(String(r.id), today).first()
          if (already) continue
          const taskId = crypto.randomUUID()
          const taskNo = await nextCode(env, 'task_no', 'TSK')
          const d = new Date(`${String(r.next_run)}T12:00:00Z`)
          if (r.frequency === 'Daily') d.setUTCDate(d.getUTCDate() + 1)
          else if (r.frequency === 'Weekly') d.setUTCDate(d.getUTCDate() + 7)
          else d.setUTCMonth(d.getUTCMonth() + 1)
          await env.DB.batch([
            env.DB.prepare("INSERT INTO taskms_tasks (id, unit_id, task_no, title, description, priority, status, progress, start_date, due_date, created_by, supervisor_id, created_at, updated_at) VALUES (?,?,?,?,?,?,'Assigned',0,?,?,?,?,?,?)")
              .bind(taskId, String(r.unit_id), taskNo, String(r.title), String(r.description || ''), String(r.priority || 'Normal'), today, today, String(r.created_by || 'admin-0001'), String(r.created_by || 'admin-0001'), ts, ts),
            env.DB.prepare('INSERT INTO taskms_task_assignees (id, task_id, user_id, assigned_by, progress, created_at) VALUES (?,?,?,?,0,?)')
              .bind(crypto.randomUUID(), taskId, String(r.assignee_id), String(r.created_by || 'admin-0001'), ts),
            env.DB.prepare('INSERT INTO taskms_recurring_runs (rule_id, run_date, task_id, created_at) VALUES (?,?,?,?)').bind(String(r.id), today, taskId, ts),
            env.DB.prepare('UPDATE taskms_recurring_rules SET next_run=? WHERE id=?').bind(d.toISOString().slice(0, 10), String(r.id)),
          ])
          created++
        }
        console.log(JSON.stringify({ level: 'info', cron: 'recurring_rules', date: today, created }))
      } catch (e) {
        console.error(JSON.stringify({ level: 'error', cron: 'recurring_rules', error: (e as Error)?.message }))
      }
    })())
  },
} satisfies ExportedHandler<Env>
