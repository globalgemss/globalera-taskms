import { useEffect, useState } from 'react'
import { DAY_OPTIONS, parseOffDays } from '../lib/duty'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useAuth } from '../lib/auth'
import { api, supabase, uploadEvidenceFile } from '../lib/supabase'
import { Badge, Btn, Card, Empty, Field, Loader, PageTitle, SearchInput, TextInput } from '../components/UI'
import { dateLabel, initials, when } from '../lib/utils'
import { toast } from 'sonner'
import { KeyRound, LockKeyhole, MessageSquare, Palette, ShieldCheck, Sparkles, Check, Grid2x2, Table2, History, Camera } from 'lucide-react'
import { THEMES, useTheme } from '../lib/theme'
import { useI18n } from '../lib/i18n'

export function ActivityLog() {
  const { t: tr } = useI18n()
  const [search, setSearch] = useState('')
  const [view, setView] = useState<'table' | 'cards'>(() => {
    try { const v = localStorage.getItem('taskms_audit_view_v1'); if (v === 'cards' || v === 'table') return v } catch { /* ignore */ }
    return 'table'
  })
  const changeView = (v: 'table' | 'cards') => { setView(v); try { localStorage.setItem('taskms_audit_view_v1', v) } catch { /* ignore */ } }
  const { data = [], isLoading } = useQuery({
    queryKey: ['audit'],
    queryFn: async () => {
      const { data, error } = await supabase.from('audit_logs').select('*').order('created_at', { ascending: false }).limit(100)
      if (error) throw error
      return data || []
    },
  })
  const filtered = data.filter((x: any) => [x.action, x.entity_type, x.entity_id || ''].join(' ').toLowerCase().includes(search.toLowerCase()))
  return (
    <div className="fade-in">
      <PageTitle title={tr('page.auditTitle')} description="A traceable record of major system operations." />
      <Card className="list-panel">
        <div className="list-toolbar">
          <SearchInput value={search} onChange={setSearch} placeholder="Search action, module, or reference ID…" />
          <div className="view-switch" role="tablist" aria-label="Audit view mode">
            <button type="button" role="tab" aria-selected={view === 'cards'} className={view === 'cards' ? 'active' : ''} onClick={() => changeView('cards')}><Grid2x2 size={14} /><span>Cards</span></button>
            <button type="button" role="tab" aria-selected={view === 'table'} className={view === 'table' ? 'active' : ''} onClick={() => changeView('table')}><Table2 size={14} /><span>Table</span></button>
          </div>
        </div>
        {isLoading ? <Loader /> : filtered.length ? (
          view === 'cards' ? (
            <div className="project-grid">
              {filtered.map((x: any) => (
                <div className="project-card-pro proj-tone-active" key={x.id}>
                  <div className="task-card-pro-head">
                    <span className="proj-folder-mini"><History size={15} /></span>
                    <Badge value={x.action} />
                  </div>
                  <strong className="task-card-pro-title" style={{ cursor: 'default' }}>{x.entity_type}</strong>
                  <div className="task-card-pro-foot">
                    <small style={{ fontSize: 12, color: 'var(--ds-text-muted)' }}>{when(x.created_at)}</small>
                    <span className="mono" style={{ fontSize: 11, color: 'var(--ds-text-muted)' }}>{x.entity_id?.slice(0, 8) || '—'}</span>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="responsive-table">
              <table>
                <thead><tr><th className="th-sn">SN</th><th>Action</th><th>Module</th><th>Time</th><th>Reference</th></tr></thead>
                <tbody>
                  {filtered.map((x: any, idx: number) => (
                    <tr key={x.id} className="click-row">
                      <td className="td-sn">{idx + 1}</td>
                      <td><Badge value={x.action} /></td>
                      <td><strong>{x.entity_type}</strong></td>
                      <td>{when(x.created_at)}</td>
                      <td className="mono">{x.entity_id?.slice(0, 8) || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : <Empty title="No activity events" />}
        <div className="table-bottom">Showing {filtered.length} of {data.length} records</div>
      </Card>
    </div>
  )
}

export function Settings() {
  const { profile } = useAuth()
  const { theme, setTheme } = useTheme()
  const qc = useQueryClient()
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [passwordNow, setPasswordNow] = useState('')
  const [passwordNext, setPasswordNext] = useState('')
  const [testPhone, setTestPhone] = useState('')
  const [busy, setBusy] = useState(false)
  const [avatarBusy, setAvatarBusy] = useState(false)

  const monthPrefix = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Kathmandu' }).slice(0, 7)
  const { data: myMonthAtt = [] } = useQuery({
    queryKey: ['my_month_att', profile?.id, monthPrefix],
    enabled: Boolean(profile?.id),
    queryFn: async () => {
      const { data } = await supabase.from('attendance').select('work_date,worked_minutes').eq('user_id', profile!.id).limit(60)
      return ((data || []) as { work_date: string; worked_minutes: number }[]).filter((r) => r.work_date.startsWith(monthPrefix))
    },
  })
  const { data: myMonthLeaves = [] } = useQuery({
    queryKey: ['my_month_leaves', profile?.id, monthPrefix],
    enabled: Boolean(profile?.id),
    queryFn: async () => {
      const { data } = await supabase.from('leave_requests').select('start_date,status').eq('user_id', profile!.id).limit(40)
      return ((data || []) as { start_date: string; status: string }[]).filter((r) => r.start_date.startsWith(monthPrefix) && r.status === 'Approved')
    },
  })
  const myTotalHrs = Math.floor(myMonthAtt.reduce((s, r) => s + (Number(r.worked_minutes) || 0), 0) / 60)

  async function uploadMyPhoto(file: File | undefined) {
    if (!file || !profile) return
    setAvatarBusy(true)
    try {
      const up = await uploadEvidenceFile(file)
      await api('set_profile_avatar', { user_id: profile.id, avatar_url: up.url })
      toast.success('Profile photo updated! Refresh to see everywhere.')
      await qc.invalidateQueries({ queryKey: ['profiles'] })
    } catch (e) { toast.error((e as Error).message) } finally { setAvatarBusy(false) }
  }

  const { data: orgStatus } = useQuery({
    queryKey: ['org_settings_status'],
    queryFn: () => api<{
      organization: { name: string; plan: string; max_users: number; sms_monthly_limit: number; sms_on_leave: boolean; sms_on_urgent_task: boolean; duty_start_time?: string; duty_end_time?: string; weekly_off_days?: string }
      sms_used_month: number
      integrations: { aakash_sms_configured: boolean; gemini_ai_configured: boolean }
    }>('org_settings_status'),
    enabled: profile?.role === 'admin',
  })
  const [dutyStart, setDutyStart] = useState('10:00')
  const [dutyEnd, setDutyEnd] = useState('17:00')
  const [dutyOff, setDutyOff] = useState<number[]>([6])
  const [dutyBusy, setDutyBusy] = useState(false)
  useEffect(() => {
    const o = orgStatus?.organization
    if (!o) return
    if (o.duty_start_time) setDutyStart(o.duty_start_time.slice(0, 5))
    if (o.duty_end_time) setDutyEnd(o.duty_end_time.slice(0, 5))
    if (o.weekly_off_days !== undefined && o.weekly_off_days !== null) setDutyOff(parseOffDays(o.weekly_off_days))
  }, [orgStatus?.organization?.duty_start_time, orgStatus?.organization?.duty_end_time, orgStatus?.organization?.weekly_off_days])
  async function saveDutyDefaults(e: React.FormEvent) {
    e.preventDefault()
    setDutyBusy(true)
    try {
      await api('update_org_settings', { duty_start_time: dutyStart, duty_end_time: dutyEnd, weekly_off_days: dutyOff.join(',') })
      toast.success('Default office duty hours saved')
      await qc.invalidateQueries({ queryKey: ['org_settings_status'] })
    } catch (err) { toast.error((err as Error).message) } finally { setDutyBusy(false) }
  }

  async function change(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    try {
      await api('change_pin', { current_pin: current, new_pin: next })
      toast.success('PIN updated. Scan your QR to sign in again.')
      setCurrent(''); setNext('')
      await supabase.auth.signOut()
    } catch (e) { toast.error((e as Error).message) } finally { setBusy(false) }
  }

  async function changePassword(e: React.FormEvent) {
    e.preventDefault()
    if (!profile) return
    setBusy(true)
    try {
      if (passwordNext.length < 10) throw Error('Use at least 10 characters')
      const { error } = await supabase.auth.updateUser({ password: passwordNext, current_password: passwordNow })
      if (error) throw error
      toast.success('Password changed')
      setPasswordNow(''); setPasswordNext('')
    } catch (e) { toast.error((e as Error).message) } finally { setBusy(false) }
  }

  async function toggleSmsSetting(key: 'sms_on_leave' | 'sms_on_urgent_task', val: boolean) {
    try {
      await api('update_org_settings', { [key]: val })
      toast.success('SMS setting updated')
      await qc.invalidateQueries({ queryKey: ['org_settings_status'] })
    } catch (e) { toast.error((e as Error).message) }
  }

  async function sendTestSms(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    try {
      const r = await api<{ sent: boolean; status: string; reason?: string }>('send_test_sms', { phone: testPhone })
      if (r.sent) toast.success('Test SMS sent via Aakash SMS')
      else toast.error(r.reason || `SMS status: ${r.status}`)
      await qc.invalidateQueries({ queryKey: ['org_settings_status'] })
    } catch (err) { toast.error((err as Error).message) } finally { setBusy(false) }
  }

  return (
    <div className="fade-in">
      <PageTitle title="My Profile & Settings" description="Account details, security, Aakash SMS and Gemini AI status." />
      <div className="settings-layout">
        <Card className="settings-card">
          <div className="profile-hero" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
              {profile?.avatar_url ? (
                <img src={profile.avatar_url} alt={profile.full_name} style={{ width: 64, height: 64, borderRadius: '50%', objectFit: 'cover', border: '2px solid var(--blue)' }} />
              ) : (
                <div className="avatar big-avatar">{initials(profile?.full_name || 'U')}</div>
              )}
              <div>
                <h2>{profile?.full_name}</h2>
                <p>{profile?.designation || profile?.role}</p>
                <Badge value={profile?.status || 'Active'} />
              </div>
            </div>
            <label className="btn btn-secondary" style={{ cursor: avatarBusy ? 'wait' : 'pointer', minHeight: 36, padding: '0 12px', fontSize: 12 }}>
              <Camera size={14} /> {avatarBusy ? 'Uploading…' : 'Change Photo'}
              <input type="file" hidden accept="image/png,image/jpeg,image/webp" disabled={avatarBusy} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; void uploadMyPhoto(f) }} />
            </label>
          </div>
          <div className="profile-details">
            <div><small>User code</small><b>{profile?.user_code}</b></div>
            <div><small>Email</small><b>{profile?.email}</b></div>
            <div><small>Company</small><b>{profile?.organization?.name || 'Global Era Group'}</b></div>
            <div><small>Member since</small><b>{dateLabel(profile?.created_at)}</b></div>
          </div>
          <div className="task-summary" style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', marginTop: 14, marginBottom: 0 }}>
            <div className="qv-cell"><small>Present ({monthPrefix})</small><b style={{ fontSize: 18 }}>{myMonthAtt.length}d</b></div>
            <div className="qv-cell"><small>Approved Leave</small><b style={{ fontSize: 18 }}>{myMonthLeaves.length}</b></div>
            <div className="qv-cell"><small>Worked Hours</small><b style={{ fontSize: 18 }}>{myTotalHrs}h</b></div>
          </div>
        </Card>

        <Card className="settings-card">
          <div className="security-heading">
            <LockKeyhole size={21} />
            <div>
              <h3>Security & Access</h3>
              <p>{profile?.role === 'staff' ? 'Change your private 4-digit PIN' : 'Your account uses secure email/password authentication.'}</p>
            </div>
          </div>
          {profile?.role === 'staff' ? (
            <form className="form-stack" onSubmit={change}>
              <Field label="Current PIN"><TextInput required type="password" inputMode="numeric" maxLength={4} value={current} onChange={(e) => setCurrent(e.target.value.replace(/\D/g, '').slice(0, 4))} /></Field>
              <Field label="New 4-digit PIN"><TextInput required type="password" inputMode="numeric" maxLength={4} value={next} onChange={(e) => setNext(e.target.value.replace(/\D/g, '').slice(0, 4))} /></Field>
              <Btn type="submit" loading={busy}><KeyRound size={16} />Change PIN</Btn>
            </form>
          ) : (
            <form className="form-stack" onSubmit={changePassword}>
              <Field label="Current password"><TextInput required type="password" autoComplete="current-password" value={passwordNow} onChange={(e) => setPasswordNow(e.target.value)} /></Field>
              <Field label="New strong password (10+ characters)"><TextInput required type="password" minLength={10} autoComplete="new-password" value={passwordNext} onChange={(e) => setPasswordNext(e.target.value)} /></Field>
              <Btn type="submit" loading={busy}><ShieldCheck size={16} /> Change Password</Btn>
            </form>
          )}
        </Card>

        <Card className="settings-card" style={{ gridColumn: '1 / -1' }}>
          <div className="security-heading">
            <Palette size={21} />
            <div>
              <h3>Material Theme</h3>
              <p>Choose your preferred workspace appearance. Saved automatically on this device.</p>
            </div>
          </div>
          <div className="theme-card-grid">
            {THEMES.map((t) => (
              <button
                type="button"
                key={t.id}
                className={`theme-preview-card ${theme === t.id ? 'active' : ''}`}
                onClick={() => { setTheme(t.id); toast.success(`Theme switched to ${t.name}`) }}
              >
                <div className="theme-preview-band" style={{ background: t.canvas }}>
                  <span style={{ background: t.surface, borderColor: t.primary }}>
                    <i style={{ background: t.primary }} />
                    <em style={{ background: t.primary, opacity: 0.25 }} />
                  </span>
                </div>
                <div className="theme-preview-meta">
                  <div><strong>{t.name}</strong><small>{t.subtitle}</small></div>
                  {theme === t.id && <Check size={16} style={{ color: t.primary }} />}
                </div>
              </button>
            ))}
          </div>
        </Card>

        {profile?.role === 'admin' && orgStatus && (
          <Card className="settings-card" style={{ gridColumn: '1 / -1' }}>
            <div className="security-heading">
              <MessageSquare size={21} />
              <div>
                <h3>Aakash SMS & Gemini AI Settings</h3>
                <p>Plan: <b>{orgStatus.organization?.plan}</b> · SMS Used This Month: <b>{orgStatus.sms_used_month} / {orgStatus.organization?.sms_monthly_limit}</b></p>
              </div>
            </div>
            <div className="action-grid" style={{ marginBottom: 16 }}>
              <Badge value={orgStatus.integrations.aakash_sms_configured ? 'Completed' : 'Pending'}>
                Aakash SMS: {orgStatus.integrations.aakash_sms_configured ? 'Connected' : 'Secret missing'}
              </Badge>
              <Badge value={orgStatus.integrations.gemini_ai_configured ? 'Completed' : 'Pending'}>
                <Sparkles size={12} style={{ marginRight: 5 }} /> Gemini AI: {orgStatus.integrations.gemini_ai_configured ? 'Connected' : 'Secret missing'}
              </Badge>
            </div>
            <div className="checkbox-list" style={{ marginBottom: 16 }}>
              <label className="check-member">
                <input type="checkbox" checked={Boolean(orgStatus.organization?.sms_on_leave)} onChange={(e) => void toggleSmsSetting('sms_on_leave', e.target.checked)} />
                <span><strong>Leave Approval SMS</strong><small>Notify staff when leave is approved/rejected</small></span>
              </label>
              <label className="check-member">
                <input type="checkbox" checked={Boolean(orgStatus.organization?.sms_on_urgent_task)} onChange={(e) => void toggleSmsSetting('sms_on_urgent_task', e.target.checked)} />
                <span><strong>Urgent Task SMS</strong><small>Alert assignees for urgent priority tasks</small></span>
              </label>
            </div>
            <form className="user-note-form" onSubmit={sendTestSms}>
              <TextInput type="tel" required placeholder="Test mobile (98XXXXXXXX)" value={testPhone} onChange={(e) => setTestPhone(e.target.value)} />
              <Btn type="submit" variant="secondary" loading={busy}><MessageSquare size={15} /> Send Test SMS</Btn>
            </form>
          </Card>
        )}

        {profile?.role === 'admin' && orgStatus && (
          <Card className="settings-card" style={{ gridColumn: '1 / -1' }}>
            <div className="security-heading">
              <ShieldCheck size={21} />
              <div>
                <h3>Default Office Duty Hours</h3>
                <p>Applied automatically to all staff unless a custom shift is set in their profile. Running timers auto-pause on Check Out and outside duty hours.</p>
              </div>
            </div>
            <form className="form-stack" onSubmit={saveDutyDefaults}>
              <div className="form-grid" style={{ maxWidth: 460 }}>
                <Field label="Duty Start (NPT)"><TextInput type="time" required value={dutyStart} onChange={(e) => setDutyStart(e.target.value)} /></Field>
                <Field label="Duty End (NPT)"><TextInput type="time" required value={dutyEnd} onChange={(e) => setDutyEnd(e.target.value)} /></Field>
              </div>
              <Field label="Weekly Off Days">
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                  {DAY_OPTIONS.map((x) => {
                    const active = dutyOff.includes(x.d)
                    return (
                      <button
                        key={x.d}
                        type="button"
                        className={`duty-day-pill ${active ? 'active' : ''}`}
                        onClick={() => setDutyOff((cur) => cur.includes(x.d) ? cur.filter((d) => d !== x.d) : [...cur, x.d].sort())}
                      >
                        {x.en}
                      </button>
                    )
                  })}
                </div>
              </Field>
              <div><Btn type="submit" loading={dutyBusy}>Save Default Duty Hours</Btn></div>
            </form>
          </Card>
        )}
      </div>
    </div>
  )
}
