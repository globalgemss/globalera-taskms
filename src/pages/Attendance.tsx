import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { CalendarOff, CheckCircle2, Clock3, Fingerprint, LogIn, LogOut, XCircle } from 'lucide-react'
import { toast } from 'sonner'
import { useAuth } from '../lib/auth'
import { useUnit } from '../lib/units'
import { api, supabase } from '../lib/supabase'
import { todayNP, when } from '../lib/utils'
import { adToBs } from '../lib/nepaliDate'
import { Badge, Btn, Card, Empty, Field, PageTitle, Select, TableSkeleton, TextArea, TextInput } from '../components/UI'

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

export default function Attendance() {
  const { profile } = useAuth()
  const { unitId, units } = useUnit()
  const qc = useQueryClient()
  const today = todayNP()
  const bsToday = adToBs(today)?.formatted
  const canManage = profile?.role === 'admin' || profile?.role === 'manager'
  const activeUnitId = unitId || profile?.unit_memberships?.[0]?.unit_id || units[0]?.id || ''

  const [busy, setBusy] = useState(false)
  const [leaveType, setLeaveType] = useState('Casual')
  const [startDate, setStartDate] = useState(today)
  const [endDate, setEndDate] = useState(today)
  const [reason, setReason] = useState('')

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

  async function refresh() {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ['attendance'] }),
      qc.invalidateQueries({ queryKey: ['leave_requests'] }),
    ])
  }

  async function checkIn() {
    if (!activeUnitId) { toast.error('Select a business unit first'); return }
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
    if (!activeUnitId) { toast.error('Select a business unit first'); return }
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
    <div className="fade-in v32-page">
      <PageTitle
        title="Attendance & Leave"
        description={`Daily check-in/out and leave approvals${bsToday ? ` · Today: ${today} (${bsToday})` : ''}`}
      />

      <div className="v32-metrics">
        <Card><span>My Status Today</span><strong>{myToday ? (myToday.check_out_at ? 'Checked Out' : 'Present') : 'Not Checked In'}</strong></Card>
        <Card><span>Present Today</span><strong>{presentToday}</strong></Card>
        <Card><span>Pending Leaves</span><strong>{pendingLeaves}</strong></Card>
        <Card><span>My Worked Today</span><strong>{myToday?.worked_minutes ? `${Math.floor(myToday.worked_minutes / 60)}h ${myToday.worked_minutes % 60}m` : '0h 0m'}</strong></Card>
      </div>

      <div className="v32-two-col">
        <Card className="v32-card">
          <h3><Fingerprint size={19} /> Daily Attendance</h3>
          <p className="muted" style={{ fontSize: 13, marginBottom: 16 }}>
            {myToday
              ? `Checked in at ${when(myToday.check_in_at)}${myToday.check_out_at ? ` · Checked out at ${when(myToday.check_out_at)}` : ''}`
              : 'Tap Check In to record your arrival for today.'}
          </p>
          <div className="action-grid" style={{ marginBottom: 20 }}>
            <Btn loading={busy} disabled={Boolean(myToday)} onClick={() => void checkIn()}><LogIn size={16} /> Check In</Btn>
            <Btn variant="secondary" loading={busy} disabled={!myToday || Boolean(myToday.check_out_at)} onClick={() => void checkOut()}><LogOut size={16} /> Check Out</Btn>
          </div>
          {loadAtt ? <TableSkeleton rows={4} /> : attendance.length ? (
            <div className="responsive-table">
              <table>
                <thead><tr><th>Employee</th><th>Date</th><th>In</th><th>Out</th><th>Hours</th></tr></thead>
                <tbody>
                  {attendance.slice(0, 30).map((a) => (
                    <tr key={a.id}>
                      <td><strong>{a.profiles?.full_name || 'Member'}</strong><small>{a.profiles?.user_code}</small></td>
                      <td>{a.work_date}</td>
                      <td>{new Date(a.check_in_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</td>
                      <td>{a.check_out_at ? new Date(a.check_out_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'Active'}</td>
                      <td>{a.worked_minutes ? `${Math.floor(a.worked_minutes / 60)}h ${a.worked_minutes % 60}m` : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <Empty title="No attendance records yet" description="Check in above to record today's attendance." />}
        </Card>

        <Card className="v32-card">
          <h3><CalendarOff size={19} /> Leave Requests</h3>
          <form className="v32-form" onSubmit={submitLeave}>
            <div className="form-grid">
              <Field label="Leave type">
                <Select value={leaveType} onChange={(e) => setLeaveType(e.target.value)}>
                  {['Casual', 'Sick', 'Annual', 'Unpaid', 'Other'].map((t) => <option key={t}>{t}</option>)}
                </Select>
              </Field>
              <Field label="From"><TextInput type="date" required value={startDate} onChange={(e) => setStartDate(e.target.value)} /></Field>
              <Field label="To"><TextInput type="date" required value={endDate} onChange={(e) => setEndDate(e.target.value)} /></Field>
            </div>
            <Field label="Reason"><TextArea required minLength={3} rows={2} placeholder="Brief reason for leave" value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
            <Btn type="submit" loading={busy}><Clock3 size={16} /> Submit Leave Request</Btn>
          </form>

          {loadLv ? <TableSkeleton rows={3} /> : leaves.length ? (
            <div className="v32-plan-tasks">
              {leaves.map((lv) => (
                <div className="v32-plan-row" key={lv.id}>
                  <div>
                    <strong>{lv.profiles?.full_name || 'Member'} · {lv.leave_type}</strong>
                    <small>{lv.start_date} → {lv.end_date} · {lv.reason}</small>
                  </div>
                  <Badge value={lv.status === 'Approved' ? 'Completed' : lv.status === 'Rejected' ? 'Overdue' : 'Pending'}>{lv.status}</Badge>
                  {canManage && lv.status === 'Pending' && (
                    <div className="action-grid">
                      <Btn loading={busy} onClick={() => void decide(lv.id, 'Approved')}><CheckCircle2 size={15} /> Approve</Btn>
                      <Btn variant="danger" loading={busy} onClick={() => void decide(lv.id, 'Rejected')}><XCircle size={15} /> Reject</Btn>
                    </div>
                  )}
                </div>
              ))}
            </div>
          ) : <Empty title="No leave requests" description="Submitted leave requests will appear here." />}
        </Card>
      </div>
    </div>
  )
}
