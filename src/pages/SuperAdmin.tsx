import { useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Building2, Copy, KeyRound, MessageSquare, PauseCircle, PlayCircle,
  Plus, ShieldCheck, Sliders, Sparkles, ToggleRight, Users, UserPlus, RefreshCw,
} from 'lucide-react'
import { toast } from 'sonner'
import { api } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { ORG_FEATURE_META, hasOrgFeature } from '../lib/types'
import { Badge, Btn, Card, Empty, Field, PageTitle, Select, Surface, TableSkeleton, TextInput } from '../components/UI'

type OrgRow = {
  id: string; code: string; name: string; plan: string; status: string
  max_users: number; max_workspaces: number; max_projects: number
  max_storage_mb: number; max_file_size_mb: number
  sms_monthly_limit: number; ai_monthly_limit: number
  max_biometric_devices: number; max_office_locations: number
  sms_enabled: boolean; ai_enabled: boolean; expires_at?: string | null
  features?: Record<string, boolean>
  user_count: number; workspace_count: number; project_count: number
  task_count: number; sms_used_month: number; ai_used_month: number
  storage_used_mb: number; biometric_count: number; location_count: number
  created_at: string
}
type SaStats = {
  organizations: OrgRow[]
  integrations: { aakash_sms: boolean; gemini_ai: boolean; turnstile: boolean }
  totals: { companies: number; active: number; suspended: number; users: number; tasks: number }
}
type GlobalUser = {
  id: string; org_id: string; org_name?: string; org_code?: string
  user_code: string; full_name: string; email: string; phone: string | null
  role: string; is_super_admin: boolean; status: string; has_pin: boolean; created_at: string
}

const STARTER_DEFAULTS = {
  max_workspaces: '2',
  max_projects: '5',
  max_users: '5',
  max_storage_mb: '100',
  max_file_size_mb: '10',
  sms_monthly_limit: '50',
  ai_monthly_limit: '50',
  max_biometric_devices: '1',
  max_office_locations: '1',
}

