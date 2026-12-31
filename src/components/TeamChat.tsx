import { useEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { ListPlus, Paperclip, Pin, PinOff, Reply, Send, Sparkles, X } from 'lucide-react'
import { toast } from 'sonner'
import { api, supabase, uploadEvidenceFile } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { useProfiles } from '../lib/data'
import { initials, when } from '../lib/utils'
import { Btn, Empty, TextInput } from './UI'

type ChatMsg = {
  id: string
  unit_id: string
  project_id: string | null
  sender_id: string
  recipient_id?: string | null
  body: string
  attachment_url: string | null
  attachment_name: string | null
  reply_to_id: string | null
  is_pinned: boolean
  created_at: string
  profiles?: { full_name: string; user_code: string; role: string } | null
}

export function TeamChat({
  unitId,
  projectId = null,
  recipientId = null,
  title,
  subtitle,
}: {
  unitId: string
  projectId?: string | null
  recipientId?: string | null
  title: string
  subtitle?: string
}) {
  const { profile } = useAuth()
  const qc = useQueryClient()
  const nav = useNavigate()
  const endRef = useRef<HTMLDivElement | null>(null)
  const canManage = profile?.role === 'admin' || profile?.role === 'manager'

  const [text, setText] = useState('')
  const [replyTo, setReplyTo] = useState<ChatMsg | null>(null)
  const [attachment, setAttachment] = useState<{ url: string; name: string } | null>(null)
  const [uploading, setUploading] = useState(false)
  const [sending, setSending] = useState(false)
  const [aiBusy, setAiBusy] = useState(false)
  const [summary, setSummary] = useState('')
  const { data: allProfiles = [] } = useProfiles()
  const unitMembers = allProfiles.filter((u) => u.status === 'Active' && u.unit_memberships?.some((m) => m.unit_id === unitId && m.status === 'Active'))
  const mentionMatch = text.match(/@([A-Za-z0-9_.-]*)$/)
  const mentionSuggestions = mentionMatch
    ? unitMembers.filter((m) => m.id !== profile?.id && m.full_name.toLowerCase().includes(mentionMatch[1].toLowerCase())).slice(0, 5)
    : []

  const qKey = ['chat_messages', unitId, projectId || 'workspace', recipientId || 'room']
  const { data: messages = [], isLoading } = useQuery({
    queryKey: qKey,
    enabled: Boolean(unitId),
    refetchInterval: 15_000,
    queryFn: async () => {
      if (recipientId) {
        const { data, error } = await supabase
          .from('chat_messages')
          .select('*,profiles(full_name,user_code,role)')
          .order('created_at', { ascending: true })
          .limit(200)
        if (error) throw error
        const me = profile?.id
        return ((data || []) as ChatMsg[]).filter(
          (m) =>
            m.recipient_id &&
            ((m.sender_id === me && m.recipient_id === recipientId) ||
              (m.sender_id === recipientId && m.recipient_id === me)),
        )
      }
      let q = supabase
        .from('chat_messages')
        .select('*,profiles(full_name,user_code,role)')
        .eq('unit_id', unitId)
        .order('created_at', { ascending: true })
        .limit(150)
      if (projectId) q = q.eq('project_id', projectId)
      else q = q.is('project_id', null)
      const { data, error } = await q
      if (error) throw error
      return ((data || []) as ChatMsg[]).filter((m) => !m.recipient_id)
    },
  })

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
    if (messages.length && unitId) {
      try {
        const key = 'taskms_chat_seen_v1'
        const map = JSON.parse(localStorage.getItem(key) || '{}') as Record<string, string>
        map[recipientId ? `dm:${recipientId}` : `${unitId}:${projectId || 'ws'}`] = messages[messages.length - 1].created_at
        map['__global__'] = new Date().toISOString()
        localStorage.setItem(key, JSON.stringify(map))
      } catch { /* ignore */ }
    }
  }, [messages.length, unitId, projectId, recipientId])

  const pinned = messages.filter((m) => m.is_pinned)

  async function send(e: React.FormEvent) {
    e.preventDefault()
    if ((!text.trim() && !attachment) || sending) return
    setSending(true)
    try {
      await api('send_message', {
        unit_id: unitId,
        project_id: recipientId ? null : projectId,
        recipient_id: recipientId || null,
        body: text.trim(),
        attachment_url: attachment?.url || null,
        attachment_name: attachment?.name || null,
        reply_to_id: replyTo?.id || null,
      })
      setText('')
      setAttachment(null)
      setReplyTo(null)
      await qc.invalidateQueries({ queryKey: qKey })
    } catch (ex) {
      toast.error((ex as Error).message)
    } finally {
      setSending(false)
    }
  }

  async function handleFile(file: File | undefined) {
    if (!file) return
    setUploading(true)
    try {
      const up = await uploadEvidenceFile(file)
      setAttachment({ url: up.url, name: up.name })
      toast.success(`Attached: ${up.name}`)
    } catch (ex) {
      toast.error((ex as Error).message)
    } finally {
      setUploading(false)
    }
  }

  async function togglePin(m: ChatMsg) {
    try {
      await api('pin_message', { message_id: m.id, is_pinned: !m.is_pinned })
      await qc.invalidateQueries({ queryKey: qKey })
    } catch (ex) {
      toast.error((ex as Error).message)
    }
  }

  async function summarize() {
    if (aiBusy) return
    setAiBusy(true)
    try {
      const res = await api<{ summary: string }>('ai_summarize_chat', {
        unit_id: unitId,
        project_id: projectId,
        language: 'ne',
      })
      setSummary(res.summary)
    } catch (ex) {
      toast.error((ex as Error).message)
    } finally {
      setAiBusy(false)
    }
  }

  return (
    <div className="chat-shell">
      <div className="chat-head">
        <div>
          <h3>{title}</h3>
          {subtitle && <p>{subtitle}</p>}
        </div>
        <Btn variant="secondary" loading={aiBusy} onClick={() => void summarize()} disabled={!messages.length}>
          <Sparkles size={15} /> AI Summarize
        </Btn>
      </div>

      {summary && (
        <div className="chat-summary">
          <div>
            <strong><Sparkles size={14} /> Gemini AI Discussion Summary</strong>
            <button type="button" className="icon-button" style={{ width: 28, height: 28 }} onClick={() => setSummary('')} aria-label="Dismiss summary">
              <X size={14} />
            </button>
          </div>
          <p>{summary}</p>
        </div>
      )}

      {pinned.length > 0 && (
        <div className="chat-pinned">
          <Pin size={13} />
          <span><strong>Pinned:</strong> {pinned[pinned.length - 1].body}</span>
        </div>
      )}

      <div className="chat-stream">
        {isLoading ? (
          <p className="soft-empty">Loading messages…</p>
        ) : !messages.length ? (
          <Empty title="No messages yet" description="Start the conversation! Use @name to notify a team member." />
        ) : (
          messages.map((m) => {
            const mine = m.sender_id === profile?.id
            const parent = m.reply_to_id ? messages.find((x) => x.id === m.reply_to_id) : null
            return (
              <div key={m.id} className={`chat-row ${mine ? 'mine' : ''}`}>
                {!mine && <span className="chat-avatar">{initials(m.profiles?.full_name || 'U')}</span>}
                <div className={`chat-bubble ${m.is_pinned ? 'pinned' : ''}`}>
                  <div className="chat-meta">
                    <strong>{mine ? 'You' : (m.profiles?.full_name || 'Member')}</strong>
                    <small>{when(m.created_at)}</small>
                  </div>
                  {parent && (
                    <div className="chat-reply-quote">
                      <Reply size={11} /> {parent.body.slice(0, 70)}
                    </div>
                  )}
                  <p className="chat-body">{m.body}</p>
                  {m.attachment_url && (
                    <a href={m.attachment_url} target="_blank" rel="noopener noreferrer" className="chat-attachment">
                      <Paperclip size={13} /> {m.attachment_name || 'Open attachment'}
                    </a>
                  )}
                  <div className="chat-actions">
                    <button type="button" onClick={() => setReplyTo(m)} title="Reply"><Reply size={12} /> Reply</button>
                    {canManage && (
                      <button type="button" onClick={() => void togglePin(m)} title={m.is_pinned ? 'Unpin' : 'Pin'}>
                        {m.is_pinned ? <><PinOff size={12} /> Unpin</> : <><Pin size={12} /> Pin</>}
                      </button>
                    )}
                    {canManage && (
                      <button
                        type="button"
                        onClick={() => {
                          const p = new URLSearchParams({ new: '1', title: m.body.slice(0, 90), desc: m.body, unit: unitId })
                          if (projectId) p.set('project', projectId)
                          nav(`/tasks?${p.toString()}`)
                        }}
                        title="Create Task from this message"
                      >
                        <ListPlus size={12} /> Task
                      </button>
                    )}
                  </div>
                </div>
              </div>
            )
          })
        )}
        <div ref={endRef} />
      </div>

      {(replyTo || attachment) && (
        <div className="chat-context">
          {replyTo && (
            <span><Reply size={12} /> Replying to: {replyTo.body.slice(0, 48)} <button type="button" onClick={() => setReplyTo(null)} aria-label="Cancel reply"><X size={12} /></button></span>
          )}
          {attachment && (
            <span><Paperclip size={12} /> {attachment.name} <button type="button" onClick={() => setAttachment(null)} aria-label="Remove file"><X size={12} /></button></span>
          )}
        </div>
      )}

      {mentionSuggestions.length > 0 && (
        <div className="mention-popup" role="listbox" aria-label="Mention suggestions">
          {mentionSuggestions.map((m) => (
            <button
              type="button"
              key={m.id}
              onClick={() => {
                const first = m.full_name.split(' ')[0]
                setText((prev) => prev.replace(/@([A-Za-z0-9_.-]*)$/, `@${first} `))
              }}
            >
              <strong>@{m.full_name.split(' ')[0]}</strong>
              <small>{m.full_name} · {m.role}</small>
            </button>
          ))}
        </div>
      )}

      <form className="chat-composer" onSubmit={send}>
        <label className="icon-button" title="Attach file (R2)" style={{ cursor: uploading ? 'wait' : 'pointer' }}>
          <Paperclip size={18} />
          <input
            type="file"
            hidden
            disabled={uploading}
            accept=".pdf,.png,.jpg,.jpeg,.webp,.doc,.docx,.xls,.xlsx,.txt,.csv"
            onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; void handleFile(f) }}
          />
        </label>
        <TextInput
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Message team… (use @name to mention)"
          aria-label="Message"
        />
        <Btn type="submit" loading={sending || uploading} disabled={!text.trim() && !attachment}>
          <Send size={15} /> Send
        </Btn>
      </form>
    </div>
  )
}
