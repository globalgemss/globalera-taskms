import { useEffect, useMemo, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  CheckSquare,
  Edit3,
  FileText,
  Lock,
  MessageSquare,
  Mic,
  Pin,
  Plus,
  RotateCcw,
  Share2,
  Square,
  StickyNote,
  Trash2,
} from 'lucide-react'
import { toast } from 'sonner'
import { api, uploadEvidenceFile } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { useUnit } from '../lib/units'
import { useProfiles, useProjects, keys } from '../lib/data'
import { useI18n } from '../lib/i18n'
import { Badge, Btn, Card, Empty, Field, Loader, PageTitle, SearchInput, Select, Surface, TextArea, TextInput } from '../components/UI'
import { dateLabel } from '../lib/utils'

type NoteKind = 'note' | 'sticky' | 'voice'
type PersonalNote = {
  id: string
  kind: NoteKind
  title: string
  body: string | null
  tag: string | null
  color: string | null
  audio_url: string | null
  audio_seconds: number
  transcript: string | null
  is_pinned: number
  archived_at: string | null
  created_at: string
  updated_at: string
}

const STICKY_COLORS = ['#fef9c3', '#dcfce7', '#e0f2fe', '#ffe4e6', '#f3e8ff']

function fmtDur(s: number) {
  const v = Math.max(0, Math.round(s))
  return `${Math.floor(v / 60)}:${String(v % 60).padStart(2, '0')}`
}

