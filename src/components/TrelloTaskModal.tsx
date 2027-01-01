import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Archive,
  ArchiveRestore,
  ArrowRight,
  BookmarkPlus,
  CalendarClock,
  Check,
  Copy,
  ExternalLink,
  Eye,
  FileUp,
  ListChecks,
  MessageSquare,
  MoreHorizontal,
  Palette,
  Pause,
  Play,
  Plus,
  Send,
  X,
} from 'lucide-react'
import { toast } from 'sonner'
import { api, supabase, uploadEvidenceFile } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { useUnit } from '../lib/units'
import { keys } from '../lib/data'
import { duration, liveSeconds, timerKeys, type TaskTimer } from '../lib/timers'
import type { Task, TaskLabel, TaskNote, Timeline } from '../lib/types'
import { dateLabel, isOverdue, when } from '../lib/utils'

const COVER_PRESETS = [
  'linear-gradient(135deg,#2563eb,#06b6d4)',
  'linear-gradient(135deg,#059669,#34d399)',
  'linear-gradient(135deg,#7c3aed,#ec4899)',
  'linear-gradient(135deg,#d97706,#f59e0b)',
  'linear-gradient(135deg,#e11d48,#fb7185)',
  'linear-gradient(135deg,#142b4c,#3b82f6)',
]

const LABEL_COLORS = ['#059669', '#2563eb', '#7c3aed', '#db2777', '#d97706', '#e11d48', '#475569']

function isSelfTaskFor(t: Task, userId?: string) {
  return Boolean(
    userId &&
      t.created_by === userId &&
      t.task_assignees?.length === 1 &&
      t.task_assignees[0].user_id === userId,
  )
}

