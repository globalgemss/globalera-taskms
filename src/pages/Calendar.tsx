import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import {
  ChevronLeft,
  ChevronRight,
  CalendarDays,
  Grid2x2,
  List,
  Flag,
  Plus,
  X,
  ArrowRight,
  AlertTriangle,
} from 'lucide-react'
import { useTasks } from '../lib/data'
import { useUnit } from '../lib/units'
import { supabase } from '../lib/supabase'
import {
  adToBs,
  bsToAd,
  getBsMonthDays,
  BS_MONTH_NAMES_NE,
  toNepaliDigits,
} from '../lib/nepaliDate'
import { dateLabel, isOverdue, todayNP } from '../lib/utils'
import { Badge, Btn, Card, Empty, PageTitle, Surface } from '../components/UI'

type CalSystem = 'en' | 'ne'
type CalView = 'month' | 'agenda'

type HolidayRow = {
  id: string
  title: string
  start_date: string
  end_date: string
  notes?: string | null
  active?: boolean
}

type DayCell = {
  iso: string
  primaryNum: string
  secondaryLabel: string
  weekday: number
  outside: boolean
  isToday: boolean
}

const AD_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const WEEKDAYS_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const WEEKDAYS_NE = ['आइत', 'सोम', 'मंगल', 'बुध', 'बिही', 'शुक्र', 'शनि']

const SYS_KEY = 'taskms_cal_system_v1'
const VIEW_KEY = 'taskms_cal_view_v1'

function readSys(): CalSystem {
  try { const v = localStorage.getItem(SYS_KEY); if (v === 'en' || v === 'ne') return v } catch { /* ignore */ }
  return 'ne'
}
function readView(): CalView {
  try { const v = localStorage.getItem(VIEW_KEY); if (v === 'month' || v === 'agenda') return v } catch { /* ignore */ }
  return 'month'
}

