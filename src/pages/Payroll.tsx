import { useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Building2,
  Droplets,
  Lock,
  Plus,
  Printer,
  RefreshCw,
  Sparkles,
  Wallet,
  Wifi,
  Zap,
  Edit3,
  CheckCircle2,
  MessageSquare,
} from 'lucide-react'
import { toast } from 'sonner'
import { api } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { useI18n } from '../lib/i18n'
import { Badge, Btn, Card, Empty, Field, Loader, PageTitle, Select, Surface, TextInput } from '../components/UI'

type FiscalYear = {
  id: string
  label: string
  bs_start_year: number
  start_date: string
  end_date: string
  status: 'Open' | 'Closed'
  closed_at?: string | null
}

type StaffLite = {
  id: string
  user_code: string
  full_name: string
  role: string
  designation: string | null
  phone: string | null
  status: string
}

type SalaryProfile = {
  id: string
  user_id: string
  basic_salary: number
  allowance: number
  tax_percent: number
  payment_account: string | null
}

type PayrollEntry = {
  id: string
  fiscal_year_id: string
  user_id: string
  month_no: number
  month_name: string
  working_days: number
  present_days: number
  approved_leave_days: number
  absent_days: number
  basic_salary: number
  allowance: number
  absent_deduction: number
  manual_deduction: number
  deduction_note: string | null
  bonus: number
  bonus_note: string | null
  tax_amount: number
  net_payable: number
  paid_amount: number
  status: 'Pending' | 'Partial' | 'Paid'
  payment_method: string | null
  paid_at: string | null
  reference_note: string | null
}

type RentAgreement = {
  id: string
  property_name: string
  landlord_name: string | null
  landlord_phone: string | null
  monthly_rent: number
  deposit_amount: number
  tds_percent: number
  annual_increment_pct: number
  due_day: number
  status: 'Active' | 'Inactive'
}

type RentEntry = {
  id: string
  fiscal_year_id: string
  agreement_id: string
  month_no: number
  month_name: string
  rent_amount: number
  tds_amount: number
  electricity_amount: number
  water_amount: number
  internet_amount: number
  other_amount: number
  other_note: string | null
  total_payable: number
  paid_amount: number
  status: 'Pending' | 'Partial' | 'Paid'
  payment_method: string | null
  paid_at: string | null
  reference_note: string | null
}

type Overview = {
  fiscal_years: FiscalYear[]
  active_fy: FiscalYear
  months: string[]
  is_admin: boolean
  staff?: StaffLite[]
  salary_profiles?: SalaryProfile[]
  payroll_entries: PayrollEntry[]
  rent_agreements?: RentAgreement[]
  rent_entries?: RentEntry[]
}

const BS_MONTHS_NE = ['श्रावण', 'भदौ', 'असोज', 'कार्तिक', 'मंसिर', 'पुष', 'माघ', 'फाल्गुन', 'चैत', 'बैशाख', 'जेठ', 'असार']
const NPR = (n: number | undefined | null) => `रू ${Math.round(Number(n) || 0).toLocaleString('en-IN')}`

function currentShrawanMonthNo(): number {
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Kathmandu' })
  const m = Number(today.split('-')[1]) // 1..12 AD
  // July=1(Shrawan), Aug=2, ... Dec=6(Poush), Jan=7(Magh), ... Jun=12(Ashadh)
  return m >= 7 ? m - 6 : m + 6
}

