import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useAuth } from '../lib/auth'
import { api, supabase } from '../lib/supabase'
import { Badge, Btn, Card, Empty, Field, Loader, PageTitle, TextInput } from '../components/UI'
import { dateLabel, initials, when } from '../lib/utils'
import { toast } from 'sonner'
import { KeyRound, LockKeyhole, MessageSquare, Palette, ShieldCheck, Sparkles, Check } from 'lucide-react'
import { THEMES, useTheme } from '../lib/theme'

export function ActivityLog() {
  const { data = [], isLoading } = useQuery({
    queryKey: ['audit'],
    queryFn: async () => {
      const { data, error } = await supabase.from('audit_logs').select('*').order('created_at', { ascending: false }).limit(100)
      if (error) throw error
      return data || []
    },
  })
  return (
    <div className="fade-in">
      <PageTitle title="Activity Log" description="A traceable record of major system operations." />
      <Card className="list-panel">
        {isLoading ? <Loader /> : data.length ? (
          <div className="responsive-table">
            <table>
              <thead><tr><th>Action</th><th>Module</th><th>Time</th><th>Reference</th></tr></thead>
              <tbody>
                {data.map((x: any) => (
                  <tr key={x.id}>
                    <td><Badge value={x.action} /></td>
                    <td>{x.entity_type}</td>
                    <td>{when(x.created_at)}</td>
                    <td className="mono">{x.entity_id?.slice(0, 8) || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <Empty title="No activity events" />}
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

  const { data: orgStatus } = useQuery({
    queryKey: ['org_settings_status'],
    queryFn: () => api<{
      organization: { name: string; plan: string; max_users: number; sms_monthly_limit: number; sms_on_leave: boolean; sms_on_urgent_task: boolean }
      sms_used_month: number
      integrations: { aakash_sms_configured: boolean; gemini_ai_configured: boolean }
    }>('org_settings_status'),
    enabled: profile?.role === 'admin',
  })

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
          <div className="profile-hero">
            <div className="avatar big-avatar">{initials(profile?.full_name || 'U')}</div>
            <div>
              <h2>{profile?.full_name}</h2>
              <p>{profile?.designation || profile?.role}</p>
              <Badge value={profile?.status || 'Active'} />
            </div>
          </div>
          <div className="profile-details">
            <div><small>User code</small><b>{profile?.user_code}</b></div>
            <div><small>Email</small><b>{profile?.email}</b></div>
            <div><small>Company</small><b>{profile?.organization?.name || 'Global Era Group'}</b></div>
            <div><small>Member since</small><b>{dateLabel(profile?.created_at)}</b></div>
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
      </div>
    </div>
  )
}