export default function Notes() {
  const { profile } = useAuth()
  const { lang } = useI18n()
  const { unitId, units } = useUnit()
  const { data: users = [] } = useProfiles()
  const { data: projects = [] } = useProjects()
  const qc = useQueryClient()

  const [tab, setTab] = useState<NoteKind>('note')
  const [q, setQ] = useState('')
  const [showTrash, setShowTrash] = useState(false)
  const [busy, setBusy] = useState(false)

  // Note Create/Edit modal
  const [noteModal, setNoteModal] = useState(false)
  const [noteForm, setNoteForm] = useState({ id: '', title: '', body: '', tag: 'Personal' })

  // Share to Chat modal
  const [shareNote, setShareNote] = useState<PersonalNote | null>(null)
  const [shareUnit, setShareUnit] = useState('')
  const [shareTarget, setShareTarget] = useState('channel') // 'channel' | 'proj:<id>' | 'dm:<id>'

  // Voice Recorder
  const [recording, setRecording] = useState(false)
  const [recSecs, setRecSecs] = useState(0)
  const [uploadingVoice, setUploadingVoice] = useState(false)
  const mediaRecRef = useRef<MediaRecorder | null>(null)
  const chunksRef = useRef<BlobPart[]>([])
  const timerRef = useRef<number | null>(null)
  const recSecsRef = useRef(0)

  useEffect(() => () => {
    if (timerRef.current) window.clearInterval(timerRef.current)
    if (mediaRecRef.current && mediaRecRef.current.state !== 'inactive') {
      mediaRecRef.current.stop()
    }
  }, [])

  const { data, isLoading, error } = useQuery({
    queryKey: ['personal_notes'],
    queryFn: () => api<{ notes: PersonalNote[] }>('notes_list'),
  })

  const refresh = () => qc.invalidateQueries({ queryKey: ['personal_notes'] })
  const allNotes = data?.notes || []
  const trashCount = allNotes.filter((n) => Boolean(n.archived_at)).length

  const list = useMemo(() => {
    return allNotes.filter((n) => {
      if (!showTrash && n.archived_at) return false
      if (showTrash && !n.archived_at) return false
      if (!showTrash && n.kind !== tab) return false
      if (q.trim()) {
        const hay = `${n.title} ${n.body || ''} ${n.tag || ''} ${n.transcript || ''}`.toLowerCase()
        if (!hay.includes(q.toLowerCase())) return false
      }
      return true
    })
  }, [allNotes, showTrash, tab, q])

  async function saveNoteModal(e: React.FormEvent) {
    e.preventDefault()
    if (!noteForm.title.trim()) return
    setBusy(true)
    try {
      if (noteForm.id) {
        await api('notes_update', noteForm)
        toast.success('Note updated')
      } else {
        await api('notes_create', { kind: 'note', ...noteForm })
        toast.success('Note saved (Private)')
      }
      setNoteModal(false)
      await refresh()
    } catch (err) { toast.error((err as Error).message) } finally { setBusy(false) }
  }

  async function addSticky() {
    setBusy(true)
    try {
      await api('notes_create', { kind: 'sticky', title: 'Sticky Note', body: '', color: STICKY_COLORS[allNotes.length % STICKY_COLORS.length], tag: 'Sticky' })
      await refresh()
    } catch (err) { toast.error((err as Error).message) } finally { setBusy(false) }
  }

  async function updateField(id: string, patch: Record<string, unknown>) {
    try { await api('notes_update', { id, ...patch }); await refresh() } catch (err) { toast.error((err as Error).message) }
  }

  async function deleteForever(n: PersonalNote) {
    if (!window.confirm(`Permanently delete "${n.title}"?`)) return
    try { await api('notes_delete', { id: n.id }); toast.success('Deleted permanently'); await refresh() } catch (err) { toast.error((err as Error).message) }
  }

  async function convertToTask(n: PersonalNote) {
    const uId = unitId || units[0]?.id || ''
    if (!uId) { toast.error('Select a workspace first'); return }
    try {
      const r = await api<{ task: { task_no: string } }>('notes_convert_to_task', { id: n.id, unit_id: uId })
      toast.success(`Converted to Self Task: ${r.task.task_no}`)
      await qc.invalidateQueries({ queryKey: keys.tasks })
    } catch (err) { toast.error((err as Error).message) }
  }

  async function submitShare(e: React.FormEvent) {
    e.preventDefault()
    if (!shareNote) return
    const uId = shareUnit || unitId || units[0]?.id || ''
    if (!uId) { toast.error('Select a workspace'); return }
    setBusy(true)
    try {
      const payload: Record<string, unknown> = { id: shareNote.id, unit_id: uId }
      if (shareTarget.startsWith('proj:')) payload.project_id = shareTarget.slice(5)
      else if (shareTarget.startsWith('dm:')) payload.recipient_id = shareTarget.slice(3)
      await api('notes_share_to_chat', payload)
      toast.success('Shared to Chat!')
      setShareNote(null)
    } catch (err) { toast.error((err as Error).message) } finally { setBusy(false) }
  }

  async function toggleRecord() {
    if (recording && mediaRecRef.current) {
      mediaRecRef.current.stop()
      return
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      const mime = MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm' : 'audio/mp4'
      const rec = new MediaRecorder(stream, { mimeType: mime })
      chunksRef.current = []
      recSecsRef.current = 0
      setRecSecs(0)
      rec.ondataavailable = (ev) => { if (ev.data.size > 0) chunksRef.current.push(ev.data) }
      rec.onstop = async () => {
        if (timerRef.current) window.clearInterval(timerRef.current)
        stream.getTracks().forEach((t) => t.stop())
        setRecording(false)
        const secs = recSecsRef.current
        const blob = new Blob(chunksRef.current, { type: mime })
        if (blob.size < 100) return
        setUploadingVoice(true)
        try {
          const ext = mime.includes('mp4') ? 'm4a' : 'webm'
          const file = new File([blob], `voice-note-${Date.now()}.${ext}`, { type: mime })
          const up = await uploadEvidenceFile(file)
          await api('notes_create', {
            kind: 'voice',
            title: `Voice Note (${new Date().toLocaleTimeString('en-NP', { hour: '2-digit', minute: '2-digit' })})`,
            audio_url: up.url,
            audio_seconds: secs,
            tag: 'Voice',
          })
          toast.success(`Voice note saved (${fmtDur(secs)})`)
          await refresh()
        } catch (err) { toast.error((err as Error).message) } finally { setUploadingVoice(false) }
      }
      mediaRecRef.current = rec
      rec.start()
      setRecording(true)
      timerRef.current = window.setInterval(() => {
        recSecsRef.current += 1
        setRecSecs(recSecsRef.current)
      }, 1000)
    } catch {
      toast.error('Microphone permission denied or unavailable')
    }
  }

  return (
    <div className="fade-in">
      <PageTitle
        title={lang === 'ne' ? 'नोट्स, स्टिकी र भ्वाइस नोट्स' : 'Notes, Sticky & Voice Notes'}
        description={lang === 'ne' ? 'निजी Notes, रंगीन Sticky Notes, R2 Voice Notes — Chat मा १ क्लिक Share र Task मा बदल्नुहोस्' : 'Private notes, sticky wall, R2 voice memos — share to chat or convert to task'}
        action={
          tab === 'sticky' ? (
            <Btn disabled={busy} onClick={() => void addSticky()}><Plus size={16} /> New Sticky</Btn>
          ) : tab === 'note' ? (
            <Btn onClick={() => { setNoteForm({ id: '', title: '', body: '', tag: 'Personal' }); setNoteModal(true) }}><Plus size={16} /> New Note</Btn>
          ) : undefined
        }
      />

      <div className="tabs" role="tablist" style={{ marginBottom: 14 }}>
        <button role="tab" aria-selected={tab === 'note' && !showTrash} className={tab === 'note' && !showTrash ? 'active' : ''} onClick={() => { setShowTrash(false); setTab('note') }}><FileText size={14} style={{ marginRight: 5 }} /> Notes</button>
        <button role="tab" aria-selected={tab === 'sticky' && !showTrash} className={tab === 'sticky' && !showTrash ? 'active' : ''} onClick={() => { setShowTrash(false); setTab('sticky') }}><StickyNote size={14} style={{ marginRight: 5 }} /> Sticky Notes</button>
        <button role="tab" aria-selected={tab === 'voice' && !showTrash} className={tab === 'voice' && !showTrash ? 'active' : ''} onClick={() => { setShowTrash(false); setTab('voice') }}><Mic size={14} style={{ marginRight: 5 }} /> Voice Notes</button>
        <button role="tab" aria-selected={showTrash} className={showTrash ? 'active' : ''} onClick={() => setShowTrash(true)}><Trash2 size={14} style={{ marginRight: 5 }} /> Trash{trashCount ? ` (${trashCount})` : ''}</button>
      </div>

      {!showTrash && tab === 'voice' && (
        <div className="voice-hero">
          <div>
            <small style={{ opacity: 0.8, fontWeight: 700, letterSpacing: '.04em' }}>PRIVATE R2 VOICE RECORDER</small>
            <div style={{ fontSize: 18, fontWeight: 800, marginTop: 2 }}>
              {uploadingVoice ? 'Saving voice note to R2…' : recording ? 'Recording live audio…' : 'Tap Record to capture a voice memo'}
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
            <div className={`wave-bars ${recording ? 'live' : ''}`}><i /><i /><i /><i /><i /></div>
            <span style={{ fontVariantNumeric: 'tabular-nums', fontWeight: 700 }}>{fmtDur(recSecs)}</span>
            <button type="button" className={`voice-rec-btn ${recording ? 'is-rec' : ''}`} disabled={uploadingVoice} onClick={() => void toggleRecord()}>
              {recording ? <><Square size={14} fill="currentColor" /> Stop & Save</> : <><Mic size={15} /> Record</>}
            </button>
          </div>
        </div>
      )}

      <Card className="list-panel">
        <div className="list-toolbar">
          <SearchInput value={q} onChange={setQ} placeholder="Search notes, sticky text or tags…" />
          <Badge value="Completed"><Lock size={11} style={{ marginRight: 4 }} /> Private (Only Me)</Badge>
        </div>

        {isLoading ? (
          <Loader />
        ) : error ? (
          <div className="error-box">{(error as Error).message}</div>
        ) : !list.length ? (
          <Empty title={showTrash ? 'Trash is empty' : `No ${tab === 'sticky' ? 'sticky notes' : tab === 'voice' ? 'voice notes' : 'notes'} yet`} description={showTrash ? 'Deleted notes stay safe here.' : 'Create your first private note above.'} />
        ) : (
          <div className="notes-grid">
            {list.map((n) => (
              n.kind === 'sticky' && !showTrash ? (
                <div key={n.id} className="sticky-card" style={{ background: n.color || '#fef9c3' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div style={{ display: 'flex', gap: 5 }}>
                      {STICKY_COLORS.map((c) => (
                        <button key={c} type="button" aria-label="Change sticky color" style={{ width: 16, height: 16, borderRadius: '50%', background: c, border: n.color === c ? '2px solid #0f172a' : '1px solid rgba(15,23,42,.2)', cursor: 'pointer', padding: 0 }} onClick={() => void updateField(n.id, { color: c })} />
                      ))}
                    </div>
                    <button type="button" className="tbl-icon-btn" title="Pin" onClick={() => void updateField(n.id, { is_pinned: !n.is_pinned })}>
                      <Pin size={14} style={{ color: n.is_pinned ? '#b45309' : undefined }} />
                    </button>
                  </div>
                  <textarea
                    defaultValue={n.body || ''}
                    placeholder="Type a quick sticky note…"
                    onBlur={(e) => { if (e.target.value !== (n.body || '')) void updateField(n.id, { body: e.target.value, title: e.target.value.slice(0, 60) || 'Sticky Note' }) }}
                  />
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderTop: '1px dashed rgba(15,23,42,.15)', paddingTop: 8 }}>
                    <div style={{ display: 'flex', gap: 2 }}>
                      <button type="button" className="tbl-icon-btn" title="Convert to Task" onClick={() => void convertToTask(n)}><CheckSquare size={14} /></button>
                      <button type="button" className="tbl-icon-btn" title="Move to Trash" onClick={() => void updateField(n.id, { archived: true })}><Trash2 size={14} /></button>
                    </div>
                    <button type="button" className="trello-qpill" style={{ height: 28, fontSize: 11.5, background: 'rgba(255,255,255,.75)' }} onClick={() => { setShareNote(n); setShareUnit(unitId || units[0]?.id || ''); setShareTarget('channel') }}>
                      <Share2 size={12} /> Share
                    </button>
                  </div>
                </div>
              ) : (
                <div key={n.id} className="task-card-pro tcard-ultra" style={{ ['--card-accent' as string]: n.kind === 'voice' ? '#e11d48' : '#2563eb' }}>
                  <div className="task-card-pro-head">
                    <Badge value={n.kind === 'voice' ? 'Urgent' : 'In Progress'}>{n.tag || n.kind}</Badge>
                    <div style={{ display: 'flex', gap: 2 }}>
                      {!showTrash && (
                        <button type="button" className="tbl-icon-btn" title="Pin" onClick={() => void updateField(n.id, { is_pinned: !n.is_pinned })}>
                          <Pin size={14} style={{ color: n.is_pinned ? '#d97706' : undefined }} />
                        </button>
                      )}
                      {!showTrash && n.kind === 'note' && (
                        <button type="button" className="tbl-icon-btn" title="Edit" onClick={() => { setNoteForm({ id: n.id, title: n.title, body: n.body || '', tag: n.tag || 'Personal' }); setNoteModal(true) }}><Edit3 size={14} /></button>
                      )}
                    </div>
                  </div>
                  <strong style={{ fontSize: 15 }}>{n.title}</strong>
                  {n.kind === 'voice' && n.audio_url && (
                    <audio controls src={n.audio_url} style={{ width: '100%', height: 36 }} preload="none" />
                  )}
                  {n.body && <p style={{ margin: 0, fontSize: 13, lineHeight: 1.5, color: 'var(--ds-text-secondary)', whiteSpace: 'pre-line' }}>{n.body}</p>}
                  <div className="task-card-pro-foot">
                    <small className="muted">{n.kind === 'voice' ? fmtDur(n.audio_seconds) : dateLabel(n.updated_at)}</small>
                    <div className="tbl-actions">
                      {showTrash ? (
                        <>
                          <button type="button" className="tbl-icon-btn" title="Restore" onClick={() => void updateField(n.id, { archived: false })}><RotateCcw size={14} /></button>
                          <button type="button" className="tbl-icon-btn" style={{ color: 'var(--ds-danger-fg)' }} title="Delete Forever" onClick={() => void deleteForever(n)}><Trash2 size={14} /></button>
                        </>
                      ) : (
                        <>
                          <button type="button" className="tbl-icon-btn" title="Convert to Task" onClick={() => void convertToTask(n)}><CheckSquare size={14} /></button>
                          <button type="button" className="tbl-icon-btn" title="Share to Chat" onClick={() => { setShareNote(n); setShareUnit(unitId || units[0]?.id || ''); setShareTarget('channel') }}><MessageSquare size={14} /></button>
                          <button type="button" className="tbl-icon-btn" title="Move to Trash" onClick={() => void updateField(n.id, { archived: true })}><Trash2 size={14} /></button>
                        </>
                      )}
                    </div>
                  </div>
                </div>
              )
            ))}
          </div>
        )}
      </Card>

      {/* Create / Edit Note */}
      <Surface open={noteModal} onOpenChange={setNoteModal} title={noteForm.id ? 'Edit Note' : 'New Personal Note'} footer={<><Btn variant="secondary" onClick={() => setNoteModal(false)}>Cancel</Btn><Btn form="pn-form" type="submit" loading={busy}>Save Note</Btn></>}>
        <form id="pn-form" className="form-stack" onSubmit={saveNoteModal}>
          <Field label="Title *"><TextInput required value={noteForm.title} onChange={(e) => setNoteForm({ ...noteForm, title: e.target.value })} placeholder="e.g. Tomorrow batch checklist" /></Field>
          <Field label="Tag"><TextInput value={noteForm.tag} onChange={(e) => setNoteForm({ ...noteForm, tag: e.target.value })} placeholder="Personal / Caregiver / CTEVT" /></Field>
          <Field label="Content"><TextArea rows={6} value={noteForm.body} onChange={(e) => setNoteForm({ ...noteForm, body: e.target.value })} placeholder="Write your note here…" /></Field>
        </form>
      </Surface>

      {/* Share to Chat */}
      <Surface open={Boolean(shareNote)} onOpenChange={(v) => !v && setShareNote(null)} size="compact" title="Share to Chat" description={shareNote ? `"${shareNote.title}"` : undefined} footer={<><Btn variant="secondary" onClick={() => setShareNote(null)}>Cancel</Btn><Btn form="sh-form" type="submit" loading={busy}><Share2 size={14} /> Send to Chat</Btn></>}>
        <form id="sh-form" className="form-stack" onSubmit={submitShare}>
          <Field label="Workspace">
            <Select value={shareUnit} onChange={(e) => setShareUnit(e.target.value)}>
              {units.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
            </Select>
          </Field>
          <Field label="Send To">
            <Select value={shareTarget} onChange={(e) => setShareTarget(e.target.value)}>
              <option value="channel"># Workspace General Chat</option>
              {projects.filter((p) => !shareUnit || p.unit_id === shareUnit).map((p) => (
                <option key={p.id} value={`proj:${p.id}`}># Project: {p.name}</option>
              ))}
              {users.filter((u) => u.id !== profile?.id && u.status === 'Active').map((u) => (
                <option key={u.id} value={`dm:${u.id}`}>DM: {u.full_name}</option>
              ))}
            </Select>
          </Field>
        </form>
      </Surface>
    </div>
  )
}
