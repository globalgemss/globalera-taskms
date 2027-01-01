import { useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { CalendarOff, CheckCircle2, Clock3, Fingerprint, Grid2x2, LogIn, LogOut, Table2, XCircle, CalendarDays, Users } from 'lucide-react'
import { toast } from 'sonner'
import { useAuth } from '../lib/auth'
import { useUnit } from '../lib/units'
import { useI18n } from '../lib/i18n'
import { api, supabase } from '../lib/supabase'
import { initials, todayNP, when } from '../lib/utils'
import { adToBs } from '../lib/nepaliDate'
import { Badge, Btn, Card, Empty, Field, PageTitle, SearchInput, Select, TableSkeleton, TextArea, TextInput } from '../components/UI'

type AttendanceRow = {
  id: string; unit_id: string; user_id: string; work_date: string
  check_in_at: string; check_out_at: string | null; worked_minutes: number
  status: string; notes: string | null
  profiles?: { full_name: string; user_code: string } | null
}
type LeaveRow = {
  id: string; unit_id: string; user_id: string; leave_type: string
  start_date: string; end_date: string; reason: string; status: string
  remarks: string | null; created_at: string
  profiles?: { full_name: string; user_code: string } | null
}

type ViewMode = 'table' | 'cards'
const ATT_VIEW_KEY = 'taskms_attendance_view_v1'
function readAttView(): ViewMode { try { const v = localStorage.getItem(ATT_VIEW_KEY); if (v === 'cards' || v === 'table') return v } catch { /* ignore */ } return 'table' }
function fmtMins(m: number) { return m ? `${Math.floor(m / 60)}h ${m % 60}m` : '0h 0m' }

export default function Attendance() {
  const { profile } = useAuth()
  const { unitId, units } = useUnit()
  const { t } = useI18n()
  const qc = useQueryClient()
  const today = todayNP()
  const bsToday = adToBs(today)?.formatted
  const canManage = profile?.role === 'admin' || profile?.role === 'manager'
  const activeUnitId = unitId || profile?.unit_memberships?.[0]?.unit_id || units[0]?.id || ''

  const [busy, setBusy] = useState(false)
  const [search, setSearch] = useState('')
  const [sectionTab, setSectionTab] = useState<'attendance' | 'leaves'>('attendance')
  const [attView, setAttViewState] = useState<ViewMode>(() => readAttView())
  const [leaveType, setLeaveType] = useState('Casual')
  const [startDate, setStartDate] = useState(today)
  const [endDate, setEndDate] = useState(today)
  const [reason, setReason] = useState('')

  const setAttView = (v: ViewMode) => { setAttViewState(v); try { localStorage.setItem(ATT_VIEW_KEY, v) } catch { /* ignore */ } }

  const { data: attendance = [], isLoading: loadAtt } = useQuery({
    queryKey: ['attendance', unitId],
    queryFn: async () => {
      let q = supabase.from('attendance').select('*,profiles(full_name,user_code)').order('work_date', { ascending: false }).limit(200)
      if (unitId) q = q.eq('unit_id', unitId)
      const { data, error } = await q
      if (error) throw error
      return (data || []) as AttendanceRow[]
    },
  })

  const { data: leaves = [], isLoading: loadLv } = useQuery({
    queryKey: ['leave_requests', unitId],
    queryFn: async () => {
      let q = supabase.from('leave_requests').select('*,profiles(full_name,user_code)').order('created_at', { ascending: false }).limit(200)
      if (unitId) q = q.eq('unit_id', unitId)
      const { data, error } = await q
      if (error) throw error
      return (data || []) as LeaveRow[]
    },
  })

  const myToday = attendance.find((a) => a.user_id === profile?.id && a.work_date === today)
  const presentToday = attendance.filter((a) => a.work_date === today).length
  const pendingLeaves = leaves.filter((l) => l.status === 'Pending').length
  const filteredAtt = useMemo(
    () => attendance.filter((a) => [a.profiles?.full_name || '', a.profiles?.user_code || '', a.work_date].join(' ').toLowerCase().includes(search.toLowerCase())),
    [attendance, search],
  )

  async function refresh() {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ['attendance'] }),
      qc.invalidateQueries({ queryKey: ['leave_requests'] }),
    ])
  }

  async function checkIn() {
    if (!activeUnitId) { toast.error('Select a workspace first'); return }
    setBusy(true)
    try {
      await api('clock_in', { unit_id: activeUnitId })
      toast.success('Checked in successfully')
      await refresh()
    } catch (e) { toast.error((e as Error).message) } finally { setBusy(false) }
  }

  async function checkOut() {
    setBusy(true)
    try {
      await api('clock_out', {})
      toast.success('Checked out successfully')
      await refresh()
    } catch (e) { toast.error((e as Error).message) } finally { setBusy(false) }
  }

  async function submitLeave(e: React.FormEvent) {
    e.preventDefault()
    if (!activeUnitId) { toast.error('Select a workspace first'); return }
    setBusy(true)
    try {
      await api('request_leave', { unit_id: activeUnitId, leave_type: leaveType, start_date: startDate, end_date: endDate, reason })
      toast.success('Leave request submitted')
      setReason('')
      await refresh()
    } catch (e) { toast.error((e as Error).message) } finally { setBusy(false) }
  }

  async function decide(id: string, decision: 'Approved' | 'Rejected') {
    setBusy(true)
    try {
      await api('decide_leave', { leave_id: id, decision })
      toast.success(`Leave ${decision.toLowerCase()}`)
      await refresh()
    } catch (e) { toast.error((e as Error).message) } finally { setBusy(false) }
  }

  return (
    <div className="fade-in">
      <PageTitle
        title={t('page.attendanceTitle')}
        description={`${t('page.attendanceDesc')}${bsToday ? ` · ${today} (${bsToday})` : ''}`}
      />

      {/* KPI Summary Strip */}
      <div className="task-summary">
        <Card className="kpi-accent-blue">
          <strong>{myToday ? (myToday.check_out_at ? 'Checked Out' : 'Present') : 'Not Checked In'}</strong>
          <span><Fingerprint size={13} style={{ verticalAlign: 'middle', marginRight: 4 }} />My Status Today</span>
        </Card>
        <Card className="kpi-accent-green">
          <strong>{presentToday}</strong>
          <span><Users size={13} style={{ verticalAlign: 'middle', marginRight: 4 }} />Present Today</span>
        </Card>
        <Card className="kpi-accent-amber">
          <strong>{pendingLeaves}</strong>
          <span><CalendarOff size={13} style={{ verticalAlign: 'middle', marginRight: 4 }} />Pending Leaves</span>
        </Card>
        <Card>
          <strong>{fmtMins(myToday?.worked_minutes || 0)}</strong>
          <span><Clock3 size={13} style={{ verticalAlign: 'middle', marginRight: 4 }} />My Worked Today</span>
        </Card>
      </div>

      {/* Top Quick Check-In / Check-Out Action Bar */}
      <Card className="att-hero-bar">
        <div className="att-hero-info">
          <span className={`proj-folder-mini ${myToday && !myToday.check_out_at ? 'att-live-dot' : ''}`}>
            <Fingerprint size={20} />
          </span>
          <div>
            <strong>Daily Attendance · {today}{bsToday ? ` (${bsToday})` : ''}</strong>
            <small>
              {myToday
                ? `Checked in at ${when(myToday.check_in_at)}${myToday.check_out_at ? ` · Checked out at ${when(myToday.check_out_at)}` : ' · Currently active'}`
                : 'Tap Check In to record your arrival for today.'}
            </small>
          </div>
        </div>
        <div className="att-hero-actions">
          <Btn loading={busy} disabled={Boolean(myToday)} onClick={() => void checkIn()}><LogIn size={16} /> Check In</Btn>
          <Btn variant="secondary" loading={busy} disabled={!myToday || Boolean(myToday.check_out_at)} onClick={() => void checkOut()}><LogOut size={16} /> Check Out</Btn>
        </div>
      </Card>

      {/* Full-Width Section Tabs: Attendance Records | Leave Requests */}
      <div className="section-tabs" role="tablist" aria-label="Attendance and Leave tabs" style={{ marginBottom: 14 }}>
        <button
          type="button"
          role="tab"
          aria-selected={sectionTab === 'attendance'}
          className={`section-tab ${sectionTab === 'attendance' ? 'section-tab-active' : ''}`}
          style={{ border: 0, cursor: 'pointer', background: sectionTab === 'attendance' ? undefined : 'transparent' }}
          onClick={() => setSectionTab('attendance')}
        >
          <Fingerprint size={15} />
          <span>Attendance Records</span>
          <Badge value={attendance.length > 0 ? 'In Progress' : 'Slate'}>{attendance.length}</Badge>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={sectionTab === 'leaves'}
          className={`section-tab ${sectionTab === 'leaves' ? 'section-tab-active' : ''}`}
          style={{ border: 0, cursor: 'pointer', background: sectionTab === 'leaves' ? undefined : 'transparent' }}
          onClick={() => setSectionTab('leaves')}
        >
          <CalendarOff size={15} />
          <span>Leave Requests</span>
          <Badge value={pendingLeaves > 0 ? 'Pending' : 'Completed'}>{leaves.length}</Badge>
        </button>
      </div>

      {sectionTab === 'attendance' ? (
        <Card className="list-panel">
          <div className="section-title" style={{ marginBottom: 12 }}>
            <div>
              <h3>Attendance Records</h3>
              <p>Daily staff arrival, departure & worked hours</p>
            </div>
            <div className="view-switch" role="tablist" aria-label="Attendance view mode">
              <button type="button" role="tab" aria-selected={attView === 'table'} className={attView === 'table' ? 'active' : ''} onClick={() => setAttView('table')}><Table2 size={14} /><span>Table</span></button>
              <button type="button" role="tab" aria-selected={attView === 'cards'} className={attView === 'cards' ? 'active' : ''} onClick={() => setAttView('cards')}><Grid2x2 size={14} /><span>Cards</span></button>
            </div>
          </div>
          <div className="list-toolbar">
            <SearchInput value={search} onChange={setSearch} placeholder="Search employee name, code or date…" />
          </div>
          {loadAtt ? <TableSkeleton rows={4} /> : filteredAtt.length ? (
            attView === 'table' ? (
              <div className="responsive-table">
                <table>
                  <thead><tr><th className="th-sn">SN</th><th>Employee</th><th>Date</th><th>In</th><th>Out</th><th>Hours</th></tr></thead>
                  <tbody>
                    {filteredAtt.slice(0, 40).map((a, idx) => (
                      <tr key={a.id} className="click-row">
                        <td className="td-sn">{idx + 1}</td>
                        <td>
                          <span className="assignee-chip">
                            <b className="assignee-chip-dot">{initials(a.profiles?.full_name || 'M')}</b>
                            <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--ds-text)' }}>{a.profiles?.full_name || 'Member'}</span>
                          </span>
                          <small>{a.profiles?.user_code}</small>
                        </td>
                        <td style={{ fontVariantNumeric: 'tabular-nums' }}>{a.work_date}</td>
                        <td style={{ fontVariantNumeric: 'tabular-nums' }}>{new Date(a.check_in_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</td>
                        <td>{a.check_out_at ? new Date(a.check_out_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : <Badge value="In Progress">Active</Badge>}</td>
                        <td style={{ fontVariantNumeric: 'tabular-nums', fontWeight: 600 }}>{a.worked_minutes ? fmtMins(a.worked_minutes) : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="att-card-grid">
                {filteredAtt.slice(0, 30).map((a) => (
                  <div className={`project-card-pro ${a.check_out_at ? 'proj-tone-done' : 'proj-tone-active'}`} key={a.id}>
                    <div className="task-card-pro-head">
                      <span className="assignee-chip">
                        <b className="assignee-chip-dot">{initials(a.profiles?.full_name || 'M')}</b>
                        <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--ds-text)' }}>{a.profiles?.full_name || 'Member'}</span>
                      </span>
                      <Badge value={a.check_out_at ? 'Completed' : 'In Progress'}>{a.check_out_at ? 'Done' : 'Active'}</Badge>
                    </div>
                    <div className="att-card-meta">
                      <span><CalendarDays size={13} /> {a.work_date}</span>
                      <span><LogIn size={13} /> {new Date(a.check_in_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                      <span><Clock3 size={13} /> {a.worked_minutes ? fmtMins(a.worked_minutes) : 'Live'}</span>
                    </div>
                  </div>
                ))}
              </div>
            )
          ) : <Empty title="No attendance records yet" description="Check in above to record today's attendance." />}
          <div className="table-bottom">Showing {filteredAtt.length} of {attendance.length} records</div>
        </Card>
      ) : (
        <Card className="list-panel">
          <div className="section-title" style={{ marginBottom: 14 }}>
            <div>
              <h3>Leave Requests</h3>
              <p>Submit time-off or review pending approvals</p>
            </div>
            <Badge value={pendingLeaves > 0 ? 'Pending' : 'Completed'}>{pendingLeaves} pending</Badge>
          </div>
          <form className="att-leave-form" onSubmit={submitLeave}>
            <div className="att-leave-row3">
              <Field label="Leave type">
                <Select value={leaveType} onChange={(e) => setLeaveType(e.target.value)}>
                  {['Casual', 'Sick', 'Annual', 'Unpaid', 'Other'].map((t) => <option key={t}>{t}</option>)}
                </Select>
              </Field>
              <Field label="From"><TextInput type="date" required value={startDate} onChange={(e) => setStartDate(e.target.value)} /></Field>
              <Field label="To"><TextInput type="date" required value={endDate} onChange={(e) => setEndDate(e.target.value)} /></Field>
            </div>
            <Field label="Reason"><TextArea required minLength={3} rows={2} placeholder="Brief reason for leave…" value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
            <Btn type="submit" loading={busy}><Clock3 size={16} /> Submit Leave Request</Btn>
          </form>

          <div className="line-divider" style={{ margin: '18px 0 14px' }} />

          {loadLv ? <TableSkeleton rows={3} /> : leaves.length ? (
            <div className="form-stack" style={{ gap: 10 }}>
              {leaves.map((lv) => {
                const tone = lv.status === 'Approved' ? 'proj-tone-done' : lv.status === 'Rejected' ? 'task-tone-overdue' : 'proj-tone-hold'
                return (
                  <div className={`project-card-pro ${tone}`} key={lv.id}>
                    <div className="task-card-pro-head">
                      <span className="assignee-chip">
                        <b className="assignee-chip-dot">{initials(lv.profiles?.full_name || 'M')}</b>
                        <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--ds-text)' }}>{lv.profiles?.full_name || 'Member'} · {lv.leave_type}</span>
                      </span>
                      <Badge value={lv.status === 'Approved' ? 'Completed' : lv.status === 'Rejected' ? 'Overdue' : 'Pending'}>{lv.status}</Badge>
                    </div>
                    <small style={{ fontSize: 12, color: 'var(--ds-text-muted)' }}>
                      <CalendarDays size={12} style={{ verticalAlign: 'middle', marginRight: 4 }} />
                      {lv.start_date} → {lv.end_date} · {lv.reason}
                    </small>
                    {canManage && lv.status === 'Pending' && (
                      <div className="action-grid" style={{ marginTop: 4 }}>
                        <Btn loading={busy} style={{ minHeight: 34, padding: '0 12px', fontSize: 12 }} onClick={() => void decide(lv.id, 'Approved')}><CheckCircle2 size={14} /> Approve</Btn>
                        <Btn variant="danger" loading={busy} style={{ minHeight: 34, padding: '0 12px', fontSize: 12 }} onClick={() => void decide(lv.id, 'Rejected')}><XCircle size={14} /> Reject</Btn>
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          ) : <Empty title="No leave requests" description="Submitted leave requests will appear here." />}
        </Card>
      )}
    </div>
  )
}
