import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import {
  FolderKanban,
  Hash,
  MessageSquare,
  Search,
  Users,
  ListTodo,
  Pin,
  Paperclip,
  Plus,
  PanelRight,
  ArrowLeft,
  ChevronRight,
  ExternalLink,
  Lock,
} from 'lucide-react'
import { useAuth } from '../lib/auth'
import { useUnit } from '../lib/units'
import { useI18n } from '../lib/i18n'
import { useProfiles, useProjects, useTasks } from '../lib/data'
import { supabase } from '../lib/supabase'
import { initials, isOverdue } from '../lib/utils'
import { Badge, Btn, Card, Empty, PageTitle } from '../components/UI'
import { TeamChat } from '../components/TeamChat'

type LeftFilter = 'all' | 'direct' | 'rooms'
type ContextTab = 'tasks' | 'members' | 'pinned' | 'files'

type ChatRow = {
  id: string
  unit_id: string
  project_id: string | null
  sender_id: string
  recipient_id?: string | null
  body: string
  is_pinned?: boolean
  attachment_url?: string | null
  attachment_name?: string | null
  created_at: string
}

export default function Messages() {
  const nav = useNavigate()
  const { profile } = useAuth()
  const { units, unitId } = useUnit()
  const { t: tr } = useI18n()
  const { data: projects = [] } = useProjects()
  const { data: tasks = [] } = useTasks()
  const { data: profiles = [] } = useProfiles()

  const [selectedUnit, setSelectedUnit] = useState('')
  const [selectedProject, setSelectedProject] = useState<string | null>(null)
  const [selectedRecipient, setSelectedRecipient] = useState<string | null>(null)
  const [channelQuery, setChannelQuery] = useState('')
  const [leftFilter, setLeftFilter] = useState<LeftFilter>('all')
  const [contextTab, setContextTab] = useState<ContextTab>('tasks')
  const [showContext, setShowContext] = useState(true)
  const [mobileChatOpen, setMobileChatOpen] = useState(false)

  const activeUnit = selectedUnit || unitId || units[0]?.id || ''
  const unitObj = units.find((u) => u.id === activeUnit)
  const unitProjects = useMemo(() => projects.filter((p) => p.unit_id === activeUnit), [projects, activeUnit])
  const projObj = !selectedRecipient && selectedProject ? unitProjects.find((p) => p.id === selectedProject) : null
  const dmUser = selectedRecipient ? profiles.find((p) => p.id === selectedRecipient) || null : null

  const { data: roomMsgs = [] } = useQuery({
    queryKey: ['messages_context', activeUnit, selectedProject, selectedRecipient],
    enabled: Boolean(activeUnit),
    refetchInterval: 20_000,
    queryFn: async () => {
      if (selectedRecipient) {
        const { data } = await supabase
          .from('chat_messages')
          .select('id,unit_id,project_id,sender_id,recipient_id,body,is_pinned,attachment_url,attachment_name,created_at')
          .order('created_at', { ascending: false })
          .limit(120)
        const me = profile?.id
        return ((data || []) as ChatRow[]).filter(
          (m) =>
            m.recipient_id &&
            ((m.sender_id === me && m.recipient_id === selectedRecipient) ||
              (m.sender_id === selectedRecipient && m.recipient_id === me)),
        )
      }
      let q = supabase
        .from('chat_messages')
        .select('id,unit_id,project_id,sender_id,recipient_id,body,is_pinned,attachment_url,attachment_name,created_at')
        .eq('unit_id', activeUnit)
        .order('created_at', { ascending: false })
        .limit(80)
      if (selectedProject) q = q.eq('project_id', selectedProject)
      else q = q.is('project_id', null)
      const { data } = await q
      return ((data || []) as ChatRow[]).filter((m) => !m.recipient_id)
    },
  })

  const contacts = useMemo(
    () =>
      profiles
        .filter((u) => u.status === 'Active' && u.id !== profile?.id)
        .filter((u) => u.full_name.toLowerCase().includes(channelQuery.toLowerCase())),
    [profiles, profile?.id, channelQuery],
  )
  const filteredUnits = useMemo(
    () => units.filter((u) => u.name.toLowerCase().includes(channelQuery.toLowerCase())),
    [units, channelQuery],
  )
  const filteredProjects = useMemo(
    () => projects.filter((p) => p.name.toLowerCase().includes(channelQuery.toLowerCase())),
    [projects, channelQuery],
  )

  const roomMembers = useMemo(
    () =>
      profiles.filter(
        (u) =>
          u.status === 'Active' &&
          (u.unit_memberships?.some((m) => m.unit_id === activeUnit && m.status === 'Active') || u.role === 'admin'),
      ),
    [profiles, activeUnit],
  )

  const contextTasks = useMemo(() => {
    if (selectedRecipient) {
      return tasks.filter((t) => t.task_assignees?.some((a) => a.user_id === selectedRecipient)).slice(0, 15)
    }
    const base = tasks.filter((t) => t.unit_id === activeUnit)
    return selectedProject ? base.filter((t) => t.project_id === selectedProject) : base.slice(0, 15)
  }, [tasks, activeUnit, selectedProject, selectedRecipient])

  const pinnedMsgs = useMemo(() => roomMsgs.filter((m) => m.is_pinned), [roomMsgs])
  const sharedFiles = useMemo(() => roomMsgs.filter((m) => Boolean(m.attachment_url)), [roomMsgs])

  function pickRoom(uId: string, pId: string | null) {
    setSelectedUnit(uId)
    setSelectedProject(pId)
    setSelectedRecipient(null)
    setMobileChatOpen(true)
  }

  function pickDm(userId: string) {
    const userObj = profiles.find((p) => p.id === userId)
    const fallbackUnit = userObj?.unit_memberships?.[0]?.unit_id || activeUnit
    if (fallbackUnit) setSelectedUnit(fallbackUnit)
    setSelectedProject(null)
    setSelectedRecipient(userId)
    setMobileChatOpen(true)
  }

  const chatTitle = dmUser
    ? dmUser.full_name
    : projObj
    ? `# ${projObj.name}`
    : `# ${unitObj?.name || 'Workspace'} General`

  const chatSubtitle = dmUser
    ? `Private 1-on-1 message · ${dmUser.designation || dmUser.role}`
    : projObj
    ? `${roomMembers.length} members · Project room inside ${unitObj?.name || 'Workspace'}`
    : `${roomMembers.length} members · Workspace team channel`

  return (
    <div className="fade-in v32-page">
      <PageTitle
        title={tr('page.messagesTitle')}
        description={tr('page.messagesDesc')}
        action={
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <Btn variant="secondary" type="button" onClick={() => setShowContext((s) => !s)}>
              <PanelRight size={16} /> {showContext ? 'Hide Workflow' : 'Show Workflow'}
            </Btn>
            <Btn
              type="button"
              onClick={() =>
                nav(
                  `/tasks?new=1&unit=${encodeURIComponent(activeUnit)}${
                    selectedProject ? `&project=${encodeURIComponent(selectedProject)}` : ''
                  }`,
                )
              }
            >
              <Plus size={16} /> New Task
            </Btn>
          </div>
        }
      />

      {!activeUnit ? (
        <Card>
          <Empty title="No workspace available" description="Create or join a workspace to start chatting." />
        </Card>
      ) : (
        <div
          className={`msg3-shell ${showContext ? 'msg3-with-right' : 'msg3-no-right'} ${
            mobileChatOpen ? 'msg3-mobile-chat' : 'msg3-mobile-list'
          }`}
        >
          {/* LEFT PANEL: Contacts, Workspaces & Project Rooms */}
          <Card className="msg3-left">
            <div className="msg3-panel-head">
              <strong>Contacts & Rooms</strong>
              <small>{contacts.length} people · {units.length} workspaces</small>
            </div>
            <div className="msg3-search">
              <Search size={14} />
              <input
                value={channelQuery}
                onChange={(e) => setChannelQuery(e.target.value)}
                placeholder="Search person, workspace, project…"
                aria-label="Search contacts and channels"
              />
            </div>
            <div className="msg3-filter-pills">
              {(['all', 'direct', 'rooms'] as LeftFilter[]).map((k) => (
                <button
                  key={k}
                  type="button"
                  className={leftFilter === k ? 'active' : ''}
                  onClick={() => setLeftFilter(k)}
                >
                  {k === 'all' ? 'All' : k === 'direct' ? 'Direct' : 'Rooms'}
                </button>
              ))}
            </div>
            <div className="msg3-scroll">
              {(leftFilter === 'all' || leftFilter === 'direct') && (
                <>
                  <div className="messages-group-title"><Lock size={12} /> DIRECT MESSAGES</div>
                  {contacts.length ? (
                    contacts.map((c) => (
                      <button
                        type="button"
                        key={c.id}
                        className={`channel-btn msg3-chan ${selectedRecipient === c.id ? 'active' : ''}`}
                        onClick={() => pickDm(c.id)}
                      >
                        <span className="msg3-avatar" style={{ width: 26, height: 26, fontSize: 10 }}>{initials(c.full_name)}</span>
                        <span className="msg3-chan-name" style={{ display: 'grid', lineHeight: 1.25 }}>
                          <span>{c.full_name}</span>
                          <small style={{ fontSize: 10.5, color: 'var(--ds-text-muted)', fontWeight: 400 }}>{c.designation || c.role}</small>
                        </span>
                        <ChevronRight size={14} className="msg3-chan-chev" />
                      </button>
                    ))
                  ) : (
                    <p className="msg3-empty">No other team members yet.</p>
                  )}
                </>
              )}

              {(leftFilter === 'all' || leftFilter === 'rooms') && (
                <>
                  <div className="messages-group-title" style={{ marginTop: 14 }}><Hash size={13} /> WORKSPACES</div>
                  {filteredUnits.map((u) => (
                    <button
                      type="button"
                      key={u.id}
                      className={`channel-btn msg3-chan ${!selectedRecipient && activeUnit === u.id && !selectedProject ? 'active' : ''}`}
                      onClick={() => pickRoom(u.id, null)}
                    >
                      <span className="channel-dot" style={{ background: u.color }} />
                      <span className="msg3-chan-name">{u.name}</span>
                      <ChevronRight size={14} className="msg3-chan-chev" />
                    </button>
                  ))}

                  <div className="messages-group-title" style={{ marginTop: 14 }}><FolderKanban size={13} /> PROJECTS</div>
                  {filteredProjects.length ? (
                    filteredProjects.map((p) => (
                      <button
                        type="button"
                        key={p.id}
                        className={`channel-btn msg3-chan ${!selectedRecipient && selectedProject === p.id ? 'active' : ''}`}
                        onClick={() => pickRoom(p.unit_id || activeUnit, p.id)}
                      >
                        <MessageSquare size={14} />
                        <span className="msg3-chan-name">{p.name}</span>
                        <ChevronRight size={14} className="msg3-chan-chev" />
                      </button>
                    ))
                  ) : (
                    <p className="msg3-empty">No matching projects.</p>
                  )}
                </>
              )}
            </div>
          </Card>

          {/* CENTER PANEL: WhatsApp-style Chat Window */}
          <Card className="msg3-center">
            <button
              type="button"
              className="msg3-mobile-back"
              onClick={() => setMobileChatOpen(false)}
            >
              <ArrowLeft size={16} /> Back to Contacts
            </button>
            <TeamChat
              unitId={activeUnit}
              projectId={selectedRecipient ? null : selectedProject}
              recipientId={selectedRecipient}
              title={chatTitle}
              subtitle={chatSubtitle}
            />
          </Card>

          {/* RIGHT PANEL: Workflow Context (Tasks · Members · Pinned · Files) */}
          {showContext && (
            <Card className="msg3-right">
              <div className="msg3-panel-head">
                <strong>Workflow Context</strong>
                <small>{dmUser ? `Tasks for ${dmUser.full_name}` : projObj ? projObj.name : unitObj?.name || 'Workspace'}</small>
              </div>
              <div className="msg3-tabs" role="tablist" aria-label="Workflow context tabs">
                <button type="button" role="tab" aria-selected={contextTab === 'tasks'} className={contextTab === 'tasks' ? 'active' : ''} onClick={() => setContextTab('tasks')} title="Related Tasks">
                  <ListTodo size={14} /><span>{contextTasks.length}</span>
                </button>
                <button type="button" role="tab" aria-selected={contextTab === 'members'} className={contextTab === 'members' ? 'active' : ''} onClick={() => setContextTab('members')} title="Members">
                  <Users size={14} /><span>{dmUser ? 2 : roomMembers.length}</span>
                </button>
                <button type="button" role="tab" aria-selected={contextTab === 'pinned'} className={contextTab === 'pinned' ? 'active' : ''} onClick={() => setContextTab('pinned')} title="Pinned Messages">
                  <Pin size={14} /><span>{pinnedMsgs.length}</span>
                </button>
                <button type="button" role="tab" aria-selected={contextTab === 'files'} className={contextTab === 'files' ? 'active' : ''} onClick={() => setContextTab('files')} title="Shared Files">
                  <Paperclip size={14} /><span>{sharedFiles.length}</span>
                </button>
              </div>

              <div className="msg3-scroll">
                {contextTab === 'tasks' && (
                  <div className="msg3-list">
                    {contextTasks.length ? (
                      contextTasks.slice(0, 12).map((t) => (
                        <button key={t.id} type="button" className="msg3-item" onClick={() => nav(`/tasks/${t.id}`)}>
                          <div className="msg3-item-body">
                            <strong>{t.title}</strong>
                            <small>{t.task_no} · {t.progress}%</small>
                          </div>
                          <Badge value={isOverdue(t) ? 'Overdue' : t.status} />
                        </button>
                      ))
                    ) : (
                      <p className="msg3-empty">No related tasks yet.</p>
                    )}
                    <Btn
                      variant="secondary"
                      type="button"
                      className="w-full"
                      onClick={() =>
                        nav(
                          `/tasks?new=1&unit=${encodeURIComponent(activeUnit)}${
                            selectedProject ? `&project=${encodeURIComponent(selectedProject)}` : ''
                          }`,
                        )
                      }
                    >
                      <Plus size={14} /> Create Task Here
                    </Btn>
                  </div>
                )}

                {contextTab === 'members' && (
                  <div className="msg3-list">
                    {(dmUser ? [profile, dmUser].filter(Boolean) : roomMembers).map((m) => (
                      <div key={m!.id} className="msg3-member">
                        <span className="msg3-avatar">{initials(m!.full_name)}</span>
                        <div className="msg3-item-body">
                          <strong>{m!.full_name}</strong>
                          <small>{m!.designation || m!.role}</small>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {contextTab === 'pinned' && (
                  <div className="msg3-list">
                    {pinnedMsgs.length ? (
                      pinnedMsgs.map((m) => (
                        <div key={m.id} className="msg3-pin-card">
                          <Pin size={13} />
                          <p>{m.body}</p>
                        </div>
                      ))
                    ) : (
                      <p className="msg3-empty">No pinned messages here.</p>
                    )}
                  </div>
                )}

                {contextTab === 'files' && (
                  <div className="msg3-list">
                    {sharedFiles.length ? (
                      sharedFiles.map((f) => (
                        <a key={f.id} href={f.attachment_url || '#'} target="_blank" rel="noopener noreferrer" className="msg3-item">
                          <Paperclip size={14} />
                          <div className="msg3-item-body">
                            <strong>{f.attachment_name || 'Shared file'}</strong>
                            <small>{f.created_at.slice(0, 10)}</small>
                          </div>
                          <ExternalLink size={13} />
                        </a>
                      ))
                    ) : (
                      <p className="msg3-empty">No files shared here yet.</p>
                    )}
                  </div>
                )}
              </div>
            </Card>
          )}
        </div>
      )}
    </div>
  )
}
