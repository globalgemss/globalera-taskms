import { useMemo, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { ArrowLeft, FolderKanban, Hash, Lock, Maximize2, MessageSquare, Search, X } from 'lucide-react'
import { useAuth } from '../lib/auth'
import { useUnit } from '../lib/units'
import { useProfiles, useProjects } from '../lib/data'
import { initials } from '../lib/utils'
import { TeamChat } from './TeamChat'

type FilterMode = 'all' | 'direct' | 'rooms'

export function FloatingChat({ unreadCount = 0 }: { unreadCount?: number }) {
  const { pathname } = useLocation()
  const nav = useNavigate()
  const { profile } = useAuth()
  const { units, unitId } = useUnit()
  const { data: profiles = [] } = useProfiles()
  const { data: projects = [] } = useProjects()

  const [open, setOpen] = useState(false)
  const [filter, setFilter] = useState<FilterMode>('all')
  const [query, setQuery] = useState('')
  const [selectedUnit, setSelectedUnit] = useState('')
  const [selectedProject, setSelectedProject] = useState<string | null>(null)
  const [selectedRecipient, setSelectedRecipient] = useState<string | null>(null)
  const [mobileChat, setMobileChat] = useState(false)

  // Compute permission-scoped workspaces & team members
  const myUnitIds = useMemo(() => {
    if (profile?.role === 'admin') return new Set(units.map((u) => u.id))
    const ids = (profile?.unit_memberships || [])
      .filter((m) => m.status === 'Active')
      .map((m) => m.unit_id)
    if (!ids.length && unitId) ids.push(unitId)
    return new Set(ids)
  }, [profile, units, unitId])

  const allowedUnits = useMemo(
    () => (profile?.role === 'admin' ? units : units.filter((u) => myUnitIds.has(u.id))),
    [profile?.role, units, myUnitIds],
  )

  const allowedProjects = useMemo(
    () => (profile?.role === 'admin' ? projects : projects.filter((p) => p.unit_id && myUnitIds.has(p.unit_id))),
    [profile?.role, projects, myUnitIds],
  )

  const allowedContacts = useMemo(() => {
    return profiles
      .filter((u) => u.status === 'Active' && u.id !== profile?.id)
      .filter((u) => {
        if (profile?.role === 'admin') return true
        // Staff/Manager can message admins and teammates inside shared workspace(s)
        if (u.role === 'admin') return true
        return (u.unit_memberships || []).some((m) => m.status === 'Active' && myUnitIds.has(m.unit_id))
      })
      .filter((u) => `${u.full_name} ${u.designation || ''} ${u.role}`.toLowerCase().includes(query.toLowerCase()))
  }, [profiles, profile?.id, profile?.role, myUnitIds, query])

  const filteredUnits = useMemo(
    () => allowedUnits.filter((u) => u.name.toLowerCase().includes(query.toLowerCase())),
    [allowedUnits, query],
  )
  const filteredProjects = useMemo(
    () => allowedProjects.filter((p) => p.name.toLowerCase().includes(query.toLowerCase())),
    [allowedProjects, query],
  )

  // Hide on full /messages route to avoid duplicating chat UI
  if (!profile || pathname === '/messages') return null

  const activeUnit = selectedUnit || unitId || allowedUnits[0]?.id || ''
  const unitObj = allowedUnits.find((u) => u.id === activeUnit)
  const projObj = !selectedRecipient && selectedProject ? allowedProjects.find((p) => p.id === selectedProject) : null
  const dmUser = selectedRecipient ? allowedContacts.find((p) => p.id === selectedRecipient) || profiles.find((p) => p.id === selectedRecipient) || null : null

  const chatTitle = dmUser
    ? dmUser.full_name
    : projObj
    ? `# ${projObj.name}`
    : `# ${unitObj?.name || 'Team'} General`

  const chatSubtitle = dmUser
    ? `Private 1-on-1 · ${dmUser.designation || dmUser.role}`
    : projObj
    ? `Project room · ${unitObj?.name || 'Workspace'}`
    : `${allowedUnits.length ? 'Workspace team channel' : 'Team chat'}`

  function pickDm(userId: string) {
    const u = profiles.find((p) => p.id === userId)
    const fallback = u?.unit_memberships?.find((m) => myUnitIds.has(m.unit_id))?.unit_id || activeUnit
    if (fallback) setSelectedUnit(fallback)
    setSelectedProject(null)
    setSelectedRecipient(userId)
    setMobileChat(true)
  }

  function pickRoom(uId: string, pId: string | null) {
    setSelectedUnit(uId)
    setSelectedProject(pId)
    setSelectedRecipient(null)
    setMobileChat(true)
  }

  return (
    <>
      {open && (
        <div
          className={`fchat-window ${mobileChat ? 'fchat-mobile-chat' : 'fchat-mobile-list'}`}
          role="dialog"
          aria-label="Floating Team Chat"
        >
          <div className="fchat-topbar">
            <div className="fchat-topbar-info">
              <span className="fchat-topbar-badge">
                <MessageSquare size={15} />
              </span>
              <div style={{ minWidth: 0 }}>
                <strong>{chatTitle}</strong>
                <small>{chatSubtitle}</small>
              </div>
            </div>
            <div className="fchat-topbar-actions">
              <button
                type="button"
                className="fchat-icon-btn"
                title="Open full Messages page"
                aria-label="Open full Messages page"
                onClick={() => { setOpen(false); nav('/messages') }}
              >
                <Maximize2 size={15} />
              </button>
              <button
                type="button"
                className="fchat-icon-btn"
                title="Close chat"
                aria-label="Close chat"
                onClick={() => setOpen(false)}
              >
                <X size={16} />
              </button>
            </div>
          </div>

          <div className="fchat-body">
            {/* LEFT PANEL: Permission-Scoped Contacts & Rooms */}
            <aside className="fchat-left">
              <div className="fchat-search-wrap">
                <div className="msg3-search" style={{ margin: 0 }}>
                  <Search size={13} />
                  <input
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="खोज्नुहोस् / Search…"
                    aria-label="Search contacts"
                  />
                </div>
                <div className="msg3-filter-pills" style={{ padding: '6px 0 0', borderBottom: 0 }}>
                  {(['all', 'direct', 'rooms'] as FilterMode[]).map((k) => (
                    <button
                      key={k}
                      type="button"
                      className={filter === k ? 'active' : ''}
                      onClick={() => setFilter(k)}
                    >
                      {k === 'all' ? 'All' : k === 'direct' ? 'Direct' : 'Rooms'}
                    </button>
                  ))}
                </div>
              </div>

              <div className="msg3-scroll fchat-list">
                {(filter === 'all' || filter === 'direct') && (
                  <>
                    <div className="messages-group-title"><Lock size={11} /> DIRECT</div>
                    {allowedContacts.length ? (
                      allowedContacts.map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          className={`channel-btn msg3-chan ${selectedRecipient === c.id ? 'active' : ''}`}
                          onClick={() => pickDm(c.id)}
                        >
                          <span className="msg3-avatar" style={{ width: 26, height: 26, fontSize: 10 }}>{initials(c.full_name)}</span>
                          <span className="msg3-chan-name" style={{ display: 'grid', lineHeight: 1.25 }}>
                            <span>{c.full_name}</span>
                            <small style={{ fontSize: 10.5, color: 'var(--ds-text-muted)', fontWeight: 400 }}>{c.designation || c.role}</small>
                          </span>
                        </button>
                      ))
                    ) : (
                      <p className="msg3-empty">No teammates in scope.</p>
                    )}
                  </>
                )}

                {(filter === 'all' || filter === 'rooms') && (
                  <>
                    <div className="messages-group-title" style={{ marginTop: 12 }}><Hash size={12} /> WORKSPACES</div>
                    {filteredUnits.map((u) => (
                      <button
                        key={u.id}
                        type="button"
                        className={`channel-btn msg3-chan ${!selectedRecipient && activeUnit === u.id && !selectedProject ? 'active' : ''}`}
                        onClick={() => pickRoom(u.id, null)}
                      >
                        <span className="channel-dot" style={{ background: u.color }} />
                        <span className="msg3-chan-name">{u.name}</span>
                      </button>
                    ))}
                    <div className="messages-group-title" style={{ marginTop: 12 }}><FolderKanban size={12} /> PROJECTS</div>
                    {filteredProjects.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        className={`channel-btn msg3-chan ${!selectedRecipient && selectedProject === p.id ? 'active' : ''}`}
                        onClick={() => pickRoom(p.unit_id || activeUnit, p.id)}
                      >
                        <MessageSquare size={13} />
                        <span className="msg3-chan-name">{p.name}</span>
                      </button>
                    ))}
                  </>
                )}
              </div>
            </aside>

            {/* RIGHT PANEL: Active Chat Window */}
            <section className="fchat-right">
              <button
                type="button"
                className="msg3-mobile-back fchat-back"
                onClick={() => setMobileChat(false)}
              >
                <ArrowLeft size={15} /> Back to Contacts
              </button>
              {activeUnit ? (
                <TeamChat
                  unitId={activeUnit}
                  projectId={selectedRecipient ? null : selectedProject}
                  recipientId={selectedRecipient}
                  title={chatTitle}
                  subtitle={chatSubtitle}
                />
              ) : (
                <p className="msg3-empty">Select a contact or workspace to start chatting.</p>
              )}
            </section>
          </div>
        </div>
      )}

      <button
        type="button"
        className="fchat-fab"
        aria-label={open ? 'Close floating chat' : 'Open team chat'}
        title="Team Chat"
        onClick={() => setOpen((o) => !o)}
      >
        {open ? <X size={22} /> : <MessageSquare size={22} />}
        {!open && unreadCount > 0 && (
          <span className="fchat-fab-badge">{unreadCount > 9 ? '9+' : unreadCount}</span>
        )}
      </button>
    </>
  )
}
