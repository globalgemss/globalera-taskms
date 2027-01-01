import {useMemo,useState} from 'react'
import {Plus,FolderKanban,CalendarDays,Building2,ListTodo,CheckCircle2,Flag,FileText,Eye,ChevronRight,Table2,Grid2x2,ArrowUpDown,X} from 'lucide-react'
import {useQueryClient} from '@tanstack/react-query'
import {useNavigate} from 'react-router-dom'
import {toast} from 'sonner'
import {useAuth} from '../lib/auth'
import {useUnit} from '../lib/units'
import {useI18n} from '../lib/i18n'
import {useProjects,useTasks,keys} from '../lib/data'
import {api} from '../lib/supabase'
import type {Project} from '../lib/types'
import {Badge,Btn,Card,Empty,Field,PageTitle,SearchInput,Surface,TextArea,TextInput,Select} from '../components/UI'
import {dateLabel} from '../lib/utils'

type ViewMode='cards'|'table'
type SortKey='default'|'status'|'tasks'|'progress'
type FocusKey='overview'|'unit'|'tasks'|'progress'|'date'|'desc'|'status'
const VIEW_KEY='taskms_projects_view_v1'
function readView():ViewMode{try{const v=localStorage.getItem(VIEW_KEY);if(v==='cards'||v==='table')return v}catch{/*ignore*/}return 'cards'}

function statusToneClass(status:string){
  const s=(status||'').toLowerCase()
  if(s==='completed')return 'proj-tone-done'
  if(s==='on hold'||s==='paused')return 'proj-tone-hold'
  if(s==='archived'||s==='cancelled')return 'proj-tone-muted'
  return 'proj-tone-active'
}