export function parseTaskLabels(raw?: string | null): TaskLabel[] {
  if (!raw) return []
  try {
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

export function TrelloTaskModal({
  task,
  timers,
  now,
  orgLabels,
  isWatching,
  onClose,
  onToggleTimer,
}: {
  task: Task | null
  timers: TaskTimer[]
  now: number
  orgLabels: TaskLabel[]
  isWatching: boolean
  onClose: () => void
  onToggleTimer: (e: React.MouseEvent, t: Task) => void
}) {
  const nav = useNavigate()
  const qc = useQueryClient()
  const { profile } = useAuth()
  const { unitId } = useUnit()
  const [menuOpen, setMenuOpen] = useState(false)
  const [coverOpen, setCoverOpen] = useState(false)
  const [labelOpen, setLabelOpen] = useState(false)
  const [newLblName, setNewLblName] = useState('')
  const [newLblColor, setNewLblColor] = useState(LABEL_COLORS[0])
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
    setCoverOpen(false)
    setLabelOpen(false)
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
  const canEditMeta = canManage || isSelf
  const done = task.status === 'Completed'
  const overdue = isOverdue(task)
  const archived = Boolean(task.archived_at)
  const taskLabels = parseTaskLabels(task.labels_json)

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
      qc.invalidateQueries({ queryKey: ['trello_meta'] }),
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

  async function toggleWatch() {
    if (!task) return
    try {
      const r = await api<{ watching: boolean }>('toggle_task_watch', { task_id: task.id })
      toast.success(r.watching ? 'Watching this task for comments' : 'Stopped watching')
      await refresh()
    } catch (e) { toast.error((e as Error).message) }
  }

  async function setCover(cover_value: string) {
    if (!task || !canEditMeta) return
    try {
      await api('update_task_meta', { task_id: task.id, cover_value })
      setCoverOpen(false)
      toast.success(cover_value ? 'Cover updated' : 'Cover removed')
      await refresh()
    } catch (e) { toast.error((e as Error).message) }
  }

  async function toggleLabel(lbl: TaskLabel) {
    if (!task || !canEditMeta) return
    const exists = taskLabels.some((l) => l.name === lbl.name)
    const next = exists ? taskLabels.filter((l) => l.name !== lbl.name) : [...taskLabels, lbl]
    try {
      await api('update_task_meta', { task_id: task.id, labels_json: JSON.stringify(next) })
      await refresh()
    } catch (e) { toast.error((e as Error).message) }
  }

  async function createCustomLabel(e: React.FormEvent) {
    e.preventDefault()
    if (!newLblName.trim()) return
    try {
      const r = await api<{ id: string; name: string; color: string }>('save_task_label', { name: newLblName.trim(), color: newLblColor })
      setNewLblName('')
      await toggleLabel({ id: r.id, name: r.name, color: r.color })
      toast.success(`Label "${r.name}" created`)
    } catch (err) { toast.error((err as Error).message) }
  }

  async function saveTemplate() {
    if (!task) return
    setMenuOpen(false)
    try {
      const r = await api<{ name: string }>('save_task_template', { task_id: task.id, name: task.title })
      toast.success(`Saved as template: ${r.name}`)
      await refresh()
    } catch (e) { toast.error((e as Error).message) }
  }

  async function toggleArchive() {
    if (!task) return
    setMenuOpen(false)
    try {
      await api('update_task_meta', { task_id: task.id, archived: !archived })
      toast.success(archived ? 'Task restored from archive' : 'Task archived safely')
      await refresh()
      if (!archived) onClose()
    } catch (e) { toast.error((e as Error).message) }
  }

  async function saveDesc() {
    if (!canManage || !descDirty || !task) return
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
    ...notes.map((n) => ({ id: `n-${n.id}`, at: n.created_at, isComment: true, title: 'Team Comment', text: n.body })),
    ...timeline.map((ev) => ({ id: `t-${ev.id}`, at: ev.created_at, isComment: false, title: ev.entry_type, text: ev.description })),
  ]
    .sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime())
    .slice(0, 30)

  const coverIsImg = Boolean(task.cover_value && /^https?:|^\/api\//.test(task.cover_value))

  return (
    <div className="trello-backdrop" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="trello-sheet" role="dialog" aria-modal="true" aria-label={task.title}>
        {task.cover_value && (
          coverIsImg
            ? <img src={task.cover_value} alt="cover" loading="lazy" decoding="async" style={{ width: '100%', height: 110, objectFit: 'cover', display: 'block' }} />
            : <div style={{ width: '100%', height: 14, background: task.cover_value }} />
        )}
        <div className="trello-head">
          <div className="trello-head-left">
            <span className="trello-inbox-pill">{isSelf ? 'Self Task' : 'Assigned'} · {task.task_no}</span>
            {archived && <span className="trello-lbl" style={{ background: '#475569' }}>Archived</span>}
            <span className="muted" style={{ fontSize: 12 }}>{task.projects?.name || 'General'}</span>
          </div>
          <div className="trello-head-actions">
            <button type="button" className={`trello-icon-btn ${isWatching ? 'is-watching' : ''}`} title={isWatching ? 'Watching' : 'Watch notifications'} onClick={() => void toggleWatch()}>
              <Eye size={16} />
            </button>
            {canEditMeta && (
              <button type="button" className="trello-icon-btn" title="Card Cover" onClick={() => setCoverOpen((v) => !v)}>
                <Palette size={16} />
              </button>
            )}
            <button type="button" className="trello-icon-btn" title="Open Full Page" onClick={() => { const tid = task.id; onClose(); nav(`/tasks/${tid}`) }}>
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
                <button type="button" onClick={() => void saveTemplate()}><BookmarkPlus size={14} /> Save as Template</button>
                {canEditMeta && (
                  <button type="button" onClick={() => void toggleArchive()}>
                    {archived ? <ArchiveRestore size={14} /> : <Archive size={14} />}
                    {archived ? 'Restore Task' : 'Archive Task'}
                  </button>
                )}
              </div>
            )}
          </div>
        </div>

        {coverOpen && canEditMeta && (
          <div style={{ padding: '10px 18px', borderBottom: '1px solid var(--ds-border)' }}>
            <div className="trello-swatch-row">
              <small className="muted" style={{ fontWeight: 700, marginRight: 4 }}>Cover:</small>
              {COVER_PRESETS.map((c) => (
                <button key={c} type="button" className={`trello-swatch ${task.cover_value === c ? 'active' : ''}`} style={{ background: c }} onClick={() => void setCover(c)} />
              ))}
              {task.cover_value && (
                <button type="button" className="trello-save-inline" style={{ background: '#64748b' }} onClick={() => void setCover('')}>Remove</button>
              )}
              <label className="trello-save-inline" style={{ cursor: 'pointer', background: '#0f172a' }}>
                Upload Photo
                <input type="file" hidden accept="image/png,image/jpeg,image/webp" onChange={async (e) => {
                  const f = e.target.files?.[0]; e.target.value = ''
                  if (!f) return
                  try { const up = await uploadEvidenceFile(f); await setCover(up.url) } catch (err) { toast.error((err as Error).message) }
                }} />
              </label>
            </div>
          </div>
        )}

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
                <button type="button" className={`trello-qpill ${running ? 'is-running' : paused ? 'is-paused' : ''}`} onClick={(e) => onToggleTimer(e, task)}>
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
              <div className="trello-labels" style={{ alignItems: 'center' }}>
                <span className={`trello-lbl prio-${task.priority.toLowerCase()}`}>{task.priority}</span>
                {isSelf && <span className="trello-lbl lbl-green">Self Task</span>}
                {overdue && <span className="trello-lbl lbl-rose">Overdue</span>}
                {taskLabels.map((l) => (
                  <span key={l.name} className="trello-lbl" style={{ background: l.color, cursor: canEditMeta ? 'pointer' : 'default' }} title={canEditMeta ? 'Click to remove' : undefined} onClick={() => canEditMeta && void toggleLabel(l)}>
                    {l.name}
                  </span>
                ))}
                {canEditMeta && (
                  <button type="button" className="trello-qpill" style={{ height: 24, padding: '0 8px', fontSize: 11 }} onClick={() => setLabelOpen((v) => !v)}>
                    <Plus size={12} /> Label
                  </button>
                )}
              </div>
              {labelOpen && canEditMeta && (
                <div className="trello-swatch-row" style={{ marginTop: 8, flexDirection: 'column', alignItems: 'stretch', gap: 8 }}>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                    {orgLabels.map((l) => {
                      const active = taskLabels.some((x) => x.name === l.name)
                      return (
                        <button key={l.id} type="button" className="trello-lbl" style={{ background: l.color, border: active ? '2px solid #0f172a' : '0', cursor: 'pointer' }} onClick={() => void toggleLabel(l)}>
                          {active ? '✓ ' : ''}{l.name}
                        </button>
                      )
                    })}
                  </div>
                  {canManage && (
                    <form style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }} onSubmit={createCustomLabel}>
                      <input value={newLblName} onChange={(e) => setNewLblName(e.target.value)} placeholder="New label name…" style={{ height: 28, padding: '0 8px', borderRadius: 6, border: '1px solid var(--ds-border)', fontSize: 12 }} />
                      {LABEL_COLORS.map((c) => (
                        <button key={c} type="button" className={`trello-swatch ${newLblColor === c ? 'active' : ''}`} style={{ background: c, width: 20, height: 20 }} onClick={() => setNewLblColor(c)} />
                      ))}
                      <button type="submit" className="trello-save-inline">Add</button>
                    </form>
                  )}
                </div>
              )}
            </div>

            <div>
              <div className="trello-sec-label" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span>Description</span>
                {canManage && descDirty && (
                  <button type="button" className="trello-save-inline" onClick={() => void saveDesc()}>Save</button>
                )}
              </div>
              <textarea
                className="trello-desc-box"
                readOnly={!canManage}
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
              <textarea value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Write a comment…" />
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
