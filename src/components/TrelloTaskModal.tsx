import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Check,
  Copy,
  ExternalLink,
  Eye,
  FileUp,
  ListChecks,
  MoreHorizontal,
  Pause,
  Play,
  Send,
  X,
  CalendarClock,
  ArrowRight,
  MessageSquare,
} from 'lucide-react'
import { toast } from 'sonner'
import { api, supabase, uploadEvidenceFile } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { useUnit } from '../lib/units'
import { keys } from '../lib/data'
import { duration, liveSeconds, timerKeys, type TaskTimer } from '../lib/timers'
import type { Task, TaskNote, Timeline } from '../lib/types'
import { dateLabel, isOverdue, when } from '../lib/utils'

function isSelfTaskFor(t: Task, userId?: string) {
  return Boolean(
    userId &&
      t.created_by === userId &&
      t.task_assignees?.length === 1 &&
      t.task_assignees[0].user_id === userId,
  )
}

export function TrelloTaskModal({
  task,
  timers,
  now,
  onClose,
  onToggleTimer,
}: {
  task: Task | null
  timers: TaskTimer[]
  now: number
  onClose: () => void
  onToggleTimer: (e: React.MouseEvent, t: Task) => void
}) {
  const nav = useNavigate()
  const qc = useQueryClient()
  const { profile } = useAuth()
  const { unitId } = useUnit()
  const [menuOpen, setMenuOpen] = useState(false)
  const [comment, setComment] = useState('')
  const [checkText, setCheckText] = useState('')
  const [desc, setDesc] = useState('')
  const [descDirty, setDescDirty] = useState(false)
  const [busy, setBusy] = useState(false)

  const id = task?.id || ''

  useEffect(() => {
    setDesc(task?.description || '')
    setDescDirty(false)
    setMenuOpen(false)
    setComment('')
    setCheckText('')
  }, [id, task?.description])

  useEffect(() => {
    if (!task) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [task, onClose])

  const { data: checklist = [] } = useQuery({
    queryKey: ['task-checklist', id],
    enabled: Boolean(id),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('task_checklist')
        .select('*')
        .eq('task_id', id)
        .order('sort_order')
      if (error) throw error
      return (data || []) as { id: string; label: string; is_done: boolean }[]
    },
  })

  const { data: notes = [] } = useQuery({
    queryKey: ['notes', id],
    enabled: Boolean(id),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('task_notes')
        .select('*')
        .eq('task_id', id)
        .order('created_at', { ascending: false })
        .limit(40)
      if (error) throw error
      return (data || []) as TaskNote[]
    },
  })

  const { data: timeline = [] } = useQuery({
    queryKey: ['timeline', id],
    enabled: Boolean(id),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('task_timeline')
        .select('*')
        .eq('task_id', id)
        .order('created_at', { ascending: false })
        .limit(40)
      if (error) throw error
      return (data || []) as Timeline[]
    },
  })

  if (!task) return null

  const isStaff = profile?.role === 'staff'
  const isSelf = isSelfTaskFor(task, profile?.id)
  const canManage = !isStaff
  const canEditDesc = canManage
  const done = task.status === 'Completed'
  const overdue = isOverdue(task)

  const taskTimers = timers.filter((z) => z.task_id === task.id)
  const myTimer = taskTimers.find((z) => z.user_id === profile?.id)
  const ctrlTimer =
    myTimer ||
    (!isStaff
      ? taskTimers.find((z) => z.state === 'running') ||
        taskTimers.find((z) => z.state === 'paused') ||
        taskTimers[0]
      : undefined)
  const state = ctrlTimer?.state || 'ready'
  const running = state === 'running'
  const paused = state === 'paused'
  const secs = taskTimers.reduce((a, z) => a + liveSeconds(z, now), 0)
  const canToggleTimer =
    !['Completed', 'Cancelled', 'Review'].includes(task.status) &&
    Boolean(myTimer || (isSelf && profile?.id) || task.task_assignees?.some((a) => a.user_id === profile?.id) || !isStaff)

  const okCount = checklist.filter((c) => c.is_done).length
  const clPct = checklist.length ? Math.round((okCount / checklist.length) * 100) : task.progress

  async function refresh() {
    await Promise.all([
      qc.invalidateQueries({ queryKey: keys.tasks }),
      qc.invalidateQueries({ queryKey: timerKeys.all }),
      qc.invalidateQueries({ queryKey: ['task-checklist', id] }),
      qc.invalidateQueries({ queryKey: ['notes', id] }),
      qc.invalidateQueries({ queryKey: ['timeline', id] }),
    ])
  }

  async function toggleDone() {
    if (busy || !task) return
    if (isStaff && !isSelf) {
      if (task.status === 'In Progress') {
        try {
          setBusy(true)
          await api('change_status', { task_id: task.id, status: 'Review' })
          toast.success('Submitted for Manager Review')
          await refresh()
        } catch (e) { toast.error((e as Error).message) } finally { setBusy(false) }
      } else {
        toast.info('Completion requires Manager Review → Approve.')
      }
      return
    }
    const next = done ? 'In Progress' : 'Completed'
    try {
      setBusy(true)
      await api('change_status', { task_id: task.id, status: next })
      toast.success(next === 'Completed' ? 'Task marked Completed!' : 'Task reopened')
      await refresh()
    } catch (e) { toast.error((e as Error).message) } finally { setBusy(false) }
  }

  async function saveDesc() {
    if (!canEditDesc || !descDirty || !task) return
    try {
      await api('update_task', {
        task_id: task.id,
        title: task.title,
        description: desc,
        priority: task.priority,
        start_date: task.start_date || '',
        due_date: task.due_date || '',
      })
      setDescDirty(false)
      toast.success('Description saved')
      await refresh()
    } catch (e) { toast.error((e as Error).message) }
  }

  async function addCheck(e: React.FormEvent) {
    e.preventDefault()
    if (!checkText.trim() || !task) return
    try {
      await api('add_checklist', { task_id: task.id, label: checkText.trim() })
      setCheckText('')
      await refresh()
    } catch (err) { toast.error((err as Error).message) }
  }

  async function toggleCheck(itemId: string, val: boolean) {
    if (!task) return
    try {
      await api('toggle_checklist', { task_id: task.id, item_id: itemId, is_done: val })
      await refresh()
    } catch (err) { toast.error((err as Error).message) }
  }

  async function postComment(e: React.FormEvent) {
    e.preventDefault()
    if (!comment.trim() || !task) return
    try {
      await api('add_note', { task_id: task.id, body: comment.trim(), visibility: 'Team' })
      setComment('')
      toast.success('Comment posted')
      await refresh()
    } catch (err) { toast.error((err as Error).message) }
  }

  async function handleUpload(file?: File) {
    if (!file || !task) return
    try {
      const up = await uploadEvidenceFile(file)
      await api('add_evidence', { task_id: task.id, label: up.name, url: up.url })
      toast.success('Attachment uploaded to R2')
      await refresh()
    } catch (err) { toast.error((err as Error).message) }
  }

  async function duplicateTask() {
    if (!task) return
    setMenuOpen(false)
    try {
      setBusy(true)
      await api('create_task', {
        unit_id: task.unit_id || unitId,
        project_id: task.project_id || '',
        title: `${task.title} (Copy)`,
        description: task.description || '',
        priority: task.priority,
        due_date: task.due_date || '',
        start_date: task.start_date || '',
        due_time: task.due_time || '',
        estimated_minutes: task.estimated_minutes || 60,
        assignees: isStaff && profile?.id ? [profile.id] : (task.task_assignees || []).map((a) => a.user_id),
        client_request_id: crypto.randomUUID(),
      })
      toast.success('Task duplicated!')
      await refresh()
    } catch (err) { toast.error((err as Error).message) } finally { setBusy(false) }
  }

  async function moveToReview() {
    if (!task) return
    setMenuOpen(false)
    try {
      await api('change_status', { task_id: task.id, status: 'Review' })
      toast.success('Moved to Review')
      await refresh()
    } catch (err) { toast.error((err as Error).message) }
  }

  const feed = [
    ...notes.map((n) => ({
      id: `n-${n.id}`,
      at: n.created_at,
      isComment: true,
      title: 'Team Note',
      text: n.body,
    })),
    ...timeline.map((ev) => ({
      id: `t-${ev.id}`,
      at: ev.created_at,
      isComment: false,
      title: ev.entry_type,
      text: ev.description,
    })),
  ]
    .sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime())
    .slice(0, 30)

  return (
    <div className="trello-backdrop" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="trello-sheet" role="dialog" aria-modal="true" aria-label={task.title}>
        <div className="trello-head">
          <div className="trello-head-left">
            <span className="trello-inbox-pill">{isSelf ? 'Self Task' : 'Assigned'} · {task.task_no}</span>
            <span className="muted" style={{ fontSize: 12 }}>{task.projects?.name || 'General'}</span>
          </div>
          <div className="trello-head-actions">
            <button type="button" className="trello-icon-btn" title="Open Full Task Page" onClick={() => { const tid = task.id; onClose(); nav(`/tasks/${tid}`) }}>
              <ExternalLink size={16} />
            </button>
            <button type="button" className="trello-icon-btn" title="More actions" onClick={() => setMenuOpen((v) => !v)}>
              <MoreHorizontal size={18} />
            </button>
            <button type="button" className="trello-icon-btn" title="Close" onClick={onClose}>
              <X size={18} />
            </button>
            {menuOpen && (
              <div className="trello-menu">
                {task.status === 'In Progress' && (
                  <button type="button" onClick={() => void moveToReview()}><ArrowRight size={14} /> Move to Review</button>
                )}
                <button type="button" onClick={() => void duplicateTask()}><Copy size={14} /> Copy / Duplicate</button>
                <button type="button" onClick={() => { const tid = task.id; onClose(); nav(`/tasks/${tid}`) }}><Eye size={14} /> Open Full Page</button>
              </div>
            )}
          </div>
        </div>

        <div className="trello-split">
          <div className="trello-left">
            <div className="trello-title-row">
              <button
                type="button"
                className={`trello-check-circle ${done ? 'done' : ''}`}
                disabled={busy}
                onClick={() => void toggleDone()}
                title={done ? 'Reopen task' : isSelf || canManage ? 'Mark complete' : 'Send for review'}
              >
                {done ? <Check size={14} strokeWidth={3} /> : null}
              </button>
              <div style={{ minWidth: 0 }}>
                <h2 className={`trello-title-lg ${done ? 'done' : ''}`}>{task.title}</h2>
                <small className="muted">
                  Status: <b>{overdue ? 'Overdue' : task.status}</b>
                  {task.due_date ? <> · Due: <b>{dateLabel(task.due_date)}{task.due_time ? ` · ${task.due_time}` : ''}</b></> : null}
                </small>
              </div>
            </div>

            <div className="trello-pill-row">
              {canToggleTimer ? (
                <button
                  type="button"
                  className={`trello-qpill ${running ? 'is-running' : paused ? 'is-paused' : ''}`}
                  onClick={(e) => onToggleTimer(e, task)}
                >
                  <i className="inline-timer-dot" />
                  <span>{duration(secs)}</span>
                  {running ? <Pause size={13} /> : <Play size={13} />}
                </button>
              ) : (
                <span className="trello-qpill">{duration(secs)}</span>
              )}
              <span className="trello-qpill" style={{ cursor: 'default' }}>
                <CalendarClock size={14} /> {task.due_date ? dateLabel(task.due_date) : 'No due date'}
              </span>
              <button type="button" className="trello-qpill" onClick={() => document.getElementById('trello-cl-input')?.focus()}>
                <ListChecks size={14} /> Checklist ({okCount}/{checklist.length})
              </button>
              <label className="trello-qpill" style={{ cursor: 'pointer' }}>
                <FileUp size={14} /> Attachment
                <input type="file" hidden accept=".pdf,.png,.jpg,.jpeg,.webp,.doc,.docx,.xls,.xlsx,.txt,.csv" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; void handleUpload(f) }} />
              </label>
            </div>

            <div>
              <div className="trello-sec-label">Labels</div>
              <div className="trello-labels">
                <span className={`trello-lbl prio-${task.priority.toLowerCase()}`}>{task.priority}</span>
                {task.projects?.name && <span className="trello-lbl lbl-indigo">{task.projects.name}</span>}
                {isSelf && <span className="trello-lbl lbl-green">Self Task</span>}
                {overdue && <span className="trello-lbl lbl-rose">Overdue</span>}
              </div>
            </div>

            <div>
              <div className="trello-sec-label" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span>Description</span>
                {canEditDesc && descDirty && (
                  <button type="button" className="trello-save-inline" onClick={() => void saveDesc()}>Save</button>
                )}
              </div>
              <textarea
                className="trello-desc-box"
                readOnly={!canEditDesc}
                value={desc}
                placeholder="No description added yet…"
                onChange={(e) => { setDesc(e.target.value); setDescDirty(true) }}
                onBlur={() => void saveDesc()}
              />
            </div>

            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                <span className="trello-sec-label" style={{ margin: 0 }}>Checklist</span>
                <small className="muted" style={{ fontWeight: 700 }}>{clPct}%</small>
              </div>
              <div className="trello-cl-bar"><i style={{ width: `${clPct}%` }} /></div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                {checklist.map((item) => (
                  <label key={item.id} className={`trello-cl-item ${item.is_done ? 'done' : ''}`}>
                    <input type="checkbox" checked={item.is_done} onChange={(e) => void toggleCheck(item.id, e.target.checked)} />
                    <span>{item.label}</span>
                  </label>
                ))}
              </div>
              <form className="trello-cl-add" onSubmit={addCheck}>
                <input id="trello-cl-input" value={checkText} onChange={(e) => setCheckText(e.target.value)} placeholder="Add checklist item…" />
                <button type="submit" className="trello-btn-sm">Add</button>
              </form>
            </div>
          </div>

          <aside className="trello-right">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 13.5, fontWeight: 800 }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><MessageSquare size={15} /> Comments & Activity</span>
              <small className="muted">{feed.length}</small>
            </div>
            <form className="trello-cmt-box" onSubmit={postComment}>
              <textarea
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                placeholder="Write a comment…"
              />
              <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 6 }}>
                <button type="submit" className="trello-btn-sm" disabled={!comment.trim()}>
                  <Send size={12} /> Save
                </button>
              </div>
            </form>
            <div className="trello-feed">
              {feed.length ? (
                feed.map((f) => (
                  <div key={f.id} className={`trello-ev ${f.isComment ? 'is-comment' : ''}`}>
                    <div>
                      <b>{f.title}</b>
                      <div>{f.text}</div>
                      <small>{when(f.at)}</small>
                    </div>
                  </div>
                ))
              ) : (
                <small className="muted">No comments or activity yet.</small>
              )}
            </div>
          </aside>
        </div>
      </div>
    </div>
  )
}
