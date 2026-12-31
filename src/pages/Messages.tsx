import { useState } from 'react'
import { FolderKanban, Hash, MessageSquare } from 'lucide-react'
import { useUnit } from '../lib/units'
import { useProjects } from '../lib/data'
import { Card, Empty, PageTitle } from '../components/UI'
import { TeamChat } from '../components/TeamChat'

export default function Messages() {
  const { units, unitId } = useUnit()
  const { data: projects = [] } = useProjects()
  const [selectedUnit, setSelectedUnit] = useState('')
  const [selectedProject, setSelectedProject] = useState<string | null>(null)

  const activeUnit = selectedUnit || unitId || units[0]?.id || ''
  const unitObj = units.find((u) => u.id === activeUnit)
  const unitProjects = projects.filter((p) => p.unit_id === activeUnit)
  const projObj = selectedProject ? unitProjects.find((p) => p.id === selectedProject) : null

  return (
    <div className="fade-in v32-page">
      <PageTitle
        title="Team Messages"
        description="Structured communication inside each Workspace and Project. Use @name to mention teammates."
      />
      {!activeUnit ? (
        <Card><Empty title="No workspace available" description="Create or join a workspace to start chatting." /></Card>
      ) : (
        <div className="messages-layout">
          <Card className="messages-sidebar">
            <div className="messages-group-title"><Hash size={13} /> WORKSPACES</div>
            {units.map((u) => (
              <button
                type="button"
                key={u.id}
                className={`channel-btn ${activeUnit === u.id && !selectedProject ? 'active' : ''}`}
                onClick={() => { setSelectedUnit(u.id); setSelectedProject(null) }}
              >
                <span className="channel-dot" style={{ background: u.color }} />
                <span>{u.name}</span>
              </button>
            ))}

            <div className="messages-group-title" style={{ marginTop: 18 }}><FolderKanban size={13} /> PROJECT ROOMS</div>
            {unitProjects.length ? unitProjects.map((p) => (
              <button
                type="button"
                key={p.id}
                className={`channel-btn ${selectedProject === p.id ? 'active' : ''}`}
                onClick={() => { setSelectedUnit(p.unit_id || activeUnit); setSelectedProject(p.id) }}
              >
                <MessageSquare size={14} />
                <span>{p.name}</span>
              </button>
            )) : (
              <p className="muted" style={{ fontSize: 12, padding: '6px 10px' }}>No projects in this workspace yet.</p>
            )}
          </Card>

          <Card className="messages-main">
            <TeamChat
              unitId={activeUnit}
              projectId={selectedProject}
              title={projObj ? `# ${projObj.name}` : `# ${unitObj?.name || 'Workspace'} General`}
              subtitle={projObj ? `Project discussion inside ${unitObj?.name || 'Workspace'}` : 'All active workspace members can read and post here'}
            />
          </Card>
        </div>
      )}
    </div>
  )
}
