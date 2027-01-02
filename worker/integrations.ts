// Global Era TaskMS — Aakash SMS & Gemini AI Server-Only Integrations
// All keys live strictly in Cloudflare Worker Secrets (env.AAKASH_SMS_TOKEN, env.GEMINI_API_KEY).

export interface IntegrationEnv {
  DB: D1Database
  AAKASH_SMS_TOKEN?: string
  GEMINI_API_KEY?: string
  GEMINI_MODEL?: string
}

// Ordered by speed & reliability for low-latency Worker execution (avoids Cloudflare 524 timeouts)
const DEFAULT_GEMINI_MODELS = ['gemini-3.5-flash-lite', 'gemini-3.6-flash', 'gemini-3.8-flash', 'gemini-2.5-flash']
const GEMINI_TIMEOUT_MS = 18_000

function nowIso(): string {
  return new Date().toISOString()
}

export function normalizeNepalPhone(raw: string): string | null {
  const digits = raw.replace(/\D/g, '')
  if (digits.length === 10 && digits.startsWith('9')) return digits
  if (digits.length === 13 && digits.startsWith('9779')) return digits.slice(3)
  return null
}

export async function getMonthlySmsUsage(env: IntegrationEnv, orgId: string): Promise<number> {
  const monthStart = new Date().toISOString().slice(0, 7) + '-01T00:00:00.000Z'
  const row = await env.DB.prepare(
    "SELECT COUNT(*) as c FROM taskms_sms_logs WHERE org_id = ? AND status = 'sent' AND created_at >= ?"
  ).bind(orgId, monthStart).first<{ c: number }>()
  return row?.c ?? 0
}

export async function sendAakashSms(
  env: IntegrationEnv,
  orgId: string,
  rawPhone: string,
  message: string,
  kind: string,
  actorId?: string,
): Promise<{ sent: boolean; status: string; reason?: string }> {
  const phone = normalizeNepalPhone(rawPhone)
  const preview = message.trim().slice(0, 160)
  const logPreview = kind === 'app_otp' ? preview.replace(/\b\d{4,8}\b/, '******') : preview
  const ts = nowIso()

  if (!phone) {
    return { sent: false, status: 'skipped', reason: 'Invalid Nepal mobile number' }
  }
  const org = await env.DB.prepare('SELECT sms_enabled, sms_monthly_limit FROM taskms_organizations WHERE id=?')
    .bind(orgId).first<{ sms_enabled: number; sms_monthly_limit: number }>()
  if (org && !org.sms_enabled) {
    return { sent: false, status: 'skipped', reason: 'SMS disabled for this company' }
  }
  const used = await getMonthlySmsUsage(env, orgId)
  if (org && used >= org.sms_monthly_limit) {
    await env.DB.prepare(
      'INSERT INTO taskms_sms_logs (id, org_id, recipient, kind, message_preview, status, provider_response, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?)'
    ).bind(crypto.randomUUID(), orgId, phone, kind, logPreview, 'quota_exceeded', 'Monthly SMS limit reached', actorId || null, ts).run()
    return { sent: false, status: 'quota_exceeded', reason: 'Monthly SMS quota exceeded' }
  }
  if (!env.AAKASH_SMS_TOKEN) {
    await env.DB.prepare(
      'INSERT INTO taskms_sms_logs (id, org_id, recipient, kind, message_preview, status, provider_response, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?)'
    ).bind(crypto.randomUUID(), orgId, phone, kind, logPreview, 'not_configured', 'AAKASH_SMS_TOKEN secret not set', actorId || null, ts).run()
    return { sent: false, status: 'not_configured', reason: 'AAKASH_SMS_TOKEN secret is not configured in Cloudflare Worker.' }
  }

  try {
    const res = await fetch('https://sms.aakashsms.com/sms/v3/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        auth_token: env.AAKASH_SMS_TOKEN,
        to: phone,
        text: preview,
      }),
    })
    const bodyText = await res.text().catch(() => '')
    let ok = res.ok
    try {
      const parsed = JSON.parse(bodyText) as { error?: boolean }
      if (parsed.error === true) ok = false
    } catch { /* non-json */ }
    const status = ok ? 'sent' : 'failed'
    await env.DB.prepare(
      'INSERT INTO taskms_sms_logs (id, org_id, recipient, kind, message_preview, status, provider_response, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?)'
    ).bind(crypto.randomUUID(), orgId, phone, kind, logPreview, status, bodyText.slice(0, 240), actorId || null, ts).run()
    return { sent: ok, status, ...(ok ? {} : { reason: 'Provider rejected SMS' }) }
  } catch (e) {
    await env.DB.prepare(
      'INSERT INTO taskms_sms_logs (id, org_id, recipient, kind, message_preview, status, provider_response, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?)'
    ).bind(crypto.randomUUID(), orgId, phone, kind, logPreview, 'failed', String((e as Error)?.message || '').slice(0, 240), actorId || null, ts).run()
    return { sent: false, status: 'failed', reason: 'SMS gateway unreachable' }
  }
}

