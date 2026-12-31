import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { FolderKanban, ListTodo, Search, Users, X } from 'lucide-react'
import { useProjects, useProfiles, useTasks } from '../lib/data'
import { Badge } from './UI'

export function GlobalSearch({ open, onClose }: { open: boolean; onClose: () => void }) {
  const nav = useNavigate()
  const [q, setQ] = useState('')
  const { data: tasks = [] } = useTasks()
  const { data: projects = [] } = useProjects()
  const { data: users = [] } = useProfiles()

  useEffect(() => {
    if (open) setQ('')
  }, [open])

  const term = q.trim().toLowerCase()
  const matches = useMemo(() => {
    if (!term) {
      return {
        tasks: tasks.slice(0, 4),
        projects: projects.slice(0, 3),
        users: users.slice(0, 3),
      }
    }
    return {
      tasks: tasks.filter((t) => `${t.task_no} ${t.title} ${t.status}`.toLowerCase().includes(term)).slice(0, 6),
      projects: projects.filter((p) => `${p.project_no} ${p.name}`.toLowerCase().includes(term)).slice(0, 4),
      users: users.filter((u) => `${u.full_name} ${u.user_code} ${u.email}`.toLowerCase().includes(term)).slice(0, 4),
    }
  }, [term, tasks, projects, users])

  if (!open) return null

  const go = (path: string) => {
    onClose()
    nav(path)
  }

  return (
    <div className="gsearch-overlay" onClick={onClose} role="dialog" aria-modal="true" aria-label="Global search">
      <div className="gsearch-box" onClick={(e) => e.stopPropagation()}>
        <div className="gsearch-input-row">
          <Search size={18} />
          <input
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => e.key === 'Escape' && onClose()}
            placeholder="Search tasks, projects, team members… (Esc to close)"
          />
          <button type="button" className="icon-button" style={{ width: 34, height: 34 }} onClick={onClose} aria-label="Close search">
            <X size={16} />
          </button>
        </div>
        <div className="gsearch-results">
          {matches.tasks.length > 0 && (
            <div>
              <div className="gsearch-group"><ListTodo size={12} /> TASKS</div>
              {matches.tasks.map((t) => (
                <button type="button" key={t.id} className="gsearch-item" onClick={() => go(`/tasks/${t.id}`)}>
                  <span><strong>{t.title}</strong><small>{t.task_no}</small></span>
                  <Badge value={t.status} />
                </button>
              ))}
            </div>
          )}
          {matches.projects.length > 0 && (
            <div>
              <div className="gsearch-group"><FolderKanban size={12} /> PROJECTS</div>
              {matches.projects.map((p) => (
                <button type="button" key={p.id} className="gsearch-item" onClick={() => go(`/projects/${p.id}`)}>
                  <span><strong>{p.name}</strong><small>{p.project_no}</small></span>
                  <Badge value={p.status} />
                </button>
              ))}
            </div>
          )}
          {matches.users.length > 0 && (
            <div>
              <div className="gsearch-group"><Users size={12} /> TEAM</div>
              {matches.users.map((u) => (
                <button type="button" key={u.id} className="gsearch-item" onClick={() => go('/users')}>
                  <span><strong>{u.full_name}</strong><small>{u.user_code} · {u.role}</small></span>
                  <Badge value={u.status} />
                </button>
              ))}
            </div>
          )}
          {!matches.tasks.length && !matches.projects.length && !matches.users.length && (
            <p className="soft-empty">No matching results found.</p>
          )}
        </div>
      </div>
    </div>
  )
}
