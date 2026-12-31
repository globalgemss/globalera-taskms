import { Clock3, Timer, Hourglass, CalendarClock } from 'lucide-react'
import type { Task } from '../lib/types'
import { compactTime, liveSeconds, type TaskTimer } from '../lib/timers'
import { isOverdue, dateLabel } from '../lib/utils'

function formatGap(ms: number) {
  if (!Number.isFinite(ms) || ms <= 0) return '0m'
  const totalMin = Math.floor(ms / 60_000)
  const days = Math.floor(totalMin / 1440)
  const hrs = Math.floor((totalMin % 1440) / 60)
  const mins = totalMin % 60
  if (days > 0) return `${days}d ${hrs}h`
  if (hrs > 0) return `${hrs}h ${mins}m`
  return `${mins}m`
}

export function TaskClockStrip({
  task,
  timers,
  compact = false,
}: {
  task: Task
  timers: TaskTimer[]
  compact?: boolean
}) {
  const now = Date.now()
  const taskTimers = timers.filter((z) => z.task_id === task.id)
  const activeSecs = taskTimers.reduce((sum, z) => sum + liveSeconds(z, now), 0)
  const isRunning = taskTimers.some((z) => z.state === 'running')
  const estSecs = Math.max(0, Number(task.estimated_minutes) || 0) * 60
  const overEstimate = estSecs > 0 && activeSecs > estSecs

  // 1. Admin SLA / Turnaround Clock: Created -> Completed (or Now)
  const createdMs = task.created_at ? new Date(task.created_at).getTime() : now
  const endMs = task.completed_at ? new Date(task.completed_at).getTime() : now
  const slaLabel = formatGap(Math.max(0, endMs - createdMs))
  const slaNote = task.completed_at ? 'Total turnaround' : 'Since assigned'

  // 2. Start Delay: Scheduled start_date (if set) or created_at -> earliest staff timer.started_at
  const firstStartMs = taskTimers
    .map((z) => (z.started_at ? new Date(z.started_at).getTime() : 0))
    .filter((v) => v > 0)
    .sort((a, b) => a - b)[0]

  const plannedStartMs = task.start_date
    ? new Date(`${task.start_date}T00:00:00`).getTime()
    : createdMs
  // Only count delay from the later of created_at vs scheduled start_date
  const baselineStartMs = Math.max(createdMs, plannedStartMs)

  let delayValue = 'Not started'
  let delayNote = 'Waiting for Start Work'
  let delayTone: 'neutral' | 'warn' | 'ok' = 'neutral'
  if (firstStartMs) {
    const gap = Math.max(0, firstStartMs - baselineStartMs)
    delayValue = gap < 60_000 ? 'Immediate' : formatGap(gap)
    delayNote = task.start_date ? `After ${dateLabel(task.start_date)}` : 'After assigned'
    delayTone = gap > 4 * 3_600_000 ? 'warn' : 'ok'
  } else if (now > baselineStartMs + 2 * 3_600_000 && !['Completed', 'Cancelled'].includes(task.status)) {
    delayTone = 'warn'
    delayNote = `Waiting ${formatGap(now - baselineStartMs)}`
  }

  // 3. Deadline / SLA Status
  let dueValue = 'No Due Date'
  let dueNote = 'Flexible schedule'
  let dueTone: 'neutral' | 'ok' | 'warn' | 'danger' = 'neutral'
  if (task.due_date) {
    const dueEndMs = new Date(`${task.due_date}T${task.due_time || '23:59'}:59`).getTime()
    dueNote = `${dateLabel(task.due_date)}${task.due_time ? ` · ${task.due_time}` : ''}`
    if (task.status === 'Completed') {
      const doneLate = task.completed_at && new Date(task.completed_at).getTime() > dueEndMs
      dueValue = doneLate ? 'Delivered Late' : 'On Time'
      dueTone = doneLate ? 'danger' : 'ok'
    } else if (isOverdue(task)) {
      dueValue = 'Overdue'
      dueTone = 'danger'
    } else if (overEstimate) {
      dueValue = 'Over Estimate'
      dueTone = 'warn'
    } else {
      dueValue = 'On Track'
      dueTone = 'ok'
    }
  } else if (overEstimate) {
    dueValue = 'Over Estimate'
    dueTone = 'warn'
  }

  return (
    <div className={`clock-strip ${compact ? 'clock-strip-compact' : ''}`} aria-label="Task timing and SLA summary">
      <div className="clock-cell">
        <small><Clock3 size={13} /> Admin SLA</small>
        <strong>{slaLabel}</strong>
        <span>{slaNote}</span>
      </div>
      <div className={`clock-cell ${overEstimate ? 'tone-warn' : isRunning ? 'tone-ok' : ''}`}>
        <small><Timer size={13} /> Active Work</small>
        <strong>{compactTime(activeSecs)}</strong>
        <span>{estSecs > 0 ? `Est. ${task.estimated_minutes}m${overEstimate ? ' · Over' : ''}` : isRunning ? 'Timer running' : 'No estimate'}</span>
      </div>
      <div className={`clock-cell tone-${delayTone}`}>
        <small><Hourglass size={13} /> Start Delay</small>
        <strong>{delayValue}</strong>
        <span>{delayNote}</span>
      </div>
      <div className={`clock-cell tone-${dueTone}`}>
        <small><CalendarClock size={13} /> Deadline</small>
        <strong>{dueValue}</strong>
        <span>{dueNote}</span>
      </div>
    </div>
  )
}