export async function callGemini(
  env: IntegrationEnv,
  orgId: string,
  userId: string,
  feature: string,
  prompt: string,
  language = 'ne',
  jsonMode = false,
): Promise<string> {
  if (!env.GEMINI_API_KEY) {
    throw new Error('GEMINI_API_KEY secret is not configured in Cloudflare Worker.')
  }
  const orgRow = await env.DB.prepare('SELECT ai_enabled, ai_monthly_limit FROM taskms_organizations WHERE id=?')
    .bind(orgId).first<{ ai_enabled: number; ai_monthly_limit: number }>()
  if (orgRow && !orgRow.ai_enabled) {
    throw new Error('AI Assistant is disabled for this organization. Contact Super Admin.')
  }
  const monthStart = new Date().toISOString().slice(0, 7) + '-01T00:00:00.000Z'
  const aiUsed = await env.DB.prepare(
    "SELECT COUNT(*) as c FROM taskms_ai_logs WHERE org_id=? AND status='ok' AND created_at >= ?"
  ).bind(orgId, monthStart).first<{ c: number }>()
  if (orgRow && (aiUsed?.c ?? 0) >= (orgRow.ai_monthly_limit ?? 50)) {
    throw new Error(`Monthly AI limit reached (${aiUsed?.c ?? 0}/${orgRow.ai_monthly_limit}). Contact Super Admin to upgrade.`)
  }
  const models = env.GEMINI_MODEL ? [env.GEMINI_MODEL, ...DEFAULT_GEMINI_MODELS] : DEFAULT_GEMINI_MODELS
  const ts = nowIso()
  let lastError = 'timeout'

  for (const model of [...new Set(models)]) {
    const ctrl = new AbortController()
    const timer = setTimeout(() => ctrl.abort(), GEMINI_TIMEOUT_MS)
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(env.GEMINI_API_KEY)}`
      const res = await fetch(url, {
        method: 'POST',
        signal: ctrl.signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          generationConfig: {
            temperature: 0.3,
            maxOutputTokens: 900,
            ...(jsonMode ? { responseMimeType: 'application/json' } : {}),
            ...(model.includes('flash') && !model.includes('lite') ? { thinkingConfig: { thinkingBudget: 0 } } : {}),
          },
        }),
      })
      clearTimeout(timer)
      if (res.status === 404 || res.status === 503 || res.status === 429) {
        lastError = `http_${res.status}`
        continue
      }
      if (!res.ok) {
        // Retry once without thinkingConfig if model rejects it (400)
        if (res.status === 400) {
          lastError = `http_400`
          continue
        }
        await env.DB.prepare(
          'INSERT INTO taskms_ai_logs (id, org_id, user_id, feature, language, status, created_at) VALUES (?,?,?,?,?,?,?)'
        ).bind(crypto.randomUUID(), orgId, userId, feature, language, `error_${res.status}`, ts).run()
        throw new Error(`Gemini API request failed (${res.status})`)
      }
      const data = (await res.json()) as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> }
      const text = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || ''
      await env.DB.prepare(
        'INSERT INTO taskms_ai_logs (id, org_id, user_id, feature, language, status, created_at) VALUES (?,?,?,?,?,?,?)'
      ).bind(crypto.randomUUID(), orgId, userId, feature, language, text ? 'ok' : 'empty', ts).run()
      if (!text) continue
      return text
    } catch (e) {
      clearTimeout(timer)
      const errObj = e as Error
      if (errObj.name === 'AbortError') {
        lastError = 'timeout'
        continue
      }
      throw errObj
    }
  }
  await env.DB.prepare(
    'INSERT INTO taskms_ai_logs (id, org_id, user_id, feature, language, status, created_at) VALUES (?,?,?,?,?,?,?)'
  ).bind(crypto.randomUUID(), orgId, userId, feature, language, `error_${lastError}`, ts).run()
  throw new Error('Gemini AI took too long to respond. Please try again.')
}