export default function Calendar() {
  const nav = useNavigate()
  const { unitId } = useUnit()
  const { data: tasks = [] } = useTasks()
  const todayIso = todayNP()
  const todayBs = adToBs(todayIso)

  const [calSys, setCalSysState] = useState<CalSystem>(() => readSys())
  const [calView, setCalViewState] = useState<CalView>(() => readView())
  const [adYear, setAdYear] = useState(() => Number(todayIso.slice(0, 4)))
  const [adMonth, setAdMonth] = useState(() => Number(todayIso.slice(5, 7)))
  const [bsYear, setBsYear] = useState(() => todayBs?.year || 2083)
  const [bsMonth, setBsMonth] = useState(() => todayBs?.month || 9)
  const [selectedIso, setSelectedIso] = useState<string | null>(null)

  const setCalSys = (s: CalSystem) => { setCalSysState(s); try { localStorage.setItem(SYS_KEY, s) } catch { /* ignore */ } }
  const setCalView = (v: CalView) => { setCalViewState(v); try { localStorage.setItem(VIEW_KEY, v) } catch { /* ignore */ } }

  const { data: holidays = [] } = useQuery({
    queryKey: ['calendar_holidays', unitId],
    queryFn: async () => {
      let q = supabase.from('work_holidays').select('id,title,start_date,end_date,notes,active').order('start_date')
      if (unitId) q = q.eq('unit_id', unitId)
      const { data } = await q
      return ((data || []) as HolidayRow[]).filter((h) => h.active !== false)
    },
  })

  const tasksByDay = useMemo(() => {
    const map = new Map<string, typeof tasks>()
    for (const t of tasks) {
      if (!t.due_date) continue
      const k = t.due_date.slice(0, 10)
      const arr = map.get(k) || []
      arr.push(t)
      map.set(k, arr)
    }
    return map
  }, [tasks])

  const holidaysOnDay = (iso: string) =>
    holidays.filter((h) => h.start_date <= iso && (h.end_date || h.start_date) >= iso)

  const cells: DayCell[] = useMemo(() => {
    if (calSys === 'en') {
      const first = new Date(Date.UTC(adYear, adMonth - 1, 1))
      const startDow = first.getUTCDay()
      const dim = new Date(Date.UTC(adYear, adMonth, 0)).getUTCDate()
      const out: DayCell[] = []
      for (let i = 0; i < 42; i++) {
        const d = new Date(Date.UTC(adYear, adMonth - 1, 1 - startDow + i))
        const iso = d.toISOString().slice(0, 10)
        const outside = d.getUTCMonth() !== adMonth - 1
        const bs = adToBs(iso)
        out.push({
          iso,
          primaryNum: String(d.getUTCDate()),
          secondaryLabel: bs ? `${toNepaliDigits(bs.day)}` : '',
          weekday: d.getUTCDay(),
          outside,
          isToday: iso === todayIso,
        })
        if (i >= startDow + dim - 1 && (i + 1) % 7 === 0) break
      }
      return out
    }
    // Bikram Sambat (BS) monthly grid
    const firstAd = bsToAd(bsYear, bsMonth, 1)
    if (!firstAd) return []
    const startDow = new Date(`${firstAd}T00:00:00Z`).getUTCDay()
    const dim = getBsMonthDays(bsYear, bsMonth)
    const out: DayCell[] = []
    for (let i = 0; i < 42; i++) {
      const dayOffset = i - startDow
      const adDate = new Date(new Date(`${firstAd}T00:00:00Z`).getTime() + dayOffset * 86400000)
      const iso = adDate.toISOString().slice(0, 10)
      const bs = adToBs(iso)
      const outside = dayOffset < 0 || dayOffset >= dim
      out.push({
        iso,
        primaryNum: bs ? toNepaliDigits(bs.day) : String(adDate.getUTCDate()),
        secondaryLabel: `${adDate.getUTCDate()}`,
        weekday: adDate.getUTCDay(),
        outside,
        isToday: iso === todayIso,
      })
      if (i >= startDow + dim - 1 && (i + 1) % 7 === 0) break
    }
    return out
  }, [calSys, adYear, adMonth, bsYear, bsMonth, todayIso])

  const monthHeading = useMemo(() => {
    if (calSys === 'en') {
      const midIso = `${adYear}-${String(adMonth).padStart(2, '0')}-15`
      const bs = adToBs(midIso)
      return {
        primary: `${AD_MONTHS[adMonth - 1]} ${adYear}`,
        secondary: bs ? `${bs.monthNameNe} ${toNepaliDigits(bs.year)} बि.सं.` : '',
      }
    }
    const startAd = bsToAd(bsYear, bsMonth, 1)
    const endAd = bsToAd(bsYear, bsMonth, getBsMonthDays(bsYear, bsMonth))
    const m1 = startAd ? AD_MONTHS[Number(startAd.slice(5, 7)) - 1]?.slice(0, 3) : ''
    const m2 = endAd ? AD_MONTHS[Number(endAd.slice(5, 7)) - 1]?.slice(0, 3) : ''
    const y2 = endAd ? endAd.slice(0, 4) : ''
    return {
      primary: `${BS_MONTH_NAMES_NE[bsMonth - 1]} ${toNepaliDigits(bsYear)}`,
      secondary: `${m1}${m2 && m2 !== m1 ? ` / ${m2}` : ''} ${y2} AD`,
    }
  }, [calSys, adYear, adMonth, bsYear, bsMonth])

  function shiftMonth(delta: number) {
    if (calSys === 'en') {
      let y = adYear
      let m = adMonth + delta
      if (m < 1) { m = 12; y-- }
      if (m > 12) { m = 1; y++ }
      setAdYear(y); setAdMonth(m)
    } else {
      let y = bsYear
      let m = bsMonth + delta
      if (m < 1) { m = 12; y-- }
      if (m > 12) { m = 1; y++ }
      if (y >= 2081 && y <= 2087) { setBsYear(y); setBsMonth(m) }
    }
  }

  function goToday() {
    setAdYear(Number(todayIso.slice(0, 4)))
    setAdMonth(Number(todayIso.slice(5, 7)))
    if (todayBs) { setBsYear(todayBs.year); setBsMonth(todayBs.month) }
  }

  const inMonthIsos = useMemo(() => new Set(cells.filter((c) => !c.outside).map((c) => c.iso)), [cells])
  const monthTasks = useMemo(
    () => tasks.filter((t) => t.due_date && inMonthIsos.has(t.due_date.slice(0, 10))).sort((a, b) => (a.due_date || '').localeCompare(b.due_date || '')),
    [tasks, inMonthIsos],
  )
  const monthHolidayCount = useMemo(
    () => holidays.filter((h) => inMonthIsos.has(h.start_date.slice(0, 10))).length,
    [holidays, inMonthIsos],
  )
  const agendaGroups = useMemo(() => [...new Set(monthTasks.map((t) => t.due_date!.slice(0, 10)))], [monthTasks])

  const selectedBs = selectedIso ? adToBs(selectedIso) : null
  const selectedTasks = selectedIso ? tasksByDay.get(selectedIso) || [] : []
  const selectedHolidays = selectedIso ? holidaysOnDay(selectedIso) : []

  return (
    <div className="fade-in">
      <PageTitle
        title={calSys === 'ne' ? 'कार्य पात्रो (नेपाली / BS)' : 'Work Calendar (English / AD)'}
        description="Switch effortlessly between Bikram Sambat (BS) and Gregorian (AD) calendars."
        action={
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <div className="view-switch" role="tablist" aria-label="Calendar system">
              <button type="button" role="tab" aria-selected={calSys === 'ne'} className={calSys === 'ne' ? 'active' : ''} onClick={() => setCalSys('ne')}>नेपाली (BS)</button>
              <button type="button" role="tab" aria-selected={calSys === 'en'} className={calSys === 'en' ? 'active' : ''} onClick={() => setCalSys('en')}>English (AD)</button>
            </div>
            <div className="view-switch" role="tablist" aria-label="Calendar view">
              <button type="button" role="tab" aria-selected={calView === 'month'} className={calView === 'month' ? 'active' : ''} onClick={() => setCalView('month')}><Grid2x2 size={14} /><span>Month</span></button>
              <button type="button" role="tab" aria-selected={calView === 'agenda'} className={calView === 'agenda' ? 'active' : ''} onClick={() => setCalView('agenda')}><List size={14} /><span>Agenda</span></button>
            </div>
          </div>
        }
      />

      <div className="task-summary">
        <Card className="kpi-accent-blue"><strong>{monthTasks.length}</strong><span>Tasks This Month</span></Card>
        <Card className="kpi-accent-amber"><strong>{monthTasks.filter(isOverdue).length}</strong><span>Overdue</span></Card>
        <Card className="kpi-accent-green"><strong>{monthTasks.filter((t) => t.status === 'Completed').length}</strong><span>Completed</span></Card>
        <Card><strong>{monthHolidayCount}</strong><span>Holidays</span></Card>
      </div>

      <Card className="cal-shell">
        <div className="cal-header">
          <div className="cal-title-block">
            <span className="proj-folder-mini"><CalendarDays size={18} /></span>
            <div>
              <h2>{monthHeading.primary}</h2>
              <small>{monthHeading.secondary}</small>
            </div>
          </div>
          <div className="cal-nav-controls">
            <Btn variant="secondary" type="button" style={{ minHeight: 34, padding: '0 12px', fontSize: 12 }} onClick={goToday}>
              {calSys === 'ne' ? 'आज' : 'Today'}
            </Btn>
            <button type="button" className="tbl-icon-btn cal-arrow" aria-label="Previous month" onClick={() => shiftMonth(-1)}><ChevronLeft size={18} /></button>
            <button type="button" className="tbl-icon-btn cal-arrow" aria-label="Next month" onClick={() => shiftMonth(1)}><ChevronRight size={18} /></button>
          </div>
        </div>

        {calView === 'month' ? (
          <div className="cal-grid-wrap">
            <div className="cal-weekdays">
              {(calSys === 'ne' ? WEEKDAYS_NE : WEEKDAYS_EN).map((d, i) => (
                <div key={d} className={i === 6 ? 'cal-sat' : ''}>{d}</div>
              ))}
            </div>
            <div className="cal-grid">
              {cells.map((cell) => {
                const dayTasks = tasksByDay.get(cell.iso) || []
                const dayHols = holidaysOnDay(cell.iso)
                const isSat = cell.weekday === 6
                return (
                  <button
                    key={cell.iso}
                    type="button"
                    onClick={() => setSelectedIso(cell.iso)}
                    className={`cal-cell ${cell.outside ? 'cal-outside' : ''} ${cell.isToday ? 'cal-today' : ''} ${isSat ? 'cal-sat-cell' : ''} ${dayHols.length ? 'cal-has-holiday' : ''}`}
                  >
                    <div className="cal-cell-top">
                      <span className="cal-num-primary">{cell.primaryNum}</span>
                      <span className="cal-num-secondary">{cell.secondaryLabel}</span>
                    </div>
                    <div className="cal-cell-events">
                      {dayHols.slice(0, 1).map((h) => (
                        <span key={h.id} className="cal-ev cal-ev-hol"><Flag size={10} /> {h.title}</span>
                      ))}
                      {dayTasks.slice(0, dayHols.length ? 1 : 2).map((t) => (
                        <span key={t.id} className={`cal-ev ${isOverdue(t) ? 'cal-ev-overdue' : t.status === 'Completed' ? 'cal-ev-done' : 'cal-ev-task'}`}>
                          {t.title}
                        </span>
                      ))}
                      {dayTasks.length + dayHols.length > 2 && (
                        <span className="cal-more">+{dayTasks.length + dayHols.length - 2} more</span>
                      )}
                    </div>
                  </button>
                )
              })}
            </div>
          </div>
        ) : (
          <div style={{ padding: 14 }}>
            {agendaGroups.length ? agendaGroups.map((day) => {
              const bs = adToBs(day)
              return (
                <section key={day} className="calendar-day">
                  <h3>{dateLabel(day)}{bs ? ` · ${bs.formattedNe}` : ''}</h3>
                  {(tasksByDay.get(day) || []).map((t) => (
                    <button className="calendar-task" key={t.id} onClick={() => nav(`/tasks/${t.id}`)}>
                      <div><strong>{t.title}</strong><small>{t.task_no} · {t.projects?.name || 'General'}</small></div>
                      <Badge value={isOverdue(t) ? 'Overdue' : t.status} />
                      {isOverdue(t) && <AlertTriangle size={16} />}
                      <ArrowRight size={16} />
                    </button>
                  ))}
                </section>
              )
            }) : <Empty title="No tasks scheduled this month" description="Switch months or add a task with a due date." />}
          </div>
        )}
      </Card>

      <Surface
        size="compact"
        open={Boolean(selectedIso)}
        onOpenChange={(v) => { if (!v) setSelectedIso(null) }}
        title={selectedIso ? `${dateLabel(selectedIso)}` : 'Day Details'}
        description={selectedBs ? `${selectedBs.formattedNe} (${selectedBs.formatted})` : undefined}
        footer={
          <>
            <Btn variant="secondary" type="button" onClick={() => setSelectedIso(null)}><X size={15} /> Close</Btn>
            <Btn type="button" onClick={() => { setSelectedIso(null); nav('/tasks?new=1') }}><Plus size={15} /> New Task</Btn>
          </>
        }
      >
        <div className="form-stack">
          {selectedHolidays.map((h) => (
            <div key={h.id} className="project-card-pro task-tone-overdue" style={{ padding: '10px 12px' }}>
              <strong style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13 }}><Flag size={14} /> {h.title}</strong>
              {h.notes && <small style={{ color: 'var(--ds-text-muted)' }}>{h.notes}</small>}
            </div>
          ))}
          {selectedTasks.length ? selectedTasks.map((t) => (
            <button
              key={t.id}
              type="button"
              className="qv-cell"
              style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, cursor: 'pointer', textAlign: 'left', width: '100%' }}
              onClick={() => { setSelectedIso(null); nav(`/tasks/${t.id}`) }}
            >
              <span style={{ minWidth: 0 }}>
                <b style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{t.title}</b>
                <small style={{ margin: 0 }}>{t.task_no} · {t.projects?.name || 'General'}</small>
              </span>
              <Badge value={isOverdue(t) ? 'Overdue' : t.status} />
            </button>
          )) : !selectedHolidays.length ? (
            <div className="qv-desc">No tasks or holidays scheduled on this date.</div>
          ) : null}
        </div>
      </Surface>
    </div>
  )
}
