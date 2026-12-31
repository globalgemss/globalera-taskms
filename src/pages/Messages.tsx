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
  PanelLeft,
  ArrowLeft,
  ChevronRight,
  ExternalLink,
} from 'lucide-react'
import { useUnit } from '../lib/units'
import { useProfiles, useProjects, useTasks } from '../lib/data'
import { supabase } from '../lib/supabase'
import { initials, isOverdue } from '../lib/utils'
import { Badge, Btn, Card, Empty, PageTitle } from '../components/UI'
import { TeamChat } from '../components/TeamChat'

type RightFilter = 'all' | 'workspaces' | 'projects'
type ContextTab = 'members' | 'tasks' | 'pinned' | 'files'

type ChatRow = {
  id: string
  unit_id: string
  project_id: string | null
  sender_id: string
  body: string
  is_pinned?: boolean
  attachment_url?: string | null
  attachment_name?: string | null
  created_at: string
}

export default function Messages() {
  const nav = useNavigate()
  const { units, unitId } = useUnit()
  const { data: projects = [] } = useProjects()
  const { data: tasks = [] } = useTasks()
  const { data: profiles = [] } = useProfiles()

  const [selectedUnit, setSelectedUnit] = useState('')
  const [selectedProject, setSelectedProject] = useState<string | null>(null)
  const [channelQuery, setChannelQuery] = useState('')
  const [channelFilter, setChannelFilter] = useState<RightFilter>('all')
  const [contextTab, setContextTab] = useState<ContextTab>('tasks')
  const [showContext, setShowContext] = useState(true)
  const [mobileChatOpen, setMobileChatOpen] = useState(false)

  const activeUnit = selectedUnit || unitId || units[0]?.id || ''
  const unitObj = units.find((u) => u.id === activeUnit)
  const unitProjects = useMemo(() => projects.filter((p) => p.unit_id === activeUnit), [projects, activeUnit])
  const projObj = selectedProject ? unitProjects.find((p) => p.id === selectedProject) : null

  const { data: roomMsgs = [] } = useQuery({
    queryKey: ['messages_context', activeUnit, selectedProject],
    enabled: Boolean(activeUnit),
    refetchInterval: 20_000,
    queryFn: async () => {
      let q = supabase
        .from('chat_messages')
        .select('id,unit_id,project_id,sender_id,body,is_pinned,attachment_url,attachment_name,created_at')
        .eq('unit_id', activeUnit)
        .order('created_at', { ascending: false })
        .limit(80)
      if (selectedProject) q = q.eq('project_id', selectedProject)
      else q = q.is('project_id', null)
      const { data } = await q
      return (data || []) as ChatRow[]
    },
  })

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

  const roomTasks = useMemo(() => {
    const base = tasks.filter((t) => t.unit_id === activeUnit)
    return selectedProject ? base.filter((t) => t.project_id === selectedProject) : base.slice(0, 15)
  }, [tasks, activeUnit, selectedProject])

  const pinnedMsgs = useMemo(() => roomMsgs.filter((m) => m.is_pinned), [roomMsgs])
  const sharedFiles = useMemo(() => roomMsgs.filter((m) => Boolean(m.attachment_url)), [roomMsgs])

  function pickChannel(uId: string, pId: string | null) {
    setSelectedUnit(uId)
    setSelectedProject(pId)
    setMobileChatOpen(true)
  }

  return (
    <div className="fade-in v32-page">
      <PageTitle
        title="Team Messages"
        description="WhatsApp-style Workspace & Project communication with live workflow context."
        action={
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <Btn variant="secondary" type="button" onClick={() => setShowContext((s) => !s)}>
              <PanelLeft size={16} /> {showContext ? 'Hide Workflow' : 'Show Workflow'}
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
          className={`msg3-shell ${showContext ? 'msg3-with-left' : 'msg3-no-left'} ${
            mobileChatOpen ? 'msg3-mobile-chat' : 'msg3-mobile-list'
          }`}
        >
          {/* LEFT PANEL: Workflow Context (Tasks · Members · Pinned · Files) */}
          {showContext && (
            <Card className="msg3-left">
              <div className="msg3-panel-head">
                <strong>Workflow Context</strong>
                <small>{projObj ? projObj.name : unitObj?.name || 'Workspace'}</small>
              </div>
              <div className="msg3-tabs" role="tablist" aria-label="Workflow context tabs">
                <button
                  type="button"
                  role="tab"
                  aria-selected={contextTab === 'tasks'}
                  className={contextTab === 'tasks' ? 'active' : ''}
                  onClick={() => setContextTab('tasks')}
                  title="Related Tasks"
                >
                  <ListTodo size={14} />
                  <span>{roomTasks.length}</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={contextTab === 'members'}
                  className={contextTab === 'members' ? 'active' : ''}
                  onClick={() => setContextTab('members')}
                  title="Team Members"
                >
                  <Users size={14} />
                  <span>{roomMembers.length}</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={contextTab === 'pinned'}
                  className={contextTab === 'pinned' ? 'active' : ''}
                  onClick={() => setContextTab('pinned')}
                  title="Pinned Messages"
                >
                  <Pin size={14} />
                  <span>{pinnedMsgs.length}</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={contextTab === 'files'}
                  className={contextTab === 'files' ? 'active' : ''}
                  onClick={() => setContextTab('files')}
                  title="Shared Files"
                >
                  <Paperclip size={14} />
                  <span>{sharedFiles.length}</span>
                </button>
              </div>

              <div className="msg3-scroll">
                {contextTab === 'tasks' && (
                  <div className="msg3-list">
                    {roomTasks.length ? (
                      roomTasks.slice(0, 12).map((t) => (
                        <button
                          key={t.id}
                          type="button"
                          className="msg3-item"
                          onClick={() => nav(`/tasks/${t.id}`)}
                        >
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
                    {roomMembers.length ? (
                      roomMembers.map((m) => (
                        <div key={m.id} className="msg3-member">
                          <span className="msg3-avatar">{initials(m.full_name)}</span>
                          <div className="msg3-item-body">
                            <strong>{m.full_name}</strong>
                            <small>{m.designation || m.role}</small>
                          </div>
                        </div>
                      ))
                    ) : (
                      <p className="msg3-empty">No active members found.</p>
                    )}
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
                      <p className="msg3-empty">No pinned messages in this room.</p>
                    )}
                  </div>
                )}

                {contextTab === 'files' && (
                  <div className="msg3-list">
                    {sharedFiles.length ? (
                      sharedFiles.map((f) => (
                        <a
                          key={f.id}
                          href={f.attachment_url || '#'}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="msg3-item"
                        >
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

          {/* CENTER PANEL: WhatsApp-style Chat Window */}
          <Card className="msg3-center">
            <button
              type="button"
              className="msg3-mobile-back"
              onClick={() => setMobileChatOpen(false)}
            >
              <ArrowLeft size={16} /> Back to Channels
            </button>
            <TeamChat
              unitId={activeUnit}
              projectId={selectedProject}
              title={projObj ? `# ${projObj.name}` : `# ${unitObj?.name || 'Workspace'} General`}
              subtitle={
                projObj
                  ? `${roomMembers.length} members · Project room inside ${unitObj?.name || 'Workspace'}`
                  : `${roomMembers.length} members · Workspace team channel`
              }
            />
          </Card>

          {/* RIGHT PANEL: Channels & Conversations List */}
          <Card className="msg3-right">
            <div className="msg3-panel-head">
              <strong>Channels</strong>
              <small>{units.length} workspaces · {projects.length} projects</small>
            </div>
            <div className="msg3-search">
              <Search size={14} />
              <input
                value={channelQuery}
                onChange={(e) => setChannelQuery(e.target.value)}
                placeholder="Search workspace or project…"
                aria-label="Search channels"
              />
            </div>
            <div className="msg3-filter-pills">
              {(['all', 'workspaces', 'projects'] as RightFilter[]).map((k) => (
                <button
                  key={k}
                  type="button"
                  className={channelFilter === k ? 'active' : ''}
                  onClick={() => setChannelFilter(k)}
                >
                  {k === 'all' ? 'All' : k === 'workspaces' ? 'Workspaces' : 'Projects'}
                </button>
              ))}
            </div>
            <div className="msg3-scroll">
              {(channelFilter === 'all' || channelFilter === 'workspaces') && (
                <>
                  <div className="messages-group-title"><Hash size={13} /> WORKSPACES</div>
                  {filteredUnits.map((u) => (
                    <button
                      type="button"
                      key={u.id}
                      className={`channel-btn msg3-chan ${activeUnit === u.id && !selectedProject ? 'active' : ''}`}
                      onClick={() => pickChannel(u.id, null)}
                    >
                      <span className="channel-dot" style={{ background: u.color }} />
                      <span className="msg3-chan-name">{u.name}</span>
                      <ChevronRight size={14} className="msg3-chan-chev" />
                    </button>
                  ))}
                </>
              )}

              {(channelFilter === 'all' || channelFilter === 'projects') && (
                <>
                  <div className="messages-group-title" style={{ marginTop: 14 }}><FolderKanban size={13} /> PROJECTS</div>
                  {filteredProjects.length ? (
                    filteredProjects.map((p) => (
                      <button
                        type="button"
                        key={p.id}
                        className={`channel-btn msg3-chan ${selectedProject === p.id ? 'active' : ''}`}
                        onClick={() => pickChannel(p.unit_id || activeUnit, p.id)}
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
        </div>
      )}
    </div>
  )
}
