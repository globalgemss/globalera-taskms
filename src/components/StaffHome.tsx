import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  ArrowRight,
  LogIn,
  LogOut,
  MessageSquare,
  Pause,
  Play,
  Plus,
  Timer,
  Megaphone,
  ChevronRight,
  ListChecks,
} from 'lucide-react'
import { toast } from 'sonner'
import { useAuth } from '../lib/auth'
import { useUnit } from '../lib/units'
import { useI18n } from '../lib/i18n'
import { useNotices } from '../lib/data'
import { api, supabase } from '../lib/supabase'
import { useTimers, liveSeconds, duration } from '../lib/timers'
import { useTaskClocks, clockSeconds } from '../lib/work'
import { adToBs } from '../lib/nepaliDate'
import type { Task } from '../lib/types'
import { dateLabel, initials, isOverdue, todayNP } from '../lib/utils'
import { Badge, Btn, Card, PrimaryLink } from './UI'

export function StaffHome({ tasks }: { tasks: Task[] }) {
  const { profile } = useAuth()
  const { unit, unitId, units } = useUnit()
  const { lang } = useI18n()
  const nav = useNavigate()
  const qc = useQueryClient()
  const { data: timers = [] } = useTimers()
  const { data: clocks = [] } = useTaskClocks()
  const { data: notices = [] } = useNotices()
  const [now, setNow] = useState(Date.now())
  const [attBusy, setAttBusy] = useState(false)

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(id)
  }, [])

  const today = todayNP()
  const bsToday = adToBs(today)?.formattedNe
  const activeUnitId = unitId || profile?.unit_memberships?.[0]?.unit_id || units[0]?.id || ''

  const { data: myAtt = null } = useQuery({
    queryKey: ['my_attendance_today', profile?.id, today],
    enabled: Boolean(profile?.id),
    queryFn: async () => {
      const { data } = await supabase
        .from('attendance')
        .select('id,check_in_at,check_out_at,worked_minutes')
        .eq('user_id', profile!.id)
        .eq('work_date', today)
        .limit(1)
      return (data?.[0] || null) as { id: string; check_in_at: string; check_out_at: string | null; worked_minutes: number } | null
    },
  })

  function getGps(): Promise<{ lat: number; lng: number } | null> {
    return new Promise((resolve) => {
      if (!navigator.geolocation) { resolve(null); return }
      navigator.geolocation.getCurrentPosition(
        (pos) => resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
        () => resolve(null),
        { enableHighAccuracy: true, timeout: 7000 },
      )
    })
  }

  async function doCheckIn() {
    if (!activeUnitId || attBusy) return
    setAttBusy(true)
    try {
      const coords = await getGps()
      const res = await api<{ attendance?: { distance_m?: number | null } }>('clock_in', {
        unit_id: activeUnitId,
        lat: coords?.lat ?? null,
        lng: coords?.lng ?? null,
      })
      const dm = res.attendance?.distance_m
      toast.success(dm != null ? `Checked in (${dm}m from office)` : 'Checked in successfully!')
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['my_attendance_today'] }),
        qc.invalidateQueries({ queryKey: ['attendance'] }),
      ])
    } catch (e) { toast.error((e as Error).message) } finally { setAttBusy(false) }
  }

  async function doCheckOut() {
    if (attBusy) return
    setAttBusy(true)
    try {
      await api('clock_out', {})
      toast.success('Checked out successfully!')
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['my_attendance_today'] }),
        qc.invalidateQueries({ queryKey: ['attendance'] }),
      ])
    } catch (e) { toast.error((e as Error).message) } finally { setAttBusy(false) }
  }

  const myTasks = tasks.filter((t) => t.task_assignees?.some((a) => a.user_id === profile?.id))
  const mine = timers.find((t) => t.user_id === profile?.id && t.state === 'running')
    || timers.find((t) => t.user_id === profile?.id && t.state === 'paused')
  const nextAssigned = myTasks.find((t) => ['Assigned', 'In Progress', 'Waiting'].includes(t.status))
  const adminClock = clocks
    .filter((c) => c.task_id === (mine?.task_id || nextAssigned?.id))
    .sort((a, b) => b.cycle - a.cycle)[0]

  const overdueCount = myTasks.filter(isOverdue).length
  const dueTodayCount = myTasks.filter((t) => t.due_date === today && !['Completed', 'Cancelled'].includes(t.status)).length
  const reviewCount = myTasks.filter((t) => t.status === 'Review').length
  const doneCount = myTasks.filter((t) => t.status === 'Completed').length
  const focusList = myTasks.filter((t) => !['Completed', 'Cancelled'].includes(t.status)).slice(0, 6)
  const activeNotices = notices.filter((n) => n.is_active).slice(0, 4)

  const hour = new Date().getHours()
  const greet = lang === 'ne'
    ? hour < 12 ? 'शुभ प्रभात' : hour < 17 ? 'शुभ दिउँसो' : 'शुभ सन्ध्या'
    : hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening'
  const isPresent = Boolean(myAtt && !myAtt.check_out_at)

  return (
    <div className="fade-in form-stack" style={{ gap: 16 }}>
      {/* Personal Hero Bar with 1-Tap Check-In/Out & Messages */}
      <Card className="att-hero-bar" style={{ marginBottom: 0 }}>
        <div className="att-hero-info">
          <span className="person-avatar-wrap" style={{ width: 54, height: 54 }}>
            {profile?.avatar_url ? (
              <img src={profile.avatar_url} alt={profile.full_name} className="person-avatar-img" />
            ) : (
              <span className="person-avatar-fallback" style={{ background: 'var(--ds-info-bg)', color: 'var(--blue)', fontSize: 18 }}>
                {initials(profile?.full_name || 'U')}
              </span>
            )}
            <span className={`person-status-dot ${isPresent ? 'dot-online' : 'dot-offline'}`} style={{ width: 13, height: 13 }} />
          </span>
          <div>
            <small>{greet}{bsToday ? ` · ${bsToday}` : ` · ${today}`}</small>
            <strong style={{ fontSize: 20 }}>{lang === 'ne' ? `नमस्ते, ${profile?.full_name}` : `Hi, ${profile?.full_name}`}</strong>
            <small>
              {unit?.name || 'Global Era'} · {isPresent ? 'Present Today' : myAtt?.check_out_at ? 'Checked Out' : 'Not Checked In'}
            </small>
          </div>
        </div>
        <div className="att-hero-actions">
          {!myAtt ? (
            <Btn loading={attBusy} onClick={() => void doCheckIn()}>
              <LogIn size={16} /> {lang === 'ne' ? 'हाजिरी (Check In)' : 'Check In'}
            </Btn>
          ) : !myAtt.check_out_at ? (
            <Btn variant="secondary" loading={attBusy} onClick={() => void doCheckOut()}>
              <LogOut size={16} /> {lang === 'ne' ? 'Check Out' : 'Check Out'}
            </Btn>
          ) : (
            <Badge value="Completed">Done Today</Badge>
          )}
          <Btn variant="secondary" onClick={() => nav('/tasks?new=1')}>
            <Plus size={15} /> {lang === 'ne' ? 'मेरो काम थप्नुहोस्' : 'My Task'}
          </Btn>
          <Btn variant="secondary" onClick={() => nav('/messages')}>
            <MessageSquare size={15} /> {lang === 'ne' ? 'सन्देश' : 'Messages'}
          </Btn>
        </div>
      </Card>

      {/* Live Active Work Timer Card */}
      <Card
        className={`project-card-pro ${mine?.state === 'running' ? 'proj-tone-done' : mine?.state === 'paused' ? 'proj-tone-hold' : 'proj-tone-active'}`}
        style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 16, padding: '20px 22px', cursor: mine || nextAssigned ? 'pointer' : 'default' }}
      >
        <div style={{ minWidth: 0, flex: 1 }}>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 700, color: mine?.state === 'running' ? 'var(--ds-success-fg)' : 'var(--blue)', marginBottom: 4 }}>
            <Timer size={14} />
            {mine?.state === 'running' ? 'CURRENTLY WORKING' : mine?.state === 'paused' ? 'TIMER PAUSED' : 'READY TO START WORK'}
          </div>
          <h3 style={{ margin: '0 0 4px', fontSize: 18, color: 'var(--ds-text)' }}>
            {mine?.tasks?.title || nextAssigned?.title || (lang === 'ne' ? 'अहिले कुनै बाँकी काम छैन' : 'All caught up! No pending task.')}
          </h3>
          <small style={{ color: 'var(--ds-text-muted)', fontSize: 12 }}>
            Admin SLA Clock: {duration(clockSeconds(adminClock, now))} {adminClock?.stopped_at ? '· Approved' : '· Running since assignment'}
          </small>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
          <div className="mono" style={{ fontSize: 28, fontWeight: 800, color: 'var(--ds-text)', fontVariantNumeric: 'tabular-nums' }}>
            {duration(liveSeconds(mine, now))}
          </div>
          <Btn onClick={() => nav(mine ? `/tasks/${mine.task_id}` : nextAssigned ? `/tasks/${nextAssigned.id}` : '/tasks')}>
            {mine?.state === 'running' ? <Pause size={16} /> : <Play size={16} />}
            {mine ? (lang === 'ne' ? 'टाइमर हेर्नुहोस्' : 'Manage Timer') : nextAssigned ? (lang === 'ne' ? 'काम सुरु गर्नुहोस्' : 'Start Work') : (lang === 'ne' ? 'मेरा काम' : 'My Tasks')}
          </Btn>
        </div>
      </Card>

      {/* 4 Clean Personal KPI Cards */}
      <div className="task-summary" style={{ marginBottom: 0 }}>
        <Card className="kpi-accent-blue"><strong>{dueTodayCount}</strong><span>{lang === 'ne' ? 'आजका काम' : 'Due Today'}</span></Card>
        <Card className="kpi-accent-amber"><strong>{overdueCount}</strong><span>{lang === 'ne' ? 'समय नाघेको' : 'Overdue'}</span></Card>
        <Card><strong>{reviewCount}</strong><span>{lang === 'ne' ? 'समीक्षामा' : 'In Review'}</span></Card>
        <Card className="kpi-accent-green"><strong>{doneCount}</strong><span>{lang === 'ne' ? 'पूरा गरेका' : 'Completed'}</span></Card>
      </div>

      {/* 2 Clean Bottom Columns: Focus Tasks + Notices */}
      <div className="dashboard-columns">
        <Card className="dashboard-section">
          <div className="section-title">
            <div>
              <h3><ListChecks size={17} style={{ verticalAlign: 'middle', marginRight: 6 }} />{lang === 'ne' ? 'मेरा प्राथमिकता काम' : 'My Focus Tasks'}</h3>
              <p>{lang === 'ne' ? 'काम खोलेर Start Work वा फोटो Evidence राख्नुहोस्' : 'Click any task to start timer or upload evidence'}</p>
            </div>
            <PrimaryLink onClick={() => nav('/tasks')}>{lang === 'ne' ? 'सबै हेर्नुहोस्' : 'View all'}</PrimaryLink>
          </div>
          {focusList.length ? (
            <div className="form-stack" style={{ gap: 8 }}>
              {focusList.map((t) => (
                <button key={t.id} type="button" className="qv-cell" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, cursor: 'pointer', textAlign: 'left', width: '100%' }} onClick={() => nav(`/tasks/${t.id}`)}>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <b style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{t.title}</b>
                    <small style={{ margin: 0 }}>{t.task_no} · {t.due_date ? dateLabel(t.due_date) : 'Flexible'}</small>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flex: 'none' }}>
                    <Badge value={isOverdue(t) ? 'Overdue' : t.status} />
                    <ChevronRight size={15} />
                  </div>
                </button>
              ))}
            </div>
          ) : (
            <div className="soft-empty">{lang === 'ne' ? 'कुनै बाँकी काम छैन। राम्रो काम!' : 'No pending tasks. Great work!'}</div>
          )}
        </Card>

        <Card className="dashboard-section">
          <div className="section-title">
            <div>
              <h3><Megaphone size={17} style={{ verticalAlign: 'middle', marginRight: 6 }} />{lang === 'ne' ? 'ताजा सूचना' : 'Latest Notices'}</h3>
              <p>{lang === 'ne' ? 'संस्थाका महत्वपूर्ण सन्देशहरू' : 'Important updates for your team'}</p>
            </div>
            <PrimaryLink onClick={() => nav('/notices')}>{lang === 'ne' ? 'सबै' : 'All'} <ArrowRight size={13} /></PrimaryLink>
          </div>
          {activeNotices.length ? activeNotices.map((n) => (
            <div className="notice-preview" key={n.id}>
              <span className={`notice-dot notice-${n.priority.toLowerCase()}`} />
              <div>
                <b>{n.title}</b>
                <p>{n.message}</p>
                <small><Badge value={n.priority} /></small>
              </div>
            </div>
          )) : <div className="soft-empty">{lang === 'ne' ? 'अहिले कुनै सूचना छैन।' : 'No active notices.'}</div>}
        </Card>
      </div>
    </div>
  )
}