export default function Projects(){
 const{profile}=useAuth(),{unitId,units}=useUnit(),{t}=useI18n(),[newUnit,setNewUnit]=useState('')
 const{data:projects=[]}=useProjects(),{data:tasks=[]}=useTasks()
 const[open,setOpen]=useState(false),[name,setName]=useState(''),[description,setDescription]=useState('')
 const[search,setSearch]=useState(''),[statusFilter,setStatusFilter]=useState('All'),[busy,setBusy]=useState(false)
 const[view,setViewState]=useState<ViewMode>(()=>readView())
 const[sortKey,setSortKey]=useState<SortKey>('default'),[sortDir,setSortDir]=useState<'asc'|'desc'>('asc')
 const[preview,setPreview]=useState<{project:Project;focus:FocusKey}|null>(null)
 const query=useQueryClient(),nav=useNavigate()

 const setView=(v:ViewMode)=>{setViewState(v);try{localStorage.setItem(VIEW_KEY,v)}catch{/*ignore*/}}
 const toggleSort=(k:SortKey)=>{if(sortKey===k)setSortDir(d=>d==='asc'?'desc':'asc');else{setSortKey(k);setSortDir('asc')}}
 const unitName=(id?:string|null)=>units.find(u=>u.id===id)?.name||'General'

 const rows=useMemo(()=>{
  const base=projects
   .filter(p=>(statusFilter==='All'||p.status===statusFilter))
   .filter(p=>[p.name,p.project_no,p.description||'',unitName(p.unit_id)].join(' ').toLowerCase().includes(search.toLowerCase()))
   .map(p=>{
    const set=tasks.filter(t=>t.project_id===p.id)
    const completed=set.filter(t=>t.status==='Completed').length
    const active=set.filter(t=>t.status==='In Progress').length
    const pct=set.length?Math.round(completed/set.length*100):0
    return {project:p,total:set.length,completed,active,pct}
   })
  if(sortKey==='default')return base
  const mul=sortDir==='asc'?1:-1
  return [...base].sort((a,b)=>{
   if(sortKey==='tasks')return (a.total-b.total)*mul
   if(sortKey==='progress')return (a.pct-b.pct)*mul
   if(sortKey==='status')return a.project.status.localeCompare(b.project.status)*mul
   return 0
  })
 },[projects,tasks,search,statusFilter,sortKey,sortDir,units])

 const pvRow=preview?rows.find(r=>r.project.id===preview.project.id)||{project:preview.project,total:0,completed:0,active:0,pct:0}:null
 const focusMeta=preview&&pvRow?({
  overview:{icon:Eye,label:'Project Overview',value:`${pvRow.project.status} · ${pvRow.total} tasks · ${pvRow.pct}% complete`},
  unit:{icon:Building2,label:'Workspace',value:unitName(pvRow.project.unit_id)},
  tasks:{icon:ListTodo,label:'Tasks Breakdown',value:`${pvRow.total} total · ${pvRow.active} in progress · ${pvRow.completed} completed`},
  progress:{icon:CheckCircle2,label:'Completion Progress',value:`${pvRow.pct}% completed (${pvRow.completed}/${pvRow.total})`},
  date:{icon:CalendarDays,label:'Created Date',value:dateLabel(pvRow.project.created_at)},
  desc:{icon:FileText,label:'Description',value:pvRow.project.description||'No description added yet.'},
  status:{icon:Flag,label:'Project Status',value:pvRow.project.status},
 }[preview.focus]):null
 const FocusIcon=focusMeta?.icon||Eye

 async function create(e:React.FormEvent){
  e.preventDefault();setBusy(true)
  try{
   await api('create_project',{name,description,unit_id:newUnit||unitId})
   toast.success('Project created')
   query.invalidateQueries({queryKey:keys.projects})
   setName('');setDescription('');setOpen(false)
  }catch(e){toast.error((e as Error).message)}finally{setBusy(false)}
 }

 return <div className="fade-in">
  <PageTitle title={t('page.projectsTitle')} description={t('page.projectsDesc')} action={profile?.role!=='staff'?<Btn onClick={()=>setOpen(true)}><Plus size={17}/>{t('page.newProject')}</Btn>:undefined}/>
  <div className="task-summary">
   <Card><strong>{projects.length}</strong><span>Total Projects</span></Card>
   <Card><strong>{projects.filter(p=>p.status==='Active').length}</strong><span>Active</span></Card>
   <Card><strong>{projects.filter(p=>p.status==='Completed').length}</strong><span>Completed</span></Card>
   <Card><strong>{tasks.filter(t=>t.project_id).length}</strong><span>Linked Tasks</span></Card>
  </div>
  <Card className="list-panel">
   <div className="list-toolbar">
    <SearchInput value={search} onChange={setSearch} placeholder="Search projects by name, ID, or workspace…"/>
    <Select aria-label="Filter by status" className="filter-priority" value={statusFilter} onChange={e=>setStatusFilter(e.target.value)}>
     <option>All</option><option>Active</option><option>On Hold</option><option>Completed</option>
    </Select>
    <div className="view-switch" role="tablist" aria-label="Project view mode">
     <button type="button" role="tab" aria-selected={view==='cards'} className={view==='cards'?'active':''} onClick={()=>setView('cards')}><Grid2x2 size={14}/><span>Cards</span></button>
     <button type="button" role="tab" aria-selected={view==='table'} className={view==='table'?'active':''} onClick={()=>setView('table')}><Table2 size={14}/><span>Table</span></button>
    </div>
   </div>

   {!rows.length?(
    <Empty title="No matching projects" description="Create a project to group related tasks."/>
   ):view==='cards'?(
    <div className="project-grid">
     {rows.map(({project:p,total,completed,pct})=>(
      <div className={`project-card-pro ${statusToneClass(p.status)}`} key={p.id}>
       <div className="task-card-pro-head">
        <span className="proj-folder-mini"><FolderKanban size={18}/></span>
        <span className="task-no-chip">{p.project_no}</span>
        <Badge value={p.status}/>
       </div>
       <button type="button" className="task-card-pro-title" onClick={()=>nav('/projects/'+p.id)} title="Open project workspace">{p.name}</button>
       <div className="task-icon-bar" aria-label="Click any icon to view project details in pop-up">
        <button type="button" className="task-icon-chip" title="Workspace" aria-label="View workspace" onClick={()=>setPreview({project:p,focus:'unit'})}><Building2 size={15}/></button>
        <button type="button" className="task-icon-chip" title="Tasks" aria-label="View tasks" onClick={()=>setPreview({project:p,focus:'tasks'})}><ListTodo size={15}/></button>
        <button type="button" className="task-icon-chip" title="Progress" aria-label="View progress" onClick={()=>setPreview({project:p,focus:'progress'})}><CheckCircle2 size={15}/></button>
        <button type="button" className="task-icon-chip" title="Created Date" aria-label="View date" onClick={()=>setPreview({project:p,focus:'date'})}><CalendarDays size={15}/></button>
        <button type="button" className="task-icon-chip" title="Description" aria-label="View description" onClick={()=>setPreview({project:p,focus:'desc'})}><FileText size={15}/></button>
        <button type="button" className="task-icon-chip" style={{marginLeft:'auto'}} title="Quick Preview Pop-up" aria-label="Full quick preview" onClick={()=>setPreview({project:p,focus:'overview'})}><Eye size={15}/></button>
       </div>
       <div className="task-card-pro-foot">
        <small style={{color:'var(--ds-text-muted)',fontSize:12,fontVariantNumeric:'tabular-nums'}}>{completed}/{total} tasks</small>
        <div className="progress-inline" style={{minWidth:100}}><span><i style={{width:`${pct}%`}}/></span><small>{pct}%</small></div>
       </div>
      </div>
     ))}
    </div>
   ):(
    <div className="responsive-table">
     <table>
      <thead>
       <tr>
        <th className="th-sn">SN</th>
        <th>Project</th>
        <th>Workspace</th>
        <th><button type="button" className="th-sort" onClick={()=>toggleSort('tasks')}>Tasks <ArrowUpDown size={12}/></button></th>
        <th><button type="button" className="th-sort" onClick={()=>toggleSort('status')}>Status <ArrowUpDown size={12}/></button></th>
        <th><button type="button" className="th-sort" onClick={()=>toggleSort('progress')}>Progress <ArrowUpDown size={12}/></button></th>
        <th>Created</th>
        <th style={{textAlign:'right'}}>Actions</th>
       </tr>
      </thead>
      <tbody>
       {rows.map(({project:p,total,completed,pct},idx)=>(
        <tr key={p.id} className="click-row" onClick={()=>nav('/projects/'+p.id)} tabIndex={0} onKeyDown={e=>e.key==='Enter'&&nav('/projects/'+p.id)}>
         <td className="td-sn">{idx+1}</td>
         <td><strong>{p.name}</strong><small>{p.project_no}</small></td>
         <td>{unitName(p.unit_id)}</td>
         <td><span style={{fontVariantNumeric:'tabular-nums'}}>{completed}/{total}</span></td>
         <td><Badge value={p.status}/></td>
         <td><div className="progress-inline"><span><i style={{width:`${pct}%`}}/></span><small>{pct}%</small></div></td>
         <td>{dateLabel(p.created_at)}</td>
         <td onClick={e=>e.stopPropagation()}>
          <div className="tbl-actions">
           <button type="button" className="tbl-icon-btn" title="Quick Preview" aria-label={`Preview ${p.name}`} onClick={()=>setPreview({project:p,focus:'overview'})}><Eye size={15}/></button>
           <button type="button" className="tbl-icon-btn" title="Open Project" aria-label={`Open ${p.name}`} onClick={()=>nav('/projects/'+p.id)}><ChevronRight size={16}/></button>
          </div>
         </td>
        </tr>
       ))}
      </tbody>
     </table>
    </div>
   )}
   <div className="table-bottom">Showing {rows.length} of {projects.length} projects</div>
  </Card>

  <Surface
   open={Boolean(preview)}
   onOpenChange={v=>{if(!v)setPreview(null)}}
   size={preview?.focus==='overview'?'form':'compact'}
   title={pvRow&&focusMeta?(preview?.focus==='overview'?`${pvRow.project.project_no} · ${pvRow.project.name}`:`${focusMeta.label} · ${pvRow.project.project_no}`):'Project Details'}
   description={pvRow?(preview?.focus==='overview'?`${unitName(pvRow.project.unit_id)} · ${pvRow.project.status}`:pvRow.project.name):undefined}
   footer={pvRow?<><Btn variant="secondary" type="button" onClick={()=>setPreview(null)}><X size={15}/> Close</Btn><Btn type="button" onClick={()=>{const id=pvRow.project.id;setPreview(null);nav('/projects/'+id)}}>Open Project & Chat <ChevronRight size={15}/></Btn></>:undefined}
  >
   {pvRow&&preview?.focus==='unit'&&(
    <div className="qv-grid" style={{gridTemplateColumns:'1fr'}}>
     <div className="qv-cell"><small><Building2 size={13}/> Workspace</small><b>{unitName(pvRow.project.unit_id)}</b></div>
     <div className="qv-cell"><small><Flag size={13}/> Status</small><b><Badge value={pvRow.project.status}/></b></div>
    </div>
   )}
   {pvRow&&preview?.focus==='tasks'&&(
    <div className="form-stack" style={{maxHeight:300,overflowY:'auto'}}>
     {tasks.filter(t=>t.project_id===pvRow.project.id).length?tasks.filter(t=>t.project_id===pvRow.project.id).map(t=>(
      <button key={t.id} type="button" className="qv-cell" style={{display:'flex',alignItems:'center',justifyContent:'space-between',gap:10,textAlign:'left',cursor:'pointer',width:'100%'}} onClick={()=>{setPreview(null);nav(`/tasks/${t.id}`)}}>
       <span style={{minWidth:0}}>
        <b style={{display:'block',overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}}>{t.title}</b>
        <small style={{margin:0}}>{t.task_no}</small>
       </span>
       <Badge value={t.status}/>
      </button>
     )):<div className="qv-desc">No tasks linked to this project yet.</div>}
    </div>
   )}
   {pvRow&&preview?.focus==='progress'&&(
    <div className="qv-grid">
     <div className="qv-cell" style={{gridColumn:'1 / -1'}}><small><CheckCircle2 size={13}/> Completion</small><div className="progress-inline" style={{marginTop:6}}><span><i style={{width:`${pvRow.pct}%`}}/></span><small>{pvRow.pct}%</small></div></div>
     <div className="qv-cell"><small>Total Tasks</small><b>{pvRow.total}</b></div>
     <div className="qv-cell"><small>In Progress</small><b>{pvRow.active}</b></div>
     <div className="qv-cell"><small>Completed</small><b>{pvRow.completed}</b></div>
     <div className="qv-cell"><small>Remaining</small><b>{Math.max(0,pvRow.total-pvRow.completed)}</b></div>
    </div>
   )}
   {pvRow&&preview?.focus==='date'&&(
    <div className="qv-grid">
     <div className="qv-cell"><small><CalendarDays size={13}/> Created Date</small><b>{dateLabel(pvRow.project.created_at)}</b></div>
     <div className="qv-cell"><small><FolderKanban size={13}/> Project ID</small><b>{pvRow.project.project_no}</b></div>
    </div>
   )}
   {pvRow&&preview?.focus==='desc'&&(
    <div className="qv-desc">{pvRow.project.description||'No description added for this project yet.'}</div>
   )}
   {pvRow&&preview?.focus==='overview'&&focusMeta&&(
    <div>
     <div className="qv-grid">
      <div className="qv-cell"><small><Building2 size={13}/> Workspace</small><b>{unitName(pvRow.project.unit_id)}</b></div>
      <div className="qv-cell"><small><Flag size={13}/> Status</small><b><Badge value={pvRow.project.status}/></b></div>
      <div className="qv-cell"><small><ListTodo size={13}/> Tasks</small><b>{pvRow.completed} completed / {pvRow.total} total</b></div>
      <div className="qv-cell"><small><CheckCircle2 size={13}/> Progress</small><b>{pvRow.pct}%</b></div>
      <div className="qv-cell"><small><CalendarDays size={13}/> Created</small><b>{dateLabel(pvRow.project.created_at)}</b></div>
      <div className="qv-cell"><small><FolderKanban size={13}/> Project ID</small><b>{pvRow.project.project_no}</b></div>
     </div>
     {pvRow.project.description&&<div className="qv-desc">{pvRow.project.description}</div>}
    </div>
   )}
  </Surface>

  <Surface title="Create Project" size="compact" open={open} onOpenChange={setOpen} footer={<><Btn variant="secondary" onClick={()=>setOpen(false)}>Cancel</Btn><Btn form="project-form" type="submit" loading={busy}>Create Project</Btn></>}>
   <form id="project-form" onSubmit={create} className="form-stack">
    <Field label="Business Unit *"><Select required value={newUnit||unitId} onChange={e=>setNewUnit(e.target.value)}><option value="">Select unit</option>{units.map(u=><option key={u.id} value={u.id}>{u.name}</option>)}</Select></Field>
    <Field label="Project Name *"><TextInput minLength={3} required value={name} onChange={e=>setName(e.target.value)} placeholder="e.g. Ward 5 Training Program"/></Field>
    <Field label="Description"><TextArea rows={4} value={description} onChange={e=>setDescription(e.target.value)}/></Field>
   </form>
  </Surface>
 </div>
}
