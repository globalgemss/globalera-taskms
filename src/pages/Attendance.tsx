import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { QRCodeSVG } from 'qrcode.react'
import { CalendarOff, CheckCircle2, Clock3, Fingerprint, Grid2x2, LogIn, LogOut, Table2, XCircle, CalendarDays, Users, MapPin, Wifi, ShieldCheck, Printer, Copy, Plus, Cpu } from 'lucide-react'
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
  status: string; notes: string | null; check_in_ip?: string | null; distance_m?: number | null
  profiles?: { full_name: string; user_code: string } | null
}
type AttSecurity = {
  office_lat: number | null; office_lng: number | null; office_radius_m: number
  office_ip_allowlist: string; attendance_mode: 'open' | 'gps' | 'ip' | 'both' | 'either'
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

  const [searchParams, setSearchParams] = useSearchParams()
  const [busy, setBusy] = useState(false)
  const [search, setSearch] = useState('')
  const [sectionTab, setSectionTab] = useState<'attendance' | 'leaves' | 'security'>('attendance')
  const [attView, setAttViewState] = useState<ViewMode>(() => readAttView())
  const [secForm, setSecForm] = useState<AttSecurity>({ office_lat: null, office_lng: null, office_radius_m: 120, office_ip_allowlist: '', attendance_mode: 'open' })
  const [devName, setDevName] = useState('')
  const [devSn, setDevSn] = useState('')
  const [devToken, setDevToken] = useState('')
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

  const { data: secData } = useQuery({
    queryKey: ['attendance_security'],
    queryFn: () => api<{ security: AttSecurity; current_ip: string }>('get_attendance_security'),
    enabled: Boolean(profile),
  })

  const { data: bioData } = useQuery({
    queryKey: ['biometric_devices'],
    queryFn: () => api<{ devices: { id: string; name: string; serial_no: string; is_active: number; last_seen_at: string | null; last_punch_count: number }[] }>('list_biometric_devices'),
    enabled: profile?.role === 'admin',
  })

  useEffect(() => {
    if (secData?.security) setSecForm(secData.security)
  }, [secData?.security])

  useEffect(() => {
    if (searchParams.get('qr_checkin') === '1') {
      toast.info('Office QR scanned! Tap "Check In" below to verify GPS / Office Wi-Fi.')
      setSearchParams({}, { replace: true })
    }
  }, [searchParams, setSearchParams])

  const myToday = attendance.find((a) => a.user_id === profile?.id && a.work_date === today)
  const presentToday = attendance.filter((a) => a.work_date === today).length
  const pendingLeaves = leaves.filter((l) => l.status === 'Pending').length
  const filteredAtt = useMemo(
    () => attendance.filter((a) => [a.profiles?.full_name || '', a.profiles?.user_code || '', a.work_date].join(' ').toLowerCase().includes(search.toLowerCase())),
    [attendance, search],
  )
  const qrCheckinUrl = `${window.location.origin}/attendance?qr_checkin=1`
  const attMode = secData?.security?.attendance_mode || 'open'

  async function refresh() {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ['attendance'] }),
      qc.invalidateQueries({ queryKey: ['leave_requests'] }),
    ])
  }

  function getGps(): Promise<{ lat: number; lng: number } | null> {
    return new Promise((resolve) => {
      if (!navigator.geolocation) { resolve(null); return }
      navigator.geolocation.getCurrentPosition(
        (pos) => resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
        () => resolve(null),
        { enableHighAccuracy: true, timeout: 8000 },
      )
    })
  }

  async function checkIn() {
    if (!activeUnitId) { toast.error('Select a workspace first'); return }
    setBusy(true)
    try {
      const needsGps = attMode === 'gps' || attMode === 'both' || attMode === 'either'
      const coords = needsGps ? await getGps() : await getGps()
      const res = await api<{ attendance?: { distance_m?: number | null } }>('clock_in', {
        unit_id: activeUnitId,
        lat: coords?.lat ?? null,
        lng: coords?.lng ?? null,
      })
      const dm = res.attendance?.distance_m
      toast.success(dm !== null && dm !== undefined ? `Checked in verified (${dm}m from office)` : 'Checked in successfully')
      await refresh()
    } catch (e) { toast.error((e as Error).message) } finally { setBusy(false) }
  }

  async function captureOfficeLocation() {
    const coords = await getGps()
    if (!coords) { toast.error('Could not read GPS location. Please allow browser location access.'); return }
    setSecForm((s) => ({ ...s, office_lat: Number(coords.lat.toFixed(6)), office_lng: Number(coords.lng.toFixed(6)) }))
    toast.success('Office GPS coordinates captured! Click Save Settings to apply.')
  }

  async function saveSecurity(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    try {
      await api('save_attendance_security', secForm)
      toast.success('Attendance security settings saved')
      await qc.invalidateQueries({ queryKey: ['attendance_security'] })
    } catch (ex) { toast.error((ex as Error).message) } finally { setBusy(false) }
  }

  async function addDevice(e: React.FormEvent) {
    e.preventDefault()
    if (!activeUnitId) { toast.error('Select a workspace first'); return }
    setBusy(true)
    try {
      const r = await api<{ api_token: string }>('create_biometric_device', { name: devName, serial_no: devSn, unit_id: activeUnitId })
      setDevToken(r.api_token)
      setDevName('')
      setDevSn('')
      toast.success('Biometric device registered! Copy the API token shown below.')
      await qc.invalidateQueries({ queryKey: ['biometric_devices'] })
    } catch (ex) { toast.error((ex as Error).message) } finally { setBusy(false) }
  }

  async function toggleDevice(id: string, is_active: boolean) {
    setBusy(true)
    try {
      await api('toggle_biometric_device', { device_id: id, is_active })
      await qc.invalidateQueries({ queryKey: ['biometric_devices'] })
    } catch (ex) { toast.error((ex as Error).message) } finally { setBusy(false) }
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
        {profile?.role === 'admin' && (
          <button
            type="button"
            role="tab"
            aria-selected={sectionTab === 'security'}
            className={`section-tab ${sectionTab === 'security' ? 'section-tab-active' : ''}`}
            style={{ border: 0, cursor: 'pointer', background: sectionTab === 'security' ? undefined : 'transparent' }}
            onClick={() => setSectionTab('security')}
          >
            <ShieldCheck size={15} />
            <span>Office QR & Security</span>
            <Badge value={attMode === 'open' ? 'Slate' : 'Completed'}>{attMode.toUpperCase()}</Badge>
          </button>
        )}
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

      {sectionTab === 'security' && profile?.role === 'admin' && (
        <div className="form-stack">
        <div className="dashboard-columns">
          <Card className="list-panel">
            <div className="section-title" style={{ marginBottom: 14 }}>
              <div>
                <h3><ShieldCheck size={18} style={{ verticalAlign: 'middle', marginRight: 6 }} />GPS Geofence & Office Wi-Fi Lock</h3>
                <p>Prevent fake check-ins from outside the office (even with a photo of the QR code)</p>
              </div>
              <Badge value={secForm.attendance_mode === 'open' ? 'Slate' : 'Completed'}>{secForm.attendance_mode.toUpperCase()}</Badge>
            </div>
            <form className="form-stack" onSubmit={saveSecurity}>
              <Field label="Verification Mode">
                <Select value={secForm.attendance_mode} onChange={(e) => setSecForm((s) => ({ ...s, attendance_mode: e.target.value as AttSecurity['attendance_mode'] }))}>
                  <option value="open">Open (No GPS / IP restriction)</option>
                  <option value="either">Either GPS OR Office Wi-Fi (Recommended)</option>
                  <option value="gps">GPS Geofence Only</option>
                  <option value="ip">Office Wi-Fi IP Only</option>
                  <option value="both">Both GPS AND Office Wi-Fi (Strictest)</option>
                </Select>
              </Field>
              <div className="form-grid">
                <Field label="Office Latitude">
                  <TextInput type="number" step="any" placeholder="e.g. 27.7215" value={secForm.office_lat ?? ''} onChange={(e) => setSecForm((s) => ({ ...s, office_lat: e.target.value ? Number(e.target.value) : null }))} />
                </Field>
                <Field label="Office Longitude">
                  <TextInput type="number" step="any" placeholder="e.g. 85.3746" value={secForm.office_lng ?? ''} onChange={(e) => setSecForm((s) => ({ ...s, office_lng: e.target.value ? Number(e.target.value) : null }))} />
                </Field>
              </div>
              <div className="action-grid">
                <Btn type="button" variant="secondary" onClick={() => void captureOfficeLocation()}><MapPin size={15} /> Use Current Office Location</Btn>
                <Field label="Allowed Radius (meters)">
                  <TextInput type="number" min={20} max={5000} value={secForm.office_radius_m} onChange={(e) => setSecForm((s) => ({ ...s, office_radius_m: Number(e.target.value) || 120 }))} />
                </Field>
              </div>
              <Field label="Office Wi-Fi Public IP(s)" hint={`Your current detected IP: ${secData?.current_ip || 'detecting…'}`}>
                <TextInput placeholder="Comma-separated IPs (e.g. 27.34.x.x)" value={secForm.office_ip_allowlist} onChange={(e) => setSecForm((s) => ({ ...s, office_ip_allowlist: e.target.value }))} />
              </Field>
              <div className="action-grid">
                <Btn type="button" variant="secondary" disabled={!secData?.current_ip} onClick={() => {
                  const ip = secData?.current_ip
                  if (!ip) return
                  setSecForm((s) => {
                    const list = s.office_ip_allowlist.split(/[,\s]+/).filter(Boolean)
                    if (!list.includes(ip)) list.push(ip)
                    return { ...s, office_ip_allowlist: list.join(', ') }
                  })
                  toast.success(`Added Office IP: ${ip}`)
                }}>
                  <Wifi size={15} /> Add Current Wi-Fi IP
                </Btn>
                <Btn type="submit" loading={busy}><CheckCircle2 size={15} /> Save Security Settings</Btn>
              </div>
            </form>
          </Card>

          <Card className="list-panel" style={{ textAlign: 'center' }}>
            <div className="section-title" style={{ textAlign: 'left', marginBottom: 12 }}>
              <div>
                <h3>Static Office Reception QR</h3>
                <p>Print & stick at reception — protected by GPS + Wi-Fi IP Lock</p>
              </div>
            </div>
            <div className="qr-print-area">
              <b>GLOBAL ERA TASKMS</b>
              <h3>Attendance Check-In</h3>
              <p>Scan with mobile to record attendance</p>
              <div className="qr-image">
                <QRCodeSVG value={qrCheckinUrl} size={200} marginSize={2} />
              </div>
              <small>Verified by Office GPS & Wi-Fi IP</small>
            </div>
            <div className="qr-actions">
              <Btn variant="secondary" onClick={() => { navigator.clipboard.writeText(qrCheckinUrl); toast.success('QR Check-In link copied') }}><Copy size={15} /> Copy Link</Btn>
              <Btn variant="secondary" onClick={() => window.print()}><Printer size={15} /> Print QR</Btn>
            </div>
          </Card>
        </div>

        {/* Biometric Device Setup (ZKTeco/eSSL ADMS iclock + JSON Webhook) */}
        <Card className="list-panel">
          <div className="section-title" style={{ marginBottom: 14 }}>
            <div>
              <h3><Cpu size={18} style={{ verticalAlign: 'middle', marginRight: 6 }} />Biometric Device Sync (ADMS / Webhook)</h3>
              <p>Connect ZKTeco, eSSL, or Hikvision devices directly to Cloudflare TaskMS for real-time Check-In & Check-Out</p>
            </div>
            <Badge value="Completed">{(bioData?.devices || []).filter((d) => d.is_active).length} active</Badge>
          </div>
          <div className="qv-grid" style={{ marginBottom: 14 }}>
            <div className="qv-cell">
              <small>ZKTeco / eSSL ADMS URL</small>
              <b className="mono" style={{ fontSize: 12 }}>{window.location.origin}/api/biometric/iclock</b>
            </div>
            <div className="qv-cell">
              <small>JSON Webhook URL (Hikvision / Bridge)</small>
              <b className="mono" style={{ fontSize: 12 }}>{window.location.origin}/api/biometric/push</b>
            </div>
          </div>
          <form className="form-grid" onSubmit={addDevice} style={{ marginBottom: 14, alignItems: 'end' }}>
            <Field label="Device Name"><TextInput required placeholder="e.g. Jorpati Reception ZKTeco" value={devName} onChange={(e) => setDevName(e.target.value)} /></Field>
            <Field label="Serial Number (SN)"><TextInput required placeholder="e.g. CKPG123456789" value={devSn} onChange={(e) => setDevSn(e.target.value)} /></Field>
            <Btn type="submit" loading={busy}><Plus size={15} /> Register Device</Btn>
          </form>
          {devToken && (
            <div className="qv-focus-banner" style={{ marginBottom: 14 }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <small>One-Time Device API Token (save now — shown once!)</small>
                <strong className="mono" style={{ wordBreak: 'break-all' }}>{devToken}</strong>
              </div>
              <Btn variant="secondary" type="button" onClick={() => { navigator.clipboard.writeText(devToken); toast.success('Device token copied') }}><Copy size={14} /> Copy</Btn>
            </div>
          )}
          {(bioData?.devices || []).length ? (
            <div className="responsive-table">
              <table>
                <thead><tr><th className="th-sn">SN</th><th>Device Name</th><th>Serial No</th><th>Punches</th><th>Last Sync</th><th>Status</th><th style={{ textAlign: 'right' }}>Action</th></tr></thead>
                <tbody>
                  {(bioData?.devices || []).map((d, idx) => (
                    <tr key={d.id}>
                      <td className="td-sn">{idx + 1}</td>
                      <td><strong>{d.name}</strong></td>
                      <td className="mono">{d.serial_no}</td>
                      <td style={{ fontVariantNumeric: 'tabular-nums' }}>{d.last_punch_count || 0}</td>
                      <td>{d.last_seen_at ? when(d.last_seen_at) : 'Waiting for first punch'}</td>
                      <td><Badge value={d.is_active ? 'Completed' : 'Slate'}>{d.is_active ? 'Active' : 'Disabled'}</Badge></td>
                      <td style={{ textAlign: 'right' }}><Btn variant="secondary" disabled={busy} style={{ minHeight: 30, padding: '0 10px', fontSize: 12 }} onClick={() => void toggleDevice(d.id, !d.is_active)}>{d.is_active ? 'Disable' : 'Enable'}</Btn></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="muted" style={{ fontSize: 13 }}>No biometric devices registered yet. Add your device Serial Number above to start real-time sync. Employee Enroll ID maps automatically to <code>user_code</code> (e.g. Enroll ID <code>2</code> → <code>EMP-0002</code>).</p>
          )}
        </Card>
        </div>
      )}
    </div>
  )
}
