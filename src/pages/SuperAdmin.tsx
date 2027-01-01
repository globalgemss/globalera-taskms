import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Building2, Copy, KeyRound, PauseCircle, PlayCircle, Plus, ShieldCheck, Sparkles, MessageSquare } from 'lucide-react'
import { toast } from 'sonner'
import { api } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { Badge, Btn, Card, Empty, Field, PageTitle, Select, Surface, TableSkeleton, TextInput } from '../components/UI'

type OrgRow = {
  id: string; code: string; name: string; plan: string; status: string
  max_users: number; sms_monthly_limit: number; sms_enabled: boolean; ai_enabled: boolean
  user_count: number; task_count: number; sms_used_month: number; created_at: string
}
type SaStats = {
  organizations: OrgRow[]
  integrations: { aakash_sms: boolean; gemini_ai: boolean; turnstile: boolean }
  totals: { companies: number; active: number; suspended: number; users: number; tasks: number }
}

export default function SuperAdmin() {
  const { profile } = useAuth()
  const qc = useQueryClient()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [cred, setCred] = useState<{ email: string; password: string; company: string } | null>(null)
  const [form, setForm] = useState({
    name: '', code: '', plan: 'Basic', max_users: '25', sms_monthly_limit: '200',
    admin_name: '', admin_email: '', admin_phone: '', send_sms: false,
  })

  const { data, isLoading, isError, error } = useQuery({
    queryKey: ['sa_stats'],
    queryFn: () => api<SaStats>('sa_stats'),
    enabled: Boolean(profile?.is_super_admin),
  })

  if (!profile?.is_super_admin) {
    return <Card><Empty title="Super Admin Access Required" description="This platform console is only available to the Super Admin." /></Card>
  }

  async function createOrg(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    try {
      const res = await api<{ organization: { name: string }; admin: { email: string; temporary_password: string } }>('sa_create_org', {
        name: form.name, code: form.code, plan: form.plan,
        max_users: Number(form.max_users), sms_monthly_limit: Number(form.sms_monthly_limit),
        admin_name: form.admin_name, admin_email: form.admin_email, admin_phone: form.admin_phone, send_sms: form.send_sms,
      })
      toast.success(`Company "${res.organization.name}" created`)
      setCred({ company: res.organization.name, email: res.admin.email, password: res.admin.temporary_password })
      setOpen(false)
      setForm({ name: '', code: '', plan: 'Basic', max_users: '25', sms_monthly_limit: '200', admin_name: '', admin_email: '', admin_phone: '', send_sms: false })
      await qc.invalidateQueries({ queryKey: ['sa_stats'] })
    } catch (ex) { toast.error((ex as Error).message) } finally { setBusy(false) }
  }

  async function toggleStatus(org: OrgRow) {
    const next = org.status === 'Active' ? 'Suspended' : 'Active'
    if (org.id === 'org-global-era' && next === 'Suspended') {
      toast.error('Cannot suspend primary platform organization')
      return
    }
    if (!window.confirm(`${next === 'Suspended' ? 'Suspend' : 'Activate'} ${org.name}?`)) return
    setBusy(true)
    try {
      await api('sa_update_org', { org_id: org.id, status: next })
      toast.success(`${org.name} is now ${next}`)
      await qc.invalidateQueries({ queryKey: ['sa_stats'] })
    } catch (ex) { toast.error((ex as Error).message) } finally { setBusy(false) }
  }

  const totals = data?.totals || { companies: 0, active: 0, suspended: 0, users: 0, tasks: 0 }
  const orgs = data?.organizations || []
  const intg = data?.integrations

  return (
    <div className="fade-in v32-page">
      <PageTitle
        title="Platform Super Admin"
        description="Manage multiple companies, plans, user limits, Aakash SMS & Gemini AI integrations."
        action={<Btn onClick={() => setOpen(true)}><Plus size={16} /> New Company</Btn>}
      />

      {isError && <div className="error-box">{(error as Error)?.message}</div>}

      <div className="v32-metrics">
        <Card><span>Total Companies</span><strong>{totals.companies}</strong></Card>
        <Card><span>Active Workspaces</span><strong>{totals.active}</strong></Card>
        <Card><span>Total Users</span><strong>{totals.users}</strong></Card>
        <Card><span>Total Tasks</span><strong>{totals.tasks}</strong></Card>
      </div>

      <Card className="v32-card">
        <h3><ShieldCheck size={18} /> Platform Integration Status</h3>
        <div className="action-grid" style={{ flexWrap: 'wrap' }}>
          <Badge value={intg?.aakash_sms ? 'Completed' : 'Pending'}>
            <MessageSquare size={12} style={{ marginRight: 5 }} /> Aakash SMS: {intg?.aakash_sms ? 'Connected' : 'Add AAKASH_SMS_TOKEN'}
          </Badge>
          <Badge value={intg?.gemini_ai ? 'Completed' : 'Pending'}>
            <Sparkles size={12} style={{ marginRight: 5 }} /> Gemini AI: {intg?.gemini_ai ? 'Connected' : 'Add GEMINI_API_KEY'}
          </Badge>
          <Badge value={intg?.turnstile ? 'Completed' : 'Pending'}>
            Turnstile Bot Guard: {intg?.turnstile ? 'Connected' : 'Optional'}
          </Badge>
        </div>
      </Card>

      <Card className="v32-card">
        <h3><Building2 size={18} /> Companies / Tenants</h3>
        {isLoading ? <TableSkeleton rows={4} /> : orgs.length ? (
          <div className="responsive-table">
            <table>
              <thead>
                <tr><th className="th-sn">SN</th><th>Company</th><th>Plan</th><th>Users</th><th>Tasks</th><th>SMS (Month)</th><th>Status</th><th>Action</th></tr>
              </thead>
              <tbody>
                {orgs.map((o, idx) => (
                  <tr key={o.id} className="click-row">
                    <td className="td-sn">{idx + 1}</td>
                    <td><strong>{o.name}</strong><small>{o.code}</small></td>
                    <td><Badge value={o.plan}>{o.plan}</Badge></td>
                    <td>{o.user_count} / {o.max_users}</td>
                    <td>{o.task_count}</td>
                    <td>{o.sms_used_month} / {o.sms_monthly_limit}</td>
                    <td><Badge value={o.status === 'Active' ? 'Completed' : 'Overdue'}>{o.status}</Badge></td>
                    <td>
                      <Btn variant={o.status === 'Active' ? 'danger' : 'secondary'} loading={busy} onClick={() => void toggleStatus(o)}>
                        {o.status === 'Active' ? <><PauseCircle size={15} /> Suspend</> : <><PlayCircle size={15} /> Activate</>}
                      </Btn>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <Empty title="No companies yet" />}
      </Card>

      <Surface
        open={open}
        onOpenChange={setOpen}
        title="Create New Company Workspace"
        description="Creates an isolated tenant, Head Office branch, and Company Admin login."
        footer={<><Btn variant="secondary" onClick={() => setOpen(false)}>Cancel</Btn><Btn type="submit" form="sa-org-form" loading={busy}>Create Company</Btn></>}
      >
        <form id="sa-org-form" className="form-stack" onSubmit={createOrg}>
          <div className="form-grid">
            <Field label="Company Name"><TextInput required minLength={2} placeholder="e.g. Himalaya Traders" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
            <Field label="Company Code"><TextInput required minLength={2} placeholder="HIMALAYA" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })} /></Field>
            <Field label="Plan">
              <Select value={form.plan} onChange={(e) => setForm({ ...form, plan: e.target.value })}>
                <option>Trial</option><option>Basic</option><option>Pro</option><option>Enterprise</option>
              </Select>
            </Field>
            <Field label="Max Users"><TextInput type="number" min={5} max={2000} value={form.max_users} onChange={(e) => setForm({ ...form, max_users: e.target.value })} /></Field>
            <Field label="Monthly SMS Limit"><TextInput type="number" min={0} max={50000} value={form.sms_monthly_limit} onChange={(e) => setForm({ ...form, sms_monthly_limit: e.target.value })} /></Field>
            <Field label="Company Admin Name"><TextInput required placeholder="Full Name" value={form.admin_name} onChange={(e) => setForm({ ...form, admin_name: e.target.value })} /></Field>
            <Field label="Company Admin Email"><TextInput type="email" required placeholder="owner@company.com" value={form.admin_email} onChange={(e) => setForm({ ...form, admin_email: e.target.value })} /></Field>
            <Field label="Admin Mobile (Optional, for SMS)"><TextInput type="tel" placeholder="98XXXXXXXX" value={form.admin_phone} onChange={(e) => setForm({ ...form, admin_phone: e.target.value })} /></Field>
          </div>
          <label className="check-member">
            <input type="checkbox" checked={form.send_sms} onChange={(e) => setForm({ ...form, send_sms: e.target.checked })} />
            <span><strong>Send welcome SMS via Aakash SMS</strong><small>Requires AAKASH_SMS_TOKEN configured on Cloudflare Worker.</small></span>
          </label>
        </form>
      </Surface>

      <Surface
        size="compact"
        open={Boolean(cred)}
        onOpenChange={(v) => !v && setCred(null)}
        title="Company Admin Credentials"
        description={`Share these once with ${cred?.company || ''}`}
      >
        {cred && (
          <div className="temporary-secret">
            <small>Email</small>
            <strong style={{ fontSize: 16, letterSpacing: 0 }}>{cred.email}</strong>
            <small>Temporary Password</small>
            <strong>{cred.password}</strong>
            <Btn onClick={() => { void navigator.clipboard.writeText(`Company: ${cred.company}\nEmail: ${cred.email}\nPassword: ${cred.password}`); toast.success('Copied credentials') }}>
              <Copy size={16} /> Copy Credentials
            </Btn>
          </div>
        )}
      </Surface>
    </div>
  )
}