export default function Payroll() {
  const { profile } = useAuth()
  const { lang, t: tr } = useI18n()
  const qc = useQueryClient()
  const [selectedFyId, setSelectedFyId] = useState('')
  const [tab, setTab] = useState<'overview' | 'payroll' | 'setup' | 'rent'>('payroll')
  const [monthNo, setMonthNo] = useState<number>(() => currentShrawanMonthNo())
  const [busy, setBusy] = useState(false)

  // Modals
  const [editPay, setEditPay] = useState<PayrollEntry | null>(null)
  const [payForm, setPayForm] = useState({ manual_deduction: 0, deduction_note: '', bonus: 0, bonus_note: '', paid_amount: 0, status: 'Pending', payment_method: 'Bank', reference_note: '' })
  const [slip, setSlip] = useState<PayrollEntry | null>(null)

  const [editSetup, setEditSetup] = useState<StaffLite | null>(null)
  const [setupForm, setSetupForm] = useState({ basic_salary: 0, allowance: 0, tax_percent: 0, payment_account: '' })

  const [agrOpen, setAgrOpen] = useState(false)
  const [agrForm, setAgrForm] = useState({ id: '', property_name: '', landlord_name: '', landlord_phone: '', monthly_rent: 0, deposit_amount: 0, tds_percent: 10, annual_increment_pct: 5, due_day: 5, status: 'Active' })

  const [editRent, setEditRent] = useState<RentEntry | null>(null)
  const [rentSlip, setRentSlip] = useState<RentEntry | null>(null)
  const [rentForm, setRentForm] = useState({ rent_amount: 0, tds_amount: 0, electricity_amount: 0, water_amount: 0, internet_amount: 0, other_amount: 0, other_note: '', paid_amount: 0, status: 'Pending', payment_method: 'Bank', reference_note: '' })

  const { data, isLoading, error } = useQuery({
    queryKey: ['payroll_overview', selectedFyId],
    queryFn: () => api<Overview>('payroll_overview', selectedFyId ? { fiscal_year_id: selectedFyId } : {}),
  })

  const refresh = () => qc.invalidateQueries({ queryKey: ['payroll_overview'] })

  const isAdmin = Boolean(data?.is_admin && profile?.role === 'admin')
  const activeFy = data?.active_fy
  const fyClosed = activeFy?.status === 'Closed'
  const months = data?.months || []
  const staffMap = useMemo(() => new Map((data?.staff || []).map((s) => [s.id, s])), [data?.staff])
  const salMap = useMemo(() => new Map((data?.salary_profiles || []).map((s) => [s.user_id, s])), [data?.salary_profiles])
  const agrMap = useMemo(() => new Map((data?.rent_agreements || []).map((a) => [a.id, a])), [data?.rent_agreements])

  const monthPayRows = useMemo(
    () => (data?.payroll_entries || []).filter((p) => p.month_no === monthNo),
    [data?.payroll_entries, monthNo],
  )
  const monthRentRows = useMemo(
    () => (data?.rent_entries || []).filter((r) => r.month_no === monthNo),
    [data?.rent_entries, monthNo],
  )

  const fySalaryTotal = (data?.payroll_entries || []).reduce((a, b) => a + Number(b.net_payable || 0), 0)
  const fySalaryPaid = (data?.payroll_entries || []).reduce((a, b) => a + Number(b.paid_amount || 0), 0)
  const fyRentTotal = (data?.rent_entries || []).reduce((a, b) => a + Number(b.total_payable || 0), 0)
  const fyRentPaid = (data?.rent_entries || []).reduce((a, b) => a + Number(b.paid_amount || 0), 0)

  const mLabel = (idx: number) => (lang === 'ne' ? BS_MONTHS_NE[idx] || months[idx] : months[idx] || BS_MONTHS_NE[idx])

  async function runGeneratePayroll() {
    if (!activeFy) return
    setBusy(true)
    try {
      const r = await api<{ generated: number; month_name: string }>('generate_payroll_month', {
        fiscal_year_id: activeFy.id,
        month_no: monthNo,
      })
      toast.success(`Payroll generated for ${r.generated} staff (${r.month_name})`)
      await refresh()
    } catch (e) { toast.error((e as Error).message) } finally { setBusy(false) }
  }

  async function runGenerateRent() {
    if (!activeFy) return
    setBusy(true)
    try {
      const r = await api<{ created: number; month_name: string }>('generate_rent_month', {
        fiscal_year_id: activeFy.id,
        month_no: monthNo,
      })
      toast.success(`${r.created} rent entries created (${r.month_name})`)
      await refresh()
    } catch (e) { toast.error((e as Error).message) } finally { setBusy(false) }
  }

  async function handleCloseFy() {
    if (!activeFy || fyClosed) return
    const ok = window.confirm(`Close Fiscal Year ${activeFy.label}?\n\nThis locks all ${activeFy.label} salary & rent records as Read-Only and automatically opens the next fiscal year (carrying forward active rent agreements & increment %).`)
    if (!ok) return
    setBusy(true)
    try {
      const r = await api<{ closed: string; next_label: string; next_fiscal_year_id: string }>('close_fiscal_year', { fiscal_year_id: activeFy.id })
      toast.success(`Closed ${r.closed} · Opened ${r.next_label}`)
      setSelectedFyId(r.next_fiscal_year_id)
      await refresh()
    } catch (e) { toast.error((e as Error).message) } finally { setBusy(false) }
  }

  function openEditPay(p: PayrollEntry) {
    setEditPay(p)
    setPayForm({
      manual_deduction: p.manual_deduction || 0,
      deduction_note: p.deduction_note || '',
      bonus: p.bonus || 0,
      bonus_note: p.bonus_note || '',
      paid_amount: p.paid_amount || p.net_payable || 0,
      status: p.status,
      payment_method: p.payment_method || 'Bank',
      reference_note: p.reference_note || '',
    })
  }

  async function savePayEdit(e: React.FormEvent) {
    e.preventDefault()
    if (!editPay) return
    setBusy(true)
    try {
      await api('update_payroll_entry', { id: editPay.id, ...payForm })
      toast.success('Payroll updated')
      setEditPay(null)
      await refresh()
    } catch (err) { toast.error((err as Error).message) } finally { setBusy(false) }
  }

  function openSetup(st: StaffLite) {
    const sp = salMap.get(st.id)
    setEditSetup(st)
    setSetupForm({
      basic_salary: sp?.basic_salary || 0,
      allowance: sp?.allowance || 0,
      tax_percent: sp?.tax_percent || 0,
      payment_account: sp?.payment_account || '',
    })
  }

  async function saveSetup(e: React.FormEvent) {
    e.preventDefault()
    if (!editSetup) return
    setBusy(true)
    try {
      await api('save_salary_profile', { user_id: editSetup.id, ...setupForm })
      toast.success(`Salary saved for ${editSetup.full_name}`)
      setEditSetup(null)
      await refresh()
    } catch (err) { toast.error((err as Error).message) } finally { setBusy(false) }
  }

  async function saveAgr(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    try {
      await api('save_rent_agreement', agrForm)
      toast.success('Rent agreement saved')
      setAgrOpen(false)
      await refresh()
    } catch (err) { toast.error((err as Error).message) } finally { setBusy(false) }
  }

  function openEditRent(r: RentEntry) {
    setEditRent(r)
    setRentForm({
      rent_amount: r.rent_amount || 0,
      tds_amount: r.tds_amount || 0,
      electricity_amount: r.electricity_amount || 0,
      water_amount: r.water_amount || 0,
      internet_amount: r.internet_amount || 0,
      other_amount: r.other_amount || 0,
      other_note: r.other_note || '',
      paid_amount: r.paid_amount || r.total_payable || 0,
      status: r.status,
      payment_method: r.payment_method || 'Bank',
      reference_note: r.reference_note || '',
    })
  }

  async function saveRentEdit(e: React.FormEvent) {
    e.preventDefault()
    if (!editRent) return
    setBusy(true)
    try {
      await api('update_rent_entry', { id: editRent.id, ...rentForm })
      toast.success('Rent & utilities updated')
      setEditRent(null)
      await refresh()
    } catch (err) { toast.error((err as Error).message) } finally { setBusy(false) }
  }

  function printSlip() {
    window.print()
  }

  async function sendRentReminder(r: RentEntry) {
    setBusy(true)
    try {
      const res = await api<{ sent: boolean; status: string; reason?: string }>('send_rent_reminder', { rent_entry_id: r.id })
      if (res.sent) toast.success('Rent reminder SMS sent via Aakash SMS')
      else toast.error(res.reason || `SMS status: ${res.status}`)
    } catch (e) { toast.error((e as Error).message) } finally { setBusy(false) }
  }

  if (isLoading) return <Loader />
  if (error) return <div className="error-box">{(error as Error).message}</div>

  // Staff / Manager View — Strictly Own Salary Receipts Only
  if (!isAdmin) {
    const myRows = data?.payroll_entries || []
    return (
      <div className="fade-in">
        <PageTitle
          title={lang === 'ne' ? 'मेरो तलब रसिद' : 'My Payslips'}
          description={lang === 'ne' ? `आर्थिक वर्ष ${activeFy?.label || ''} — तपाईंको व्यक्तिगत तलब रसिद` : `Fiscal Year ${activeFy?.label || ''} — Your private salary receipts`}
          action={
            <Select value={activeFy?.id || ''} onChange={(e) => setSelectedFyId(e.target.value)} style={{ minWidth: 140 }}>
              {(data?.fiscal_years || []).map((f) => <option key={f.id} value={f.id}>FY {f.label} ({f.status})</option>)}
            </Select>
          }
        />
        <Card className="list-panel">
          {!myRows.length ? (
            <Empty title="No salary receipts yet" description="Once Admin generates payroll for this fiscal year, your receipts will appear here." />
          ) : (
            <div className="responsive-table">
              <table>
                <thead>
                  <tr>
                    <th className="th-sn">SN</th>
                    <th>Month</th>
                    <th>Attendance</th>
                    <th>Net Payable</th>
                    <th>Paid</th>
                    <th>Status</th>
                    <th style={{ textAlign: 'right' }}>Receipt</th>
                  </tr>
                </thead>
                <tbody>
                  {myRows.map((p, i) => (
                    <tr key={p.id}>
                      <td className="td-sn">{i + 1}</td>
                      <td><strong>{mLabel(p.month_no - 1)}</strong><small>FY {activeFy?.label}</small></td>
                      <td>{p.present_days}P · {p.approved_leave_days}L · {p.absent_days}A</td>
                      <td><strong>{NPR(p.net_payable)}</strong></td>
                      <td>{NPR(p.paid_amount)}</td>
                      <td><Badge value={p.status === 'Paid' ? 'Completed' : p.status === 'Partial' ? 'In Progress' : 'Waiting'}>{p.status}</Badge></td>
                      <td style={{ textAlign: 'right' }}>
                        <Btn variant="secondary" onClick={() => setSlip(p)}><Printer size={14} /> View Slip</Btn>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
        <SlipModal slip={slip} fyLabel={activeFy?.label || ''} name={profile?.full_name || ''} code={profile?.user_code || ''} onClose={() => setSlip(null)} onPrint={printSlip} />
      </div>
    )
  }

  return (
    <div className="fade-in">
      <PageTitle
        title={lang === 'ne' ? 'तलब, भाडा र आर्थिक वर्ष' : 'Payroll, Rent & Fiscal Year'}
        description={lang === 'ne' ? 'श्रावण–असार १२ महिने तलब, हाजिरी कटौती, बोनस, घरभाडा र बिजुली/पानी/इन्टरनेट' : 'Shrawan–Ashadh 12-month payroll, attendance deductions, bonus, rent & utilities'}
        action={
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <Select value={activeFy?.id || ''} onChange={(e) => setSelectedFyId(e.target.value)} style={{ minWidth: 150 }}>
              {(data?.fiscal_years || []).map((f) => <option key={f.id} value={f.id}>FY {f.label} · {f.status}</option>)}
            </Select>
            {fyClosed ? (
              <Badge value="Waiting"><Lock size={12} style={{ marginRight: 4 }} /> Closed</Badge>
            ) : (
              <Btn variant="secondary" disabled={busy} onClick={() => void handleCloseFy()}>
                <Lock size={14} /> {tr('pay.closeYear')} {activeFy?.label}
              </Btn>
            )}
          </div>
        }
      />

      <div className="tabs" role="tablist" style={{ marginBottom: 16 }}>
        <button role="tab" aria-selected={tab === 'overview'} className={tab === 'overview' ? 'active' : ''} onClick={() => setTab('overview')}>{tr('pay.overview')}</button>
        <button role="tab" aria-selected={tab === 'payroll'} className={tab === 'payroll' ? 'active' : ''} onClick={() => setTab('payroll')}>{tr('pay.salary')}</button>
        <button role="tab" aria-selected={tab === 'setup'} className={tab === 'setup' ? 'active' : ''} onClick={() => setTab('setup')}>{tr('pay.setup')}</button>
        <button role="tab" aria-selected={tab === 'rent'} className={tab === 'rent' ? 'active' : ''} onClick={() => setTab('rent')}>{tr('pay.rent')}</button>
      </div>

      {tab === 'overview' && (
        <>
          <div className="task-summary">
            <Card><strong>{NPR(fySalaryTotal)}</strong><span>FY Salary Payable</span></Card>
            <Card><strong>{NPR(fySalaryPaid)}</strong><span>FY Salary Paid</span></Card>
            <Card><strong>{NPR(fyRentTotal)}</strong><span>FY Rent + Utilities</span></Card>
            <Card><strong>{NPR((fySalaryTotal - fySalaryPaid) + (fyRentTotal - fyRentPaid))}</strong><span>Total Pending Due</span></Card>
          </div>
          <Card className="list-panel">
            <div className="responsive-table">
              <table>
                <thead>
                  <tr>
                    <th className="th-sn">SN</th>
                    <th>Month (BS)</th>
                    <th>Salary Net</th>
                    <th>Salary Paid</th>
                    <th>Rent + Utilities</th>
                    <th>Rent Paid</th>
                    <th>Total Due</th>
                  </tr>
                </thead>
                <tbody>
                  {months.map((_, idx) => {
                    const m = idx + 1
                    const pe = (data?.payroll_entries || []).filter((x) => x.month_no === m)
                    const re = (data?.rent_entries || []).filter((x) => x.month_no === m)
                    const sNet = pe.reduce((a, b) => a + Number(b.net_payable || 0), 0)
                    const sPaid = pe.reduce((a, b) => a + Number(b.paid_amount || 0), 0)
                    const rNet = re.reduce((a, b) => a + Number(b.total_payable || 0), 0)
                    const rPaid = re.reduce((a, b) => a + Number(b.paid_amount || 0), 0)
                    const due = Math.max(0, (sNet - sPaid) + (rNet - rPaid))
                    return (
                      <tr key={m}>
                        <td className="td-sn">{m}</td>
                        <td><strong>{mLabel(idx)}</strong></td>
                        <td>{NPR(sNet)}</td>
                        <td>{NPR(sPaid)}</td>
                        <td>{NPR(rNet)}</td>
                        <td>{NPR(rPaid)}</td>
                        <td><strong>{NPR(due)}</strong></td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      )}

      {tab === 'payroll' && (
        <Card className="list-panel">
          <div className="list-toolbar">
            <Select value={String(monthNo)} onChange={(e) => setMonthNo(Number(e.target.value))} style={{ minWidth: 160 }}>
              {months.map((_, idx) => <option key={idx + 1} value={idx + 1}>{idx + 1}. {mLabel(idx)}</option>)}
            </Select>
            {!fyClosed && (
              <Btn disabled={busy} loading={busy} onClick={() => void runGeneratePayroll()}>
                <RefreshCw size={15} /> {tr('pay.generate')}
              </Btn>
            )}
            <span className="muted" style={{ fontSize: 12, marginLeft: 'auto' }}>
              Auto-calculates Absent deduction from Attendance & approved leaves.
            </span>
          </div>
          {!monthPayRows.length ? (
            <Empty title="No payroll generated for this month" description="Click 'Generate from Attendance' to calculate salaries for all active staff." action={!fyClosed ? <Btn onClick={() => void runGeneratePayroll()}><Sparkles size={15} /> Generate Payroll</Btn> : undefined} />
          ) : (
            <div className="responsive-table">
              <table>
                <thead>
                  <tr>
                    <th className="th-sn">SN</th>
                    <th>Staff</th>
                    <th>P / L / A</th>
                    <th>Basic + Allow</th>
                    <th>Absent Ded.</th>
                    <th>Ded. / Bonus</th>
                    <th>Net Payable</th>
                    <th>Status</th>
                    <th style={{ textAlign: 'right' }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {monthPayRows.map((p, i) => {
                    const st = staffMap.get(p.user_id)
                    return (
                      <tr key={p.id}>
                        <td className="td-sn">{i + 1}</td>
                        <td><strong>{st?.full_name || 'Staff'}</strong><small>{st?.user_code || ''} · {st?.designation || st?.role || ''}</small></td>
                        <td>{p.present_days}P · {p.approved_leave_days}L · <b style={{ color: p.absent_days > 0 ? 'var(--ds-danger-fg)' : undefined }}>{p.absent_days}A</b></td>
                        <td>{NPR(Number(p.basic_salary) + Number(p.allowance))}</td>
                        <td style={{ color: p.absent_deduction > 0 ? 'var(--ds-danger-fg)' : undefined }}>-{NPR(p.absent_deduction)}</td>
                        <td><small>-{NPR(p.manual_deduction)} / <b style={{ color: 'var(--ds-success-fg)' }}>+{NPR(p.bonus)}</b></small></td>
                        <td><strong>{NPR(p.net_payable)}</strong></td>
                        <td><Badge value={p.status === 'Paid' ? 'Completed' : p.status === 'Partial' ? 'In Progress' : 'Waiting'}>{p.status}</Badge></td>
                        <td style={{ textAlign: 'right' }}>
                          <div className="tbl-actions">
                            {!fyClosed && <button type="button" className="tbl-icon-btn" title="Edit Bonus / Deduction / Payment" aria-label={`Edit payroll for ${st?.full_name || 'staff'}`} onClick={() => openEditPay(p)}><Edit3 size={15} /></button>}
                            <button type="button" className="tbl-icon-btn" title="Print Salary Slip" aria-label={`Print salary slip for ${st?.full_name || 'staff'}`} onClick={() => setSlip(p)}><Printer size={15} /></button>
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {tab === 'setup' && (
        <Card className="list-panel">
          <div className="responsive-table">
            <table>
              <thead>
                <tr>
                  <th className="th-sn">SN</th>
                  <th>Staff</th>
                  <th>Basic Salary</th>
                  <th>Allowance</th>
                  <th>Tax %</th>
                  <th>Account (Bank/eSewa)</th>
                  <th style={{ textAlign: 'right' }}>Edit</th>
                </tr>
              </thead>
              <tbody>
                {(data?.staff || []).map((st, i) => {
                  const sp = salMap.get(st.id)
                  return (
                    <tr key={st.id}>
                      <td className="td-sn">{i + 1}</td>
                      <td><strong>{st.full_name}</strong><small>{st.user_code} · {st.designation || st.role}</small></td>
                      <td>{NPR(sp?.basic_salary || 0)}</td>
                      <td>{NPR(sp?.allowance || 0)}</td>
                      <td>{sp?.tax_percent || 0}%</td>
                      <td>{sp?.payment_account || '—'}</td>
                      <td style={{ textAlign: 'right' }}>
                        <Btn variant="secondary" onClick={() => openSetup(st)}><Edit3 size={14} /> Set Salary</Btn>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {tab === 'rent' && (
        <>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, flexWrap: 'wrap', gap: 8 }}>
            <h3 style={{ margin: 0, fontSize: 16 }}>Rent Agreements ({(data?.rent_agreements || []).length})</h3>
            <Btn onClick={() => { setAgrForm({ id: '', property_name: '', landlord_name: '', landlord_phone: '', monthly_rent: 0, deposit_amount: 0, tds_percent: 10, annual_increment_pct: 5, due_day: 5, status: 'Active' }); setAgrOpen(true) }}>
              <Plus size={15} /> Add Property
            </Btn>
          </div>
          {(data?.rent_agreements || []).length > 0 && (
            <div className="task-card-grid" style={{ marginBottom: 16 }}>
              {(data?.rent_agreements || []).map((a) => (
                <Card key={a.id} className="task-card-pro">
                  <div className="task-card-pro-head">
                    <span className="task-mini-icon"><Building2 size={16} /></span>
                    <Badge value={a.status === 'Active' ? 'Completed' : 'Waiting'}>{a.status}</Badge>
                  </div>
                  <strong style={{ fontSize: 15 }}>{a.property_name}</strong>
                  <small className="muted">{a.landlord_name || 'Landlord'} {a.landlord_phone ? `· ${a.landlord_phone}` : ''}</small>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 4 }}>
                    <strong>{NPR(a.monthly_rent)}/mo</strong>
                    <button type="button" className="tbl-icon-btn" title="Edit Agreement" onClick={() => { setAgrForm({ id: a.id, property_name: a.property_name, landlord_name: a.landlord_name || '', landlord_phone: a.landlord_phone || '', monthly_rent: a.monthly_rent, deposit_amount: a.deposit_amount, tds_percent: a.tds_percent, annual_increment_pct: a.annual_increment_pct, due_day: a.due_day, status: a.status }); setAgrOpen(true) }}><Edit3 size={15} /></button>
                  </div>
                </Card>
              ))}
            </div>
          )}

          <Card className="list-panel">
            <div className="list-toolbar">
              <Select value={String(monthNo)} onChange={(e) => setMonthNo(Number(e.target.value))} style={{ minWidth: 160 }}>
                {months.map((_, idx) => <option key={idx + 1} value={idx + 1}>{idx + 1}. {mLabel(idx)}</option>)}
              </Select>
              {!fyClosed && (
                <Btn disabled={busy} loading={busy} onClick={() => void runGenerateRent()}>
                  <RefreshCw size={15} /> Generate Rent & Utilities
                </Btn>
              )}
            </div>
            {!monthRentRows.length ? (
              <Empty title="No rent entries for this month" description="Add a property agreement above, then click Generate Rent & Utilities." />
            ) : (
              <div className="responsive-table">
                <table>
                  <thead>
                    <tr>
                      <th className="th-sn">SN</th>
                      <th>Property</th>
                      <th>Rent</th>
                      <th><Zap size={13} /> Elec.</th>
                      <th><Droplets size={13} /> Water</th>
                      <th><Wifi size={13} /> Net</th>
                      <th>Total</th>
                      <th>Status</th>
                      <th style={{ textAlign: 'right' }}>Edit</th>
                    </tr>
                  </thead>
                  <tbody>
                    {monthRentRows.map((r, i) => {
                      const agr = agrMap.get(r.agreement_id)
                      return (
                        <tr key={r.id}>
                          <td className="td-sn">{i + 1}</td>
                          <td><strong>{agr?.property_name || 'Property'}</strong><small>TDS: {NPR(r.tds_amount)}</small></td>
                          <td>{NPR(r.rent_amount)}</td>
                          <td>{NPR(r.electricity_amount)}</td>
                          <td>{NPR(r.water_amount)}</td>
                          <td>{NPR(r.internet_amount)}</td>
                          <td><strong>{NPR(r.total_payable)}</strong></td>
                          <td><Badge value={r.status === 'Paid' ? 'Completed' : r.status === 'Partial' ? 'In Progress' : 'Waiting'}>{r.status}</Badge></td>
                          <td style={{ textAlign: 'right' }}>
                            <div className="tbl-actions">
                              {!fyClosed && <button type="button" className="tbl-icon-btn" title="Update Utilities & Payment" aria-label={`Edit rent for ${agr?.property_name || 'property'}`} onClick={() => openEditRent(r)}><Edit3 size={15} /></button>}
                              {r.status !== 'Paid' && <button type="button" className="tbl-icon-btn" title="Send Rent Reminder SMS" aria-label={`Send rent reminder for ${agr?.property_name || 'property'}`} disabled={busy} onClick={() => void sendRentReminder(r)}><MessageSquare size={15} /></button>}
                              <button type="button" className="tbl-icon-btn" title="Print Rent Voucher" aria-label={`Print rent voucher for ${agr?.property_name || 'property'}`} onClick={() => setRentSlip(r)}><Printer size={15} /></button>
                            </div>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </>
      )}

      {/* Edit Payroll Bonus / Deduction / Payment */}
      <Surface
        open={Boolean(editPay)}
        onOpenChange={(v) => !v && setEditPay(null)}
        title={`Edit Payroll · ${editPay ? staffMap.get(editPay.user_id)?.full_name : ''}`}
        description={editPay ? `${mLabel(editPay.month_no - 1)} · Net before edits: ${NPR(editPay.net_payable)}` : undefined}
        footer={<><Btn variant="secondary" onClick={() => setEditPay(null)}>Cancel</Btn><Btn form="edit-pay-form" type="submit" loading={busy}><CheckCircle2 size={15} /> Save Payroll</Btn></>}
      >
        <form id="edit-pay-form" className="form-stack" onSubmit={savePayEdit}>
          <div className="form-grid">
            <Field label="Manual Deduction (Advance/Fine)"><TextInput type="number" min={0} value={payForm.manual_deduction} onChange={(e) => setPayForm({ ...payForm, manual_deduction: Number(e.target.value) })} /></Field>
            <Field label="Deduction Note"><TextInput value={payForm.deduction_note} onChange={(e) => setPayForm({ ...payForm, deduction_note: e.target.value })} placeholder="e.g. Advance cut" /></Field>
            <Field label="Bonus / Overtime"><TextInput type="number" min={0} value={payForm.bonus} onChange={(e) => setPayForm({ ...payForm, bonus: Number(e.target.value) })} /></Field>
            <Field label="Bonus Note"><TextInput value={payForm.bonus_note} onChange={(e) => setPayForm({ ...payForm, bonus_note: e.target.value })} placeholder="e.g. Extra batch" /></Field>
            <Field label="Paid Amount"><TextInput type="number" min={0} value={payForm.paid_amount} onChange={(e) => setPayForm({ ...payForm, paid_amount: Number(e.target.value) })} /></Field>
            <Field label="Status"><Select value={payForm.status} onChange={(e) => setPayForm({ ...payForm, status: e.target.value })}><option>Pending</option><option>Partial</option><option>Paid</option></Select></Field>
            <Field label="Method"><Select value={payForm.payment_method} onChange={(e) => setPayForm({ ...payForm, payment_method: e.target.value })}><option>Bank</option><option>Cash</option><option>eSewa</option><option>Khalti</option></Select></Field>
            <Field label="Reference Note"><TextInput value={payForm.reference_note} onChange={(e) => setPayForm({ ...payForm, reference_note: e.target.value })} placeholder="Receipt / txn no." /></Field>
          </div>
        </form>
      </Surface>

      {/* Salary Setup */}
      <Surface
        open={Boolean(editSetup)}
        onOpenChange={(v) => !v && setEditSetup(null)}
        title={`Salary Setup · ${editSetup?.full_name || ''}`}
        footer={<><Btn variant="secondary" onClick={() => setEditSetup(null)}>Cancel</Btn><Btn form="sal-setup-form" type="submit" loading={busy}><Wallet size={15} /> Save Setup</Btn></>}
      >
        <form id="sal-setup-form" className="form-stack" onSubmit={saveSetup}>
          <div className="form-grid">
            <Field label="Monthly Basic Salary (NPR)"><TextInput type="number" min={0} required value={setupForm.basic_salary} onChange={(e) => setSetupForm({ ...setupForm, basic_salary: Number(e.target.value) })} /></Field>
            <Field label="Monthly Allowance (NPR)"><TextInput type="number" min={0} value={setupForm.allowance} onChange={(e) => setSetupForm({ ...setupForm, allowance: Number(e.target.value) })} /></Field>
            <Field label="Tax / TDS %"><TextInput type="number" min={0} max={50} step="0.5" value={setupForm.tax_percent} onChange={(e) => setSetupForm({ ...setupForm, tax_percent: Number(e.target.value) })} /></Field>
            <Field label="Bank / eSewa Account"><TextInput value={setupForm.payment_account} onChange={(e) => setSetupForm({ ...setupForm, payment_account: e.target.value })} placeholder="Account / mobile no." /></Field>
          </div>
        </form>
      </Surface>

      {/* Rent Agreement */}
      <Surface
        open={agrOpen}
        onOpenChange={setAgrOpen}
        title={agrForm.id ? 'Edit Rent Agreement' : 'Add Rent Property'}
        footer={<><Btn variant="secondary" onClick={() => setAgrOpen(false)}>Cancel</Btn><Btn form="agr-form" type="submit" loading={busy}>Save Property</Btn></>}
      >
        <form id="agr-form" className="form-stack" onSubmit={saveAgr}>
          <div className="form-grid">
            <Field label="Property / Hall Name *"><TextInput required value={agrForm.property_name} onChange={(e) => setAgrForm({ ...agrForm, property_name: e.target.value })} placeholder="e.g. Jorpati Main Building" /></Field>
            <Field label="Landlord Name"><TextInput value={agrForm.landlord_name} onChange={(e) => setAgrForm({ ...agrForm, landlord_name: e.target.value })} /></Field>
            <Field label="Landlord Phone"><TextInput value={agrForm.landlord_phone} onChange={(e) => setAgrForm({ ...agrForm, landlord_phone: e.target.value })} /></Field>
            <Field label="Monthly Rent (NPR)"><TextInput type="number" min={0} required value={agrForm.monthly_rent} onChange={(e) => setAgrForm({ ...agrForm, monthly_rent: Number(e.target.value) })} /></Field>
            <Field label="Security Deposit"><TextInput type="number" min={0} value={agrForm.deposit_amount} onChange={(e) => setAgrForm({ ...agrForm, deposit_amount: Number(e.target.value) })} /></Field>
            <Field label="House Rent Tax (TDS %)"><TextInput type="number" min={0} max={30} value={agrForm.tds_percent} onChange={(e) => setAgrForm({ ...agrForm, tds_percent: Number(e.target.value) })} /></Field>
            <Field label="Yearly Increment %"><TextInput type="number" min={0} max={50} value={agrForm.annual_increment_pct} onChange={(e) => setAgrForm({ ...agrForm, annual_increment_pct: Number(e.target.value) })} /></Field>
            <Field label="Due Day (1–30)"><TextInput type="number" min={1} max={30} value={agrForm.due_day} onChange={(e) => setAgrForm({ ...agrForm, due_day: Number(e.target.value) })} /></Field>
          </div>
        </form>
      </Surface>

      {/* Edit Rent & Utilities */}
      <Surface
        open={Boolean(editRent)}
        onOpenChange={(v) => !v && setEditRent(null)}
        title={`Rent & Utilities · ${editRent ? agrMap.get(editRent.agreement_id)?.property_name : ''}`}
        description={editRent ? mLabel(editRent.month_no - 1) : undefined}
        footer={<><Btn variant="secondary" onClick={() => setEditRent(null)}>Cancel</Btn><Btn form="edit-rent-form" type="submit" loading={busy}>Save Entry</Btn></>}
      >
        <form id="edit-rent-form" className="form-stack" onSubmit={saveRentEdit}>
          <div className="form-grid">
            <Field label="Rent (NPR)"><TextInput type="number" min={0} value={rentForm.rent_amount} onChange={(e) => setRentForm({ ...rentForm, rent_amount: Number(e.target.value) })} /></Field>
            <Field label="TDS Amount"><TextInput type="number" min={0} value={rentForm.tds_amount} onChange={(e) => setRentForm({ ...rentForm, tds_amount: Number(e.target.value) })} /></Field>
            <Field label="Electricity (बिजुली)"><TextInput type="number" min={0} value={rentForm.electricity_amount} onChange={(e) => setRentForm({ ...rentForm, electricity_amount: Number(e.target.value) })} /></Field>
            <Field label="Water (पानी)"><TextInput type="number" min={0} value={rentForm.water_amount} onChange={(e) => setRentForm({ ...rentForm, water_amount: Number(e.target.value) })} /></Field>
            <Field label="Internet (इन्टरनेट)"><TextInput type="number" min={0} value={rentForm.internet_amount} onChange={(e) => setRentForm({ ...rentForm, internet_amount: Number(e.target.value) })} /></Field>
            <Field label="Other Utility"><TextInput type="number" min={0} value={rentForm.other_amount} onChange={(e) => setRentForm({ ...rentForm, other_amount: Number(e.target.value) })} /></Field>
            <Field label="Paid Amount"><TextInput type="number" min={0} value={rentForm.paid_amount} onChange={(e) => setRentForm({ ...rentForm, paid_amount: Number(e.target.value) })} /></Field>
            <Field label="Status"><Select value={rentForm.status} onChange={(e) => setRentForm({ ...rentForm, status: e.target.value })}><option>Pending</option><option>Partial</option><option>Paid</option></Select></Field>
            <Field label="Method"><Select value={rentForm.payment_method} onChange={(e) => setRentForm({ ...rentForm, payment_method: e.target.value })}><option>Bank</option><option>Cash</option><option>eSewa</option><option>Khalti</option></Select></Field>
            <Field label="Reference Note"><TextInput value={rentForm.reference_note} onChange={(e) => setRentForm({ ...rentForm, reference_note: e.target.value })} /></Field>
          </div>
        </form>
      </Surface>

      <SlipModal
        slip={slip}
        fyLabel={activeFy?.label || ''}
        name={slip ? staffMap.get(slip.user_id)?.full_name || 'Staff' : ''}
        code={slip ? staffMap.get(slip.user_id)?.user_code || '' : ''}
        onClose={() => setSlip(null)}
        onPrint={printSlip}
      />

      <RentVoucherModal
        entry={rentSlip}
        agr={rentSlip ? agrMap.get(rentSlip.agreement_id) || null : null}
        fyLabel={activeFy?.label || ''}
        onClose={() => setRentSlip(null)}
        onPrint={printSlip}
      />
    </div>
  )
}

function SlipModal({ slip, fyLabel, name, code, onClose, onPrint }: { slip: PayrollEntry | null; fyLabel: string; name: string; code: string; onClose: () => void; onPrint: () => void }) {
  return (
    <Surface
      open={Boolean(slip)}
      onOpenChange={(v) => !v && onClose()}
      title="Salary Receipt / Payslip"
      description={slip ? `FY ${fyLabel} · ${slip.month_name}` : undefined}
      footer={<><Btn variant="secondary" onClick={onClose}>Close</Btn><Btn onClick={onPrint}><Printer size={15} /> Print / PDF</Btn></>}
    >
      {slip && (
        <div className="print-voucher-area">
          <div className="print-voucher">
            <div className="print-voucher-head">
              <div className="print-voucher-brand">
                <div className="print-voucher-logo">GE</div>
                <div>
                  <strong style={{ fontSize: 15, display: 'block' }}>Global Era Multi Service Pvt. Ltd.</strong>
                  <small style={{ color: '#475569' }}>ग्लोबल एरा प्राविधिक स्कूल · Jorpati, Kathmandu · CTEVT 4208</small>
                </div>
              </div>
              <div style={{ textAlign: 'right', fontSize: 12 }}>
                <strong style={{ display: 'block', color: '#142b4c' }}>SALARY RECEIPT</strong>
                <span style={{ color: '#475569' }}>FY {fyLabel} · {slip.month_name}</span>
              </div>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, marginBottom: 8, flexWrap: 'wrap', gap: 6 }}>
              <span><b>Employee:</b> {name} ({code})</span>
              <span><b>Attendance:</b> {slip.present_days}P · {slip.approved_leave_days}L · {slip.absent_days}A / {slip.working_days}d</span>
            </div>
            <table className="print-voucher-table">
              <thead><tr><th>Earnings</th><th style={{ textAlign: 'right' }}>Amount</th><th>Deductions</th><th style={{ textAlign: 'right' }}>Amount</th></tr></thead>
              <tbody>
                <tr><td>Basic Salary</td><td style={{ textAlign: 'right' }}>{NPR(slip.basic_salary)}</td><td>Absent Deduction ({slip.absent_days}d)</td><td style={{ textAlign: 'right' }}>{NPR(slip.absent_deduction)}</td></tr>
                <tr><td>Allowance</td><td style={{ textAlign: 'right' }}>{NPR(slip.allowance)}</td><td>Manual Deduction {slip.deduction_note ? `(${slip.deduction_note})` : ''}</td><td style={{ textAlign: 'right' }}>{NPR(slip.manual_deduction)}</td></tr>
                <tr><td>Bonus / OT {slip.bonus_note ? `(${slip.bonus_note})` : ''}</td><td style={{ textAlign: 'right' }}>{NPR(slip.bonus)}</td><td>Tax / TDS</td><td style={{ textAlign: 'right' }}>{NPR(slip.tax_amount)}</td></tr>
              </tbody>
              <tfoot>
                <tr>
                  <th colSpan={2}>Net Payable: {NPR(slip.net_payable)}</th>
                  <th colSpan={2} style={{ textAlign: 'right' }}>Paid: {NPR(slip.paid_amount)} ({slip.status}{slip.payment_method ? ` · ${slip.payment_method}` : ''})</th>
                </tr>
              </tfoot>
            </table>
            <div className="print-voucher-sigs">
              <div className="print-voucher-sig-line">Prepared By (Admin / Account)</div>
              <div className="print-voucher-sig-line">Received By ({name})</div>
            </div>
          </div>
        </div>
      )}
    </Surface>
  )
}

function RentVoucherModal({ entry, agr, fyLabel, onClose, onPrint }: { entry: RentEntry | null; agr: RentAgreement | null; fyLabel: string; onClose: () => void; onPrint: () => void }) {
  return (
    <Surface
      open={Boolean(entry)}
      onOpenChange={(v) => !v && onClose()}
      title="Rent & Utilities Voucher"
      description={entry ? `FY ${fyLabel} · ${entry.month_name}` : undefined}
      footer={<><Btn variant="secondary" onClick={onClose}>Close</Btn><Btn onClick={onPrint}><Printer size={15} /> Print / PDF</Btn></>}
    >
      {entry && (
        <div className="print-voucher-area">
          <div className="print-voucher">
            <div className="print-voucher-head">
              <div className="print-voucher-brand">
                <div className="print-voucher-logo">GE</div>
                <div>
                  <strong style={{ fontSize: 15, display: 'block' }}>Global Era Multi Service Pvt. Ltd.</strong>
                  <small style={{ color: '#475569' }}>Jorpati, Kathmandu · CTEVT 4208</small>
                </div>
              </div>
              <div style={{ textAlign: 'right', fontSize: 12 }}>
                <strong style={{ display: 'block', color: '#142b4c' }}>RENT VOUCHER</strong>
                <span style={{ color: '#475569' }}>FY {fyLabel} · {entry.month_name}</span>
              </div>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, marginBottom: 8, flexWrap: 'wrap', gap: 6 }}>
              <span><b>Property:</b> {agr?.property_name || '—'}</span>
              <span><b>Landlord:</b> {agr?.landlord_name || '—'} {agr?.landlord_phone ? `(${agr.landlord_phone})` : ''}</span>
            </div>
            <table className="print-voucher-table">
              <thead><tr><th>Description</th><th style={{ textAlign: 'right' }}>Amount (NPR)</th></tr></thead>
              <tbody>
                <tr><td>House Rent (TDS note: {NPR(entry.tds_amount)})</td><td style={{ textAlign: 'right' }}>{NPR(entry.rent_amount)}</td></tr>
                <tr><td>Electricity (बिजुली)</td><td style={{ textAlign: 'right' }}>{NPR(entry.electricity_amount)}</td></tr>
                <tr><td>Water (पानी)</td><td style={{ textAlign: 'right' }}>{NPR(entry.water_amount)}</td></tr>
                <tr><td>Internet (इन्टरनेट)</td><td style={{ textAlign: 'right' }}>{NPR(entry.internet_amount)}</td></tr>
                {entry.other_amount > 0 && <tr><td>Other {entry.other_note ? `(${entry.other_note})` : ''}</td><td style={{ textAlign: 'right' }}>{NPR(entry.other_amount)}</td></tr>}
              </tbody>
              <tfoot>
                <tr>
                  <th>Total Payable: {NPR(entry.total_payable)}</th>
                  <th style={{ textAlign: 'right' }}>Paid: {NPR(entry.paid_amount)} ({entry.status})</th>
                </tr>
              </tfoot>
            </table>
            <div className="print-voucher-sigs">
              <div className="print-voucher-sig-line">Paid By (Global Era)</div>
              <div className="print-voucher-sig-line">Received By ({agr?.landlord_name || 'Landlord'})</div>
            </div>
          </div>
        </div>
      )}
    </Surface>
  )
}