export default function SuperAdmin() {
  const { profile } = useAuth()
  const qc = useQueryClient()
  const [tab, setTab] = useState<'orgs' | 'users' | 'integrations'>('orgs')
  const [openCreate, setOpenCreate] = useState(false)
  const [openUserModal, setOpenUserModal] = useState(false)
  const [editQuotaOrg, setEditQuotaOrg] = useState<OrgRow | null>(null)
  const [editFeatureOrg, setEditFeatureOrg] = useState<OrgRow | null>(null)
  const [featureDraft, setFeatureDraft] = useState<Record<string, boolean>>({})
  const [quotaDraft, setQuotaDraft] = useState<Record<string, string | boolean>>({})
  const [busy, setBusy] = useState(false)
  const [userSearch, setUserSearch] = useState('')
  const [cred, setCred] = useState<{ email: string; password: string; company: string } | null>(null)
  const [form, setForm] = useState({
    name: '', code: '', plan: 'Trial', ...STARTER_DEFAULTS,
    admin_name: '', admin_email: '', admin_phone: '', send_sms: false,
  })
  const [uForm, setUForm] = useState({ org_id: 'org-global-era', full_name: '', email: '', phone: '', role: 'staff', designation: '' })

  const { data, isLoading, isError, error } = useQuery({
    queryKey: ['sa_stats'],
    queryFn: () => api<SaStats>('sa_stats'),
    enabled: Boolean(profile?.is_super_admin),
  })
  const { data: uData, isLoading: uLoading } = useQuery({
    queryKey: ['sa_list_users'],
    queryFn: () => api<{ users: GlobalUser[] }>('sa_list_users'),
    enabled: Boolean(profile?.is_super_admin) && tab === 'users',
  })
  const { data: otaData } = useQuery({
    queryKey: ['sa_get_ota'],
    queryFn: () => api<{ release: { version: string; build_number: number; force_update: boolean; apk_url: string; release_notes: string; updated_at?: string } }>('sa_get_ota'),
    enabled: Boolean(profile?.is_super_admin) && tab === 'integrations',
  })
  const [otaDraft, setOtaDraft] = useState<{ version: string; build_number: string; apk_url: string; release_notes: string; force_update: boolean } | null>(null)
  const ota = otaDraft || (otaData?.release ? {
    version: otaData.release.version,
    build_number: String(otaData.release.build_number),
    apk_url: otaData.release.apk_url,
    release_notes: otaData.release.release_notes,
    force_update: Boolean(otaData.release.force_update),
  } : { version: '2.1.0', build_number: '3', apk_url: 'https://github.com/globalgemss/globalera-taskms/actions', release_notes: '', force_update: false })

  const filteredUsers = useMemo(() => {
    const list = uData?.users || []
    const q = userSearch.trim().toLowerCase()
    if (!q) return list
    return list.filter((u) =>
      `${u.full_name} ${u.email} ${u.phone || ''} ${u.org_name || ''} ${u.role}`.toLowerCase().includes(q)
    )
  }, [uData?.users, userSearch])

  if (!profile?.is_super_admin) {
    return <Card><Empty title="Super Admin Access Required" description="This platform console is only available to the Super Admin." /></Card>
  }

  function openQuotas(o: OrgRow) {
    setEditQuotaOrg(o)
    setQuotaDraft({
      plan: o.plan,
      max_workspaces: String(o.max_workspaces ?? 2),
      max_projects: String(o.max_projects ?? 5),
      max_users: String(o.max_users ?? 5),
      max_storage_mb: String(o.max_storage_mb ?? 100),
      max_file_size_mb: String(o.max_file_size_mb ?? 10),
      sms_monthly_limit: String(o.sms_monthly_limit ?? 50),
      ai_monthly_limit: String(o.ai_monthly_limit ?? 50),
      max_biometric_devices: String(o.max_biometric_devices ?? 1),
      max_office_locations: String(o.max_office_locations ?? 1),
      expires_at: o.expires_at ? o.expires_at.slice(0, 10) : '',
      sms_enabled: Boolean(o.sms_enabled),
      ai_enabled: Boolean(o.ai_enabled),
    })
  }

  function openFeatures(o: OrgRow) {
    setEditFeatureOrg(o)
    const draft: Record<string, boolean> = {}
    for (const f of ORG_FEATURE_META) draft[f.key] = hasOrgFeature(o.features, f.key)
    setFeatureDraft(draft)
  }

  async function saveQuotas(e: React.FormEvent) {
    e.preventDefault()
    if (!editQuotaOrg) return
    setBusy(true)
    try {
      await api('sa_update_org', { org_id: editQuotaOrg.id, ...quotaDraft })
      toast.success(`Quotas updated for ${editQuotaOrg.name}`)
      setEditQuotaOrg(null)
      await qc.invalidateQueries({ queryKey: ['sa_stats'] })
    } catch (ex) { toast.error((ex as Error).message) } finally { setBusy(false) }
  }

  async function saveFeatures() {
    if (!editFeatureOrg) return
    setBusy(true)
    try {
      await api('sa_update_org', { org_id: editFeatureOrg.id, features: featureDraft })
      toast.success(`Modules updated for ${editFeatureOrg.name}`)
      setEditFeatureOrg(null)
      await qc.invalidateQueries({ queryKey: ['sa_stats'] })
    } catch (ex) { toast.error((ex as Error).message) } finally { setBusy(false) }
  }

  async function createOrg(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    try {
      const res = await api<{ organization: { name: string }; admin: { email: string; temporary_password: string } }>('sa_create_org', {
        name: form.name, code: form.code, plan: form.plan,
        max_workspaces: Number(form.max_workspaces),
        max_projects: Number(form.max_projects),
        max_users: Number(form.max_users),
        max_storage_mb: Number(form.max_storage_mb),
        max_file_size_mb: Number(form.max_file_size_mb),
        sms_monthly_limit: Number(form.sms_monthly_limit),
        ai_monthly_limit: Number(form.ai_monthly_limit),
        max_biometric_devices: Number(form.max_biometric_devices),
        max_office_locations: Number(form.max_office_locations),
        admin_name: form.admin_name, admin_email: form.admin_email, admin_phone: form.admin_phone, send_sms: form.send_sms,
      })
      toast.success(`Company "${res.organization.name}" created`)
      setCred({ company: res.organization.name, email: res.admin.email, password: res.admin.temporary_password })
      setOpenCreate(false)
      setForm({ name: '', code: '', plan: 'Trial', ...STARTER_DEFAULTS, admin_name: '', admin_email: '', admin_phone: '', send_sms: false })
      await qc.invalidateQueries({ queryKey: ['sa_stats'] })
    } catch (ex) { toast.error((ex as Error).message) } finally { setBusy(false) }
  }

  async function createGlobalUser(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    try {
      const res = await api<{ user: { full_name: string; email: string }; temporary_password: string }>('sa_create_user', uForm)
      toast.success(`User "${res.user.full_name}" created`)
      setCred({ company: uData?.users?.find((x) => x.org_id === uForm.org_id)?.org_name || 'Organization', email: res.user.email, password: res.temporary_password })
      setOpenUserModal(false)
      setUForm({ org_id: 'org-global-era', full_name: '', email: '', phone: '', role: 'staff', designation: '' })
      await Promise.all([qc.invalidateQueries({ queryKey: ['sa_list_users'] }), qc.invalidateQueries({ queryKey: ['sa_stats'] })])
    } catch (ex) { toast.error((ex as Error).message) } finally { setBusy(false) }
  }

  async function updateGlobalUser(u: GlobalUser, payload: Record<string, unknown>, label: string) {
    setBusy(true)
    try {
      const res = await api<{ temporary_password?: string }>('sa_update_user', { user_id: u.id, ...payload })
      toast.success(`${label}: ${u.full_name}`)
      if (res.temporary_password) setCred({ company: u.org_name || 'User', email: u.email, password: res.temporary_password })
      await qc.invalidateQueries({ queryKey: ['sa_list_users'] })
    } catch (ex) { toast.error((ex as Error).message) } finally { setBusy(false) }
  }

  async function toggleStatus(org: OrgRow) {
    const next = org.status === 'Active' ? 'Suspended' : 'Active'
    if (org.id === 'org-global-era' && next === 'Suspended') { toast.error('Cannot suspend primary platform organization'); return }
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

  const groups = Array.from(new Set(ORG_FEATURE_META.map((f) => f.group)))

  return (
    <div className="fade-in v32-page">
      <PageTitle
        title="Platform Super Admin"
        description="Multi-tenant SaaS control: organizations, 9 resource quotas, 15 module toggles & global users."
        action={
          <div style={{ display: 'flex', gap: 8 }}>
            <Btn variant="secondary" onClick={() => setOpenUserModal(true)}><UserPlus size={16} /> New User</Btn>
            <Btn onClick={() => setOpenCreate(true)}><Plus size={16} /> New Company</Btn>
          </div>
        }
      />

      {isError && <div className="error-box">{(error as Error)?.message}</div>}

      <div className="v32-metrics">
        <Card><span>Total Companies</span><strong>{totals.companies}</strong></Card>
        <Card><span>Active Tenants</span><strong>{totals.active}</strong></Card>
        <Card><span>Total Users</span><strong>{totals.users}</strong></Card>
        <Card><span>Total Tasks</span><strong>{totals.tasks}</strong></Card>
      </div>

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
        <Btn variant={tab === 'orgs' ? 'primary' : 'secondary'} onClick={() => setTab('orgs')}><Building2 size={15} /> Companies & Quotas ({orgs.length})</Btn>
        <Btn variant={tab === 'users' ? 'primary' : 'secondary'} onClick={() => setTab('users')}><Users size={15} /> Global Users</Btn>
        <Btn variant={tab === 'integrations' ? 'primary' : 'secondary'} onClick={() => setTab('integrations')}><ShieldCheck size={15} /> Integrations</Btn>
      </div>

      {tab === 'orgs' && (
        <Card className="v32-card">
          <h3><Building2 size={18} /> Companies / Tenants & Live Usage Meters</h3>
          {isLoading ? <TableSkeleton rows={4} /> : orgs.length ? (
            <div className="responsive-table">
              <table>
                <thead>
                  <tr>
                    <th className="th-sn">SN</th><th>Company</th><th>Plan</th>
                    <th>Workspaces</th><th>Projects</th><th>Users</th>
                    <th>Storage</th><th>SMS / AI (mo)</th><th>Bio / GPS</th><th>Status</th><th>Controls</th>
                  </tr>
                </thead>
                <tbody>
                  {orgs.map((o, idx) => {
                    const enabledCount = ORG_FEATURE_META.filter((f) => hasOrgFeature(o.features, f.key)).length
                    return (
                      <tr key={o.id} className="click-row">
                        <td className="td-sn">{idx + 1}</td>
                        <td><strong>{o.name}</strong><small>{o.code} · {enabledCount}/15 modules</small></td>
                        <td><Badge value={o.plan}>{o.plan}</Badge></td>
                        <td>{o.workspace_count} / {o.max_workspaces ?? 2}</td>
                        <td>{o.project_count} / {o.max_projects ?? 5}</td>
                        <td>{o.user_count} / {o.max_users ?? 5}</td>
                        <td>{o.storage_used_mb} / {o.max_storage_mb ?? 100} MB</td>
                        <td>{o.sms_used_month}/{o.sms_monthly_limit ?? 50} · {o.ai_used_month}/{o.ai_monthly_limit ?? 50}</td>
                        <td>{o.biometric_count}/{o.max_biometric_devices ?? 1} · {o.location_count}/{o.max_office_locations ?? 1}</td>
                        <td><Badge value={o.status === 'Active' ? 'Completed' : 'Overdue'}>{o.status}</Badge></td>
                        <td>
                          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                            <Btn variant="secondary" onClick={() => openQuotas(o)}><Sliders size={14} /> Quotas</Btn>
                            <Btn variant="secondary" onClick={() => openFeatures(o)}><ToggleRight size={14} /> Modules</Btn>
                            <Btn variant={o.status === 'Active' ? 'danger' : 'secondary'} loading={busy} onClick={() => void toggleStatus(o)}>
                              {o.status === 'Active' ? <PauseCircle size={14} /> : <PlayCircle size={14} />}
                            </Btn>
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          ) : <Empty title="No companies yet" />}
        </Card>
      )}

      {tab === 'users' && (
        <Card className="v32-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginBottom: 12 }}>
            <h3 style={{ margin: 0 }}><Users size={18} /> Global Users (All Companies)</h3>
            <TextInput style={{ maxWidth: 260 }} placeholder="Search name, phone, email, org..." value={userSearch} onChange={(e) => setUserSearch(e.target.value)} />
          </div>
          {uLoading ? <TableSkeleton rows={5} /> : filteredUsers.length ? (
            <div className="responsive-table">
              <table>
                <thead>
                  <tr><th className="th-sn">SN</th><th>Name</th><th>Organization</th><th>Phone / Email</th><th>Role</th><th>PIN</th><th>Status</th><th>Actions</th></tr>
                </thead>
                <tbody>
                  {filteredUsers.map((u, idx) => (
                    <tr key={u.id}>
                      <td className="td-sn">{idx + 1}</td>
                      <td><strong>{u.full_name}</strong><small>{u.user_code} {u.is_super_admin ? '· SUPER ADMIN' : ''}</small></td>
                      <td>{u.org_name || u.org_id}</td>
                      <td><div>{u.phone || '—'}</div><small>{u.email}</small></td>
                      <td>
                        {u.is_super_admin ? <Badge value="Urgent">Super Admin</Badge> : (
                          <Select value={u.role} onChange={(e) => void updateGlobalUser(u, { role: e.target.value }, 'Role updated')}>
                            <option value="admin">Admin</option><option value="manager">Manager</option><option value="staff">Staff</option>
                          </Select>
                        )}
                      </td>
                      <td><Badge value={u.has_pin ? 'Completed' : 'Pending'}>{u.has_pin ? 'Set' : 'Not set'}</Badge></td>
                      <td><Badge value={u.status === 'Active' ? 'Completed' : 'Overdue'}>{u.status}</Badge></td>
                      <td>
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                          {u.has_pin && <Btn variant="secondary" onClick={() => void updateGlobalUser(u, { reset_pin: true }, 'PIN cleared')}><RefreshCw size={13} /> Reset PIN</Btn>}
                          <Btn variant="secondary" onClick={() => void updateGlobalUser(u, { reset_password: true }, 'Password reset')}><KeyRound size={13} /> Pass</Btn>
                          {!u.is_super_admin && (
                            <Btn variant={u.status === 'Active' ? 'danger' : 'secondary'} onClick={() => void updateGlobalUser(u, { status: u.status === 'Active' ? 'Inactive' : 'Active' }, 'Status changed')}>
                              {u.status === 'Active' ? 'Disable' : 'Enable'}
                            </Btn>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <Empty title="No users found" />}
        </Card>
      )}

      {tab === 'integrations' && (
        <div className="form-stack">
          <Card className="v32-card">
            <h3><ShieldCheck size={18} /> Platform Integration Status</h3>
            <div className="action-grid" style={{ flexWrap: 'wrap' }}>
              <Badge value={intg?.aakash_sms ? 'Completed' : 'Pending'}><MessageSquare size={12} style={{ marginRight: 5 }} /> Aakash SMS: {intg?.aakash_sms ? 'Connected' : 'Add AAKASH_SMS_TOKEN'}</Badge>
              <Badge value={intg?.gemini_ai ? 'Completed' : 'Pending'}><Sparkles size={12} style={{ marginRight: 5 }} /> Gemini AI: {intg?.gemini_ai ? 'Connected' : 'Add GEMINI_API_KEY'}</Badge>
              <Badge value={intg?.turnstile ? 'Completed' : 'Pending'}>Turnstile Bot Guard: {intg?.turnstile ? 'Connected' : 'Optional'}</Badge>
            </div>
          </Card>
          <Card className="v32-card">
            <h3><RefreshCw size={18} /> Android App Auto-Update (OTA) Release Control</h3>
            <p style={{ fontSize: 13, opacity: 0.75, marginTop: -6 }}>Mobile apps automatically check this version on startup. Increase Build Number to push an update prompt to all phones.</p>
            <div className="form-grid">
              <Field label="Latest Version"><TextInput value={ota.version} onChange={(e) => setOtaDraft({ ...ota, version: e.target.value })} placeholder="2.1.0" /></Field>
              <Field label="Build Number (Integer)"><TextInput type="number" min={1} value={ota.build_number} onChange={(e) => setOtaDraft({ ...ota, build_number: e.target.value })} /></Field>
              <Field label="APK Download URL"><TextInput value={ota.apk_url} onChange={(e) => setOtaDraft({ ...ota, apk_url: e.target.value })} placeholder="https://.../app-release.apk" /></Field>
              <Field label="Release Notes"><TextInput value={ota.release_notes} onChange={(e) => setOtaDraft({ ...ota, release_notes: e.target.value })} placeholder="What's new in this update?" /></Field>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 12, flexWrap: 'wrap', gap: 10 }}>
              <label className="check-member">
                <input type="checkbox" checked={ota.force_update} onChange={(e) => setOtaDraft({ ...ota, force_update: e.target.checked })} />
                <span><strong>Force Update</strong><small>Blocks dismissing the update dialog on older apps.</small></span>
              </label>
              <Btn loading={busy} onClick={async () => {
                setBusy(true)
                try {
                  await api('sa_update_ota', { version: ota.version, build_number: Number(ota.build_number), apk_url: ota.apk_url, release_notes: ota.release_notes, force_update: ota.force_update })
                  toast.success(`OTA release v${ota.version} (build ${ota.build_number}) published!`)
                  setOtaDraft(null)
                  await qc.invalidateQueries({ queryKey: ['sa_get_ota'] })
                } catch (ex) { toast.error((ex as Error).message) } finally { setBusy(false) }
              }}>Publish OTA Release</Btn>
            </div>
          </Card>
        </div>
      )}

      {/* EDIT 9 QUOTAS MODAL */}
      <Surface
        open={Boolean(editQuotaOrg)}
        onOpenChange={(v) => !v && setEditQuotaOrg(null)}
        title={`Quotas & Limits — ${editQuotaOrg?.name || ''}`}
        description="Starter default: 2 Workspaces · 5 Projects · 5 Users · 100 MB · 10 MB/file · 50 SMS · 50 AI · 1 Bio · 1 GPS"
        footer={<><Btn variant="secondary" onClick={() => setEditQuotaOrg(null)}>Cancel</Btn><Btn type="submit" form="sa-quota-form" loading={busy}>Save Quotas</Btn></>}
      >
        <form id="sa-quota-form" className="form-stack" onSubmit={saveQuotas}>
          <div className="form-grid">
            <Field label="Plan">
              <Select value={String(quotaDraft.plan || 'Trial')} onChange={(e) => setQuotaDraft({ ...quotaDraft, plan: e.target.value })}>
                <option>Trial</option><option>Basic</option><option>Pro</option><option>Enterprise</option>
              </Select>
            </Field>
            <Field label="Plan Expiry Date"><TextInput type="date" value={String(quotaDraft.expires_at || '')} onChange={(e) => setQuotaDraft({ ...quotaDraft, expires_at: e.target.value })} /></Field>
            <Field label="Max Workspaces"><TextInput type="number" min={1} value={String(quotaDraft.max_workspaces || '')} onChange={(e) => setQuotaDraft({ ...quotaDraft, max_workspaces: e.target.value })} /></Field>
            <Field label="Max Projects"><TextInput type="number" min={1} value={String(quotaDraft.max_projects || '')} onChange={(e) => setQuotaDraft({ ...quotaDraft, max_projects: e.target.value })} /></Field>
            <Field label="Max Users / Staff"><TextInput type="number" min={1} value={String(quotaDraft.max_users || '')} onChange={(e) => setQuotaDraft({ ...quotaDraft, max_users: e.target.value })} /></Field>
            <Field label="Max Drive Storage (MB)"><TextInput type="number" min={10} value={String(quotaDraft.max_storage_mb || '')} onChange={(e) => setQuotaDraft({ ...quotaDraft, max_storage_mb: e.target.value })} /></Field>
            <Field label="Max Single File Size (MB)"><TextInput type="number" min={1} value={String(quotaDraft.max_file_size_mb || '')} onChange={(e) => setQuotaDraft({ ...quotaDraft, max_file_size_mb: e.target.value })} /></Field>
            <Field label="Monthly SMS Limit"><TextInput type="number" min={0} value={String(quotaDraft.sms_monthly_limit || '')} onChange={(e) => setQuotaDraft({ ...quotaDraft, sms_monthly_limit: e.target.value })} /></Field>
            <Field label="Monthly AI Limit"><TextInput type="number" min={0} value={String(quotaDraft.ai_monthly_limit || '')} onChange={(e) => setQuotaDraft({ ...quotaDraft, ai_monthly_limit: e.target.value })} /></Field>
            <Field label="Max Biometric Devices"><TextInput type="number" min={0} value={String(quotaDraft.max_biometric_devices || '')} onChange={(e) => setQuotaDraft({ ...quotaDraft, max_biometric_devices: e.target.value })} /></Field>
            <Field label="Max Office GPS Locations"><TextInput type="number" min={0} value={String(quotaDraft.max_office_locations || '')} onChange={(e) => setQuotaDraft({ ...quotaDraft, max_office_locations: e.target.value })} /></Field>
          </div>
          <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
            <label className="check-member"><input type="checkbox" checked={Boolean(quotaDraft.sms_enabled)} onChange={(e) => setQuotaDraft({ ...quotaDraft, sms_enabled: e.target.checked })} /><span><strong>SMS Enabled</strong></span></label>
            <label className="check-member"><input type="checkbox" checked={Boolean(quotaDraft.ai_enabled)} onChange={(e) => setQuotaDraft({ ...quotaDraft, ai_enabled: e.target.checked })} /><span><strong>Gemini AI Enabled</strong></span></label>
          </div>
        </form>
      </Surface>

      {/* EDIT 15 FEATURE TOGGLES MODAL */}
      <Surface
        open={Boolean(editFeatureOrg)}
        onOpenChange={(v) => !v && setEditFeatureOrg(null)}
        title={`15 Module Toggles — ${editFeatureOrg?.name || ''}`}
        description="Disabled modules are hidden immediately from this organization's sidebar."
        footer={<><Btn variant="secondary" onClick={() => setEditFeatureOrg(null)}>Cancel</Btn><Btn loading={busy} onClick={() => void saveFeatures()}>Save Modules</Btn></>}
      >
        <div className="form-stack">
          {groups.map((grp) => (
            <div key={grp}>
              <h4 style={{ margin: '8px 0', fontSize: 13, opacity: 0.75 }}>{grp}</h4>
              <div className="form-grid">
                {ORG_FEATURE_META.filter((f) => f.group === grp).map((f) => (
                  <label key={f.key} className="check-member" style={{ padding: '8px 10px', border: '1px solid var(--border,#e5e7eb)', borderRadius: 10 }}>
                    <input type="checkbox" checked={Boolean(featureDraft[f.key])} onChange={(e) => setFeatureDraft({ ...featureDraft, [f.key]: e.target.checked })} />
                    <span><strong>{f.label}</strong><small>{f.key}</small></span>
                  </label>
                ))}
              </div>
            </div>
          ))}
        </div>
      </Surface>

      {/* CREATE ORG MODAL */}
      <Surface
        open={openCreate}
        onOpenChange={setOpenCreate}
        title="Create New Company Workspace"
        description="Starts with Starter Plan limits (2 Workspaces · 5 Projects · 5 Users · 100 MB · 50 SMS · 50 AI · 1 Bio · 1 GPS)."
        footer={<><Btn variant="secondary" onClick={() => setOpenCreate(false)}>Cancel</Btn><Btn type="submit" form="sa-org-form" loading={busy}>Create Company</Btn></>}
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
            <Field label="Max Workspaces"><TextInput type="number" min={1} value={form.max_workspaces} onChange={(e) => setForm({ ...form, max_workspaces: e.target.value })} /></Field>
            <Field label="Max Projects"><TextInput type="number" min={1} value={form.max_projects} onChange={(e) => setForm({ ...form, max_projects: e.target.value })} /></Field>
            <Field label="Max Users"><TextInput type="number" min={1} value={form.max_users} onChange={(e) => setForm({ ...form, max_users: e.target.value })} /></Field>
            <Field label="Storage Limit (MB)"><TextInput type="number" min={10} value={form.max_storage_mb} onChange={(e) => setForm({ ...form, max_storage_mb: e.target.value })} /></Field>
            <Field label="Monthly SMS Limit"><TextInput type="number" min={0} value={form.sms_monthly_limit} onChange={(e) => setForm({ ...form, sms_monthly_limit: e.target.value })} /></Field>
            <Field label="Monthly AI Limit"><TextInput type="number" min={0} value={form.ai_monthly_limit} onChange={(e) => setForm({ ...form, ai_monthly_limit: e.target.value })} /></Field>
            <Field label="Max Biometric Devices"><TextInput type="number" min={0} value={form.max_biometric_devices} onChange={(e) => setForm({ ...form, max_biometric_devices: e.target.value })} /></Field>
            <Field label="Max GPS Locations"><TextInput type="number" min={0} value={form.max_office_locations} onChange={(e) => setForm({ ...form, max_office_locations: e.target.value })} /></Field>
            <Field label="Company Admin Name"><TextInput required placeholder="Full Name" value={form.admin_name} onChange={(e) => setForm({ ...form, admin_name: e.target.value })} /></Field>
            <Field label="Company Admin Email"><TextInput type="email" required placeholder="owner@company.com" value={form.admin_email} onChange={(e) => setForm({ ...form, admin_email: e.target.value })} /></Field>
            <Field label="Admin Mobile (OTP / SMS)"><TextInput type="tel" placeholder="98XXXXXXXX" value={form.admin_phone} onChange={(e) => setForm({ ...form, admin_phone: e.target.value })} /></Field>
          </div>
          <label className="check-member">
            <input type="checkbox" checked={form.send_sms} onChange={(e) => setForm({ ...form, send_sms: e.target.checked })} />
            <span><strong>Send welcome SMS via Aakash SMS</strong></span>
          </label>
        </form>
      </Surface>

      {/* CREATE GLOBAL USER MODAL */}
      <Surface
        open={openUserModal}
        onOpenChange={setOpenUserModal}
        title="Create User (Any Organization)"
        description="Super Admin can create Org Admins, Managers or Staff across any organization."
        footer={<><Btn variant="secondary" onClick={() => setOpenUserModal(false)}>Cancel</Btn><Btn type="submit" form="sa-user-form" loading={busy}>Create User</Btn></>}
      >
        <form id="sa-user-form" className="form-stack" onSubmit={createGlobalUser}>
          <div className="form-grid">
            <Field label="Organization">
              <Select value={uForm.org_id} onChange={(e) => setUForm({ ...uForm, org_id: e.target.value })}>
                {orgs.map((o) => <option key={o.id} value={o.id}>{o.name} ({o.code})</option>)}
              </Select>
            </Field>
            <Field label="Role">
              <Select value={uForm.role} onChange={(e) => setUForm({ ...uForm, role: e.target.value })}>
                <option value="admin">Org Admin</option><option value="manager">Manager</option><option value="staff">Staff</option>
              </Select>
            </Field>
            <Field label="Full Name"><TextInput required placeholder="Full Name" value={uForm.full_name} onChange={(e) => setUForm({ ...uForm, full_name: e.target.value })} /></Field>
            <Field label="Phone Number (for OTP Login)"><TextInput type="tel" placeholder="98XXXXXXXX" value={uForm.phone} onChange={(e) => setUForm({ ...uForm, phone: e.target.value })} /></Field>
            <Field label="Email"><TextInput type="email" placeholder="user@company.com" value={uForm.email} onChange={(e) => setUForm({ ...uForm, email: e.target.value })} /></Field>
            <Field label="Designation"><TextInput placeholder="e.g. Coordinator" value={uForm.designation} onChange={(e) => setUForm({ ...uForm, designation: e.target.value })} /></Field>
          </div>
        </form>
      </Surface>

      {/* CREDENTIALS DIALOG */}
      <Surface size="compact" open={Boolean(cred)} onOpenChange={(v) => !v && setCred(null)} title="Login Credentials" description={`Share these once with ${cred?.company || ''}`}>
        {cred && (
          <div className="temporary-secret">
            <small>Email</small><strong style={{ fontSize: 16, letterSpacing: 0 }}>{cred.email}</strong>
            <small>Temporary Password</small><strong>{cred.password}</strong>
            <Btn onClick={() => { void navigator.clipboard.writeText(`Company: ${cred.company}\nEmail: ${cred.email}\nPassword: ${cred.password}`); toast.success('Copied credentials') }}>
              <Copy size={16} /> Copy Credentials
            </Btn>
          </div>
        )}
      </Surface>
    </div>
  )
}
