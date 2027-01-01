import {useMemo,useState,useEffect} from 'react'
import {useNavigate,useParams,useSearchParams} from 'react-router-dom'
import {useQuery,useQueryClient} from '@tanstack/react-query'
import {CalendarClock,CheckCircle2,ChevronRight,ChevronDown,Check,List,Clock3,Filter,MessageSquare,Plus,Send,UserRound,RotateCcw,ArrowLeft,UserPlus,AlertTriangle,ListTodo,Flag,Milestone,Timer,LayoutGrid,Table2,Grid2x2,Eye,FolderKanban,FileText,ArrowUpDown,X,Play,Pause,BookmarkPlus,Archive} from 'lucide-react'
import {toast} from 'sonner'
import {api,supabase,uploadEvidenceFile} from '../lib/supabase'
import {TimerPanel} from '../components/TimerPanel'
import {TaskActivity} from '../components/TaskActivity'
import {SmartKanbanBoard} from '../components/SmartKanbanBoard'
import {TrelloTaskModal,parseTaskLabels} from '../components/TrelloTaskModal'
import {TaskClockStrip} from '../components/TaskClockStrip'
import {useTimers,compactTime,liveSeconds,duration,timerKeys,type TaskTimer} from '../lib/timers'
import {useAuth} from '../lib/auth'
import {useUnit} from '../lib/units'
import {useI18n} from '../lib/i18n'
import {useTasks,useProfiles,useProjects,keys} from '../lib/data'
import type {Task,TaskLabel,TaskTemplate,Timeline,TaskNote,Followup} from '../lib/types'
import {priorities,statuses,dateLabel,isOverdue,when} from '../lib/utils'
import {Badge,Btn,Card,Field,Loader,PageTitle,SearchInput,Select,Surface,TextInput,TextArea,Empty} from '../components/UI'

type ViewMode='board'|'table'|'cards'|'list'
type PreviewFocus='overview'|'project'|'assignee'|'due'|'time'|'desc'|'priority'
type SortKey='default'|'due_date'|'priority'|'status'|'progress'
const VIEW_KEY='taskms_tasks_view_v1'
const priorityRank:Record<string,number>={Urgent:4,High:3,Normal:2,Low:1}
function readView():ViewMode{try{const v=localStorage.getItem(VIEW_KEY);if(v==='board'||v==='table'||v==='cards'||v==='list')return v}catch{/*ignore*/}return 'table'}
function taskAssigneeText(t:Task){const names=(t.task_assignees||[]).map(a=>a.profiles?.full_name).filter(Boolean) as string[];return names.length?names.join(', '):'Unassigned'}
function taskInitial(name?:string){return (name||'?').trim().slice(0,1).toUpperCase()}

function isSelfTaskFor(t:Task,userId?:string){return Boolean(userId&&t.created_by===userId&&t.task_assignees?.length===1&&t.task_assignees[0].user_id===userId)}

function taskToneClass(t:Task){
 if(isOverdue(t))return 'task-tone-overdue'
 if(t.status==='Completed')return 'task-tone-done'
 if(t.status==='Review')return 'task-tone-review'
 if(t.status==='In Progress')return 'task-tone-progress'
 return 'task-tone-todo'
}

const defaultTask=()=>({unit_id:'',title:'',description:'',project_id:'',priority:'Normal',assignees:[] as string[],due_date:'',start_date:'',due_time:'',supervisor_id:'',estimated_minutes:60})
export default function Tasks(){
 const nav=useNavigate(),[params,setParams]=useSearchParams(),{profile}=useAuth(),{t:tr}=useI18n(),{data:tasks=[],isLoading,error}=useTasks()
 const [q,setQ]=useState(''),[status,setStatus]=useState('All'),[priority,setPriority]=useState('All'),[labelFilter,setLabelFilter]=useState('All'),[showArchived,setShowArchived]=useState(false)
 const [quickTitle,setQuickTitle]=useState(''),[quickBusy,setQuickBusy]=useState(false),[tplOpen,setTplOpen]=useState(false)
 const {units}=useUnit()
 const {data:trelloMeta}=useQuery({queryKey:['trello_meta'],queryFn:()=>api<{labels:TaskLabel[];templates:TaskTemplate[];watched_task_ids:string[]}>('trello_meta')})
 const orgLabels=trelloMeta?.labels||[]
 const templates=trelloMeta?.templates||[]
 const watchedSet=useMemo(()=>new Set(trelloMeta?.watched_task_ids||[]),[trelloMeta?.watched_task_ids])
 const [view,setViewState]=useState<ViewMode>(()=>readView())
 const [sortKey,setSortKey]=useState<SortKey>('default'),[sortDir,setSortDir]=useState<'asc'|'desc'>('asc')
 const [preview,setPreview]=useState<{task:Task;focus:PreviewFocus}|null>(null)
 const [trelloTaskId,setTrelloTaskId]=useState<string|null>(null)
 const [collapsedGroups,setCollapsedGroups]=useState<Record<string,boolean>>({})
 const trelloTask=trelloTaskId?tasks.find(x=>x.id===trelloTaskId)||null:null
 async function quickToggleComplete(t:Task){
  const isStaff=profile?.role==='staff'
  const isSelf=isSelfTaskFor(t,profile?.id)
  if(isStaff&&!isSelf){setTrelloTaskId(t.id);return}
  const next=t.status==='Completed'?'In Progress':'Completed'
  try{
   await api('change_status',{task_id:t.id,status:next})
   toast.success(next==='Completed'?'Completed!':'Reopened')
   await Promise.all([queryClient.invalidateQueries({queryKey:keys.tasks}),queryClient.invalidateQueries({queryKey:timerKeys.all})])
  }catch(e){toast.error((e as Error).message)}
 }
 const [createOpen,setCreateOpen]=useState(false),[moving,setMoving]=useState(false),[timerBusyId,setTimerBusyId]=useState<string|null>(null),{unitId}=useUnit(),{data:timers=[]}=useTimers(),queryClient=useQueryClient()
 const hasRunningTimer=timers.some(z=>z.state==='running')
 const [now,setNow]=useState(()=>Date.now())
 useEffect(()=>{if(!hasRunningTimer)return;setNow(Date.now());const id=window.setInterval(()=>setNow(Date.now()),1000);return()=>window.clearInterval(id)},[hasRunningTimer])
 const setView=(v:ViewMode)=>{setViewState(v);try{localStorage.setItem(VIEW_KEY,v)}catch{/*ignore*/}}
 const toggleSort=(k:SortKey)=>{if(sortKey===k)setSortDir(d=>d==='asc'?'desc':'asc');else{setSortKey(k);setSortDir('asc')}}
 useEffect(()=>{if(params.get('new')==='1'){setCreateOpen(true);setParams({}, {replace:true})}},[params,setParams])
 function getTaskTimerInfo(t:Task){
  const taskTimers=timers.filter(z=>z.task_id===t.id)
  const myTimer=taskTimers.find(z=>z.user_id===profile?.id)
  const isStaff=profile?.role==='staff'
  const controlTimer=myTimer||(!isStaff?(taskTimers.find(z=>z.state==='running')||taskTimers.find(z=>z.state==='paused')||taskTimers[0]):undefined)
  const fallbackUserId=t.task_assignees?.some(a=>a.user_id===profile?.id)?profile?.id:(!isStaff?t.task_assignees?.[0]?.user_id:undefined)
  const targetUserId=controlTimer?.user_id||fallbackUserId
  const state=controlTimer?.state||'ready'
  const secs=taskTimers.reduce((a,z)=>a+liveSeconds(z,now),0)
  const canToggle=Boolean(targetUserId&&!['Completed','Cancelled','Review'].includes(t.status)&&(!isStaff||targetUserId===profile?.id))
  return {state,secs,targetUserId,canToggle}
 }
 async function toggleTaskTimer(e:React.MouseEvent,t:Task){
  e.stopPropagation()
  if(timerBusyId)return
  const info=getTaskTimerInfo(t)
  if(!info.canToggle||!info.targetUserId)return
  const timer_action=info.state==='running'?'pause':info.state==='paused'?'resume':'start'
  const cacheKey=[...timerKeys.all,unitId]
  const prev=queryClient.getQueryData<TaskTimer[]>(cacheKey)
  const clickNow=Date.now()
  const clickIso=new Date(clickNow).toISOString()
  // 0 ms Optimistic UI update before awaiting Worker
  queryClient.setQueryData<TaskTimer[]>(cacheKey,(old=[])=>{
   const exists=old.some(x=>x.task_id===t.id&&x.user_id===info.targetUserId)
   const nextState=timer_action==='pause'?'paused':'running'
   if(!exists){
    return [{
     id:`temp-${t.id}-${info.targetUserId}`,task_id:t.id,unit_id:unitId||t.unit_id||'',user_id:info.targetUserId!,
     state:nextState,elapsed_seconds:0,started_at:clickIso,last_resumed_at:nextState==='running'?clickIso:null,
     ended_at:null,estimate_minutes:t.estimated_minutes||0,updated_at:clickIso,
    },...old]
   }
   return old.map(x=>{
    if(x.task_id!==t.id||x.user_id!==info.targetUserId)return x
    const nextElapsed=x.state==='running'?liveSeconds(x,clickNow):Number(x.elapsed_seconds)||0
    return {...x,state:nextState,elapsed_seconds:nextElapsed,started_at:x.started_at||clickIso,last_resumed_at:nextState==='running'?clickIso:null,updated_at:clickIso}
   })
  })
  setNow(clickNow)
  try{
   setTimerBusyId(t.id)
   await api('timer_transition',{task_id:t.id,user_id:info.targetUserId,timer_action,reason:timer_action==='pause'?'Paused from task view':'',request_id:crypto.randomUUID()})
   toast.success(timer_action==='pause'?'Timer paused':timer_action==='resume'?'Timer resumed':'Timer started')
   void Promise.all([queryClient.invalidateQueries({queryKey:keys.tasks}),queryClient.invalidateQueries({queryKey:timerKeys.all}),queryClient.invalidateQueries({queryKey:['task_elapsed_clocks']})])
  }catch(err){
   if(prev)queryClient.setQueryData(cacheKey,prev)
   toast.error((err as Error).message)
  }finally{setTimerBusyId(null)}
 }
 function renderInlineTimer(t:Task){
  const info=getTaskTimerInfo(t)
  if(!info.canToggle&&info.secs<=0)return <span className="muted" style={{fontSize:12}}>—</span>
  const running=info.state==='running'
  const paused=info.state==='paused'
  const busy=timerBusyId===t.id
  return <span className={`inline-timer-pill ${running?'is-running':paused?'is-paused':''} ${!info.canToggle?'is-readonly':''}`} onClick={e=>e.stopPropagation()} title={running?'Timer running · click to pause':paused?'Timer paused · click to resume':info.canToggle?'Click to start timer':'Logged time'}>
   <i className="inline-timer-dot"/>
   <span>{duration(info.secs)}</span>
   {info.canToggle&&<button type="button" className="inline-timer-btn" disabled={busy} aria-label={running?`Pause ${t.title}`:paused?`Resume ${t.title}`:`Start ${t.title}`} onClick={e=>void toggleTaskTimer(e,t)}>{running?<Pause size={10} fill="currentColor"/>:<Play size={10} fill="currentColor" style={{marginLeft:1}}/>}</button>}
  </span>
 }
 async function dropTask(t:Task,col:string){
  if(moving||col===t.status)return
  const isStaff=profile?.role==='staff'
  if(isStaff&&!t.task_assignees?.some(a=>a.user_id===profile?.id)){
   toast.error('You can only move tasks assigned to you.');return
  }
  if(col==='Completed'){
   if(isStaff&&isSelfTaskFor(t,profile?.id)){
    try{
     setMoving(true)
     await api('change_status',{task_id:t.id,status:'Completed'})
     toast.success('Self task marked completed')
     await Promise.all([queryClient.invalidateQueries({queryKey:keys.tasks}),queryClient.invalidateQueries({queryKey:timerKeys.all}),queryClient.invalidateQueries({queryKey:['task_elapsed_clocks']})])
    }catch(e){toast.error((e as Error).message)}finally{setMoving(false)}
    return
   }
   toast.info('Completion requires Manager Review → Approve.');nav(`/tasks/${t.id}`);return
  }
  if(col==='In Progress'&&['Assigned','Waiting','On Hold'].includes(t.status)){
   if(!isStaff){
    toast.info('The assigned staff member must Start Work. Open the task to manage the timer.');nav(`/tasks/${t.id}`);return
   }
   const current=timers.find(x=>x.task_id===t.id&&x.user_id===profile?.id)
   const timer_action=current?.state==='paused'?'resume':current?.state==='running'?null:'start'
   try{
    setMoving(true)
    if(timer_action){
     await api('timer_transition',{task_id:t.id,user_id:profile!.id,timer_action,reason:'',request_id:crypto.randomUUID()})
    }else{
     await api('change_status',{task_id:t.id,status:'In Progress'})
    }
    toast.success('Work started · moved to In Progress')
    await Promise.all([queryClient.invalidateQueries({queryKey:keys.tasks}),queryClient.invalidateQueries({queryKey:timerKeys.all}),queryClient.invalidateQueries({queryKey:['task_elapsed_clocks']})])
   }catch(e){toast.error((e as Error).message)}finally{setMoving(false)}
   return
  }
  if(col==='Assigned'){
   if(isStaff){toast.info('Use Break/Pause from Task Details instead.');return}
   if(t.status!=='In Progress'){toast.info('This task cannot be put on hold from here.');return}
   col='On Hold'
  }
  if(col==='Review'&&t.status!=='In Progress'){
   toast.info('Only In Progress tasks can be submitted for Review.');return
  }
  if(t.status==='Review'&&col==='In Progress'){
   toast.info('Use Manager Review → Return for Correction, so the reason is recorded.');nav(`/tasks/${t.id}`);return
  }
  if(isStaff&&col!=='Review'){
   toast.info('Staff can Start Work or Submit for Review.');return
  }
  if(col==='In Progress'&& !['Waiting','On Hold'].includes(t.status)){
   toast.info('Start/Resume Work from Task Details.');nav(`/tasks/${t.id}`);return
  }
  try{
   setMoving(true)
   await api('change_status',{task_id:t.id,status:col})
   toast.success(col==='Review'?'Task submitted for Manager Review':`Task updated: ${col}`)
   await Promise.all([queryClient.invalidateQueries({queryKey:keys.tasks}),queryClient.invalidateQueries({queryKey:timerKeys.all}),queryClient.invalidateQueries({queryKey:['task_elapsed_clocks']})])
  }catch(e){toast.error((e as Error).message)}finally{setMoving(false)}
 }

 async function quickCreateTask(e:React.FormEvent){
  e.preventDefault()
  const title=quickTitle.trim()
  if(title.length<3||quickBusy)return
  const uId=unitId||units[0]?.id||''
  if(!uId){toast.error('Select a workspace first');return}
  setQuickBusy(true)
  try{
   await api('create_task',{unit_id:uId,title,priority:'Normal',assignees:profile?.id?[profile.id]:[],client_request_id:crypto.randomUUID()})
   setQuickTitle('')
   toast.success('Quick task added!')
   await queryClient.invalidateQueries({queryKey:keys.tasks})
  }catch(err){toast.error((err as Error).message)}finally{setQuickBusy(false)}
 }
 async function useTemplate(tpl:TaskTemplate){
  const uId=unitId||tpl.unit_id||units[0]?.id||''
  if(!uId){toast.error('Select a workspace first');return}
  try{
   await api('create_from_template',{template_id:tpl.id,unit_id:uId})
   setTplOpen(false)
   toast.success(`Created task from template: ${tpl.name}`)
   await queryClient.invalidateQueries({queryKey:keys.tasks})
  }catch(err){toast.error((err as Error).message)}
 }
 const list=useMemo(()=>{
  const filtered=tasks.filter(t=>{
   if(!showArchived&&t.archived_at)return false
   if(showArchived&&!t.archived_at)return false
   if(status!=='All'&&(status==='Overdue'?!isOverdue(t):t.status!==status))return false
   if(priority!=='All'&&t.priority!==priority)return false
   if(labelFilter!=='All'&&!parseTaskLabels(t.labels_json).some(l=>l.name===labelFilter))return false
   return [t.title,t.task_no,t.projects?.name||'',taskAssigneeText(t)].join(' ').toLowerCase().includes(q.toLowerCase())
  })
  if(sortKey==='default')return filtered
  const mul=sortDir==='asc'?1:-1
  return [...filtered].sort((a,b)=>{
   if(sortKey==='progress')return (a.progress-b.progress)*mul
   if(sortKey==='priority')return ((priorityRank[a.priority]||0)-(priorityRank[b.priority]||0))*mul
   if(sortKey==='status')return a.status.localeCompare(b.status)*mul
   if(sortKey==='due_date')return (a.due_date||'9999-12-31').localeCompare(b.due_date||'9999-12-31')*mul
   return 0
  })
 },[tasks,q,status,priority,labelFilter,showArchived,sortKey,sortDir])

 const previewSecs=preview?timers.filter(z=>z.task_id===preview.task.id).reduce((a,z)=>a+liveSeconds(z),0):0
 const focusMeta=preview?({
  overview:{icon:Eye,label:'Quick Overview',value:`${preview.task.status} · ${preview.task.progress}% complete`},
  project:{icon:FolderKanban,label:'Project',value:preview.task.projects?.name||'General / No project'},
  assignee:{icon:UserRound,label:'Assigned To',value:taskAssigneeText(preview.task)},
  due:{icon:CalendarClock,label:'Schedule & Due Date',value:`${preview.task.start_date?dateLabel(preview.task.start_date)+' → ':''}${dateLabel(preview.task.due_date)}${preview.task.due_time?` · ${preview.task.due_time}`:''}${isOverdue(preview.task)?' (Overdue)':''}`},
  time:{icon:Timer,label:'Estimated & Logged Time',value:`Estimate: ${preview.task.estimated_minutes||0} min · Logged: ${compactTime(previewSecs)}`},
  desc:{icon:FileText,label:'Description',value:preview.task.description||'No description added yet.'},
  priority:{icon:Flag,label:'Priority & Status',value:`${preview.task.priority} priority · ${isOverdue(preview.task)?'Overdue':preview.task.status}`},
 }[preview.focus]):null
 const FocusIcon=focusMeta?.icon||Eye

 return <div className="fade-in"><PageTitle title={tr('page.tasksTitle')} description={tr('page.tasksDesc')} action={<div style={{display:'flex',gap:8,flexWrap:'wrap'}}><Btn variant="secondary" onClick={()=>setTplOpen(true)}><BookmarkPlus size={16}/> Templates</Btn><Btn onClick={()=>setCreateOpen(true)}><Plus size={17}/>{profile?.role==='staff'?'Add My Task':tr('dash.createTask')}</Btn></div>}/>
 <form className="quick-capture-bar" onSubmit={quickCreateTask}>
  <Plus size={16} style={{color:'var(--blue)',flexShrink:0}}/>
  <input value={quickTitle} onChange={e=>setQuickTitle(e.target.value)} placeholder={profile?.role==='staff'?'Quick Inbox: type a task and press Enter (Self Task)…':'Quick add card: type a task title and press Enter…'}/>
  {quickTitle.trim().length>=3&&<Btn type="submit" loading={quickBusy}>Add</Btn>}
 </form>
 <div className="task-summary"><Card><strong>{tasks.length}</strong><span>Total Tasks</span></Card><Card><strong>{tasks.filter(t=>t.status==='In Progress').length}</strong><span>In Progress</span></Card><Card><strong>{tasks.filter(isOverdue).length}</strong><span>Overdue</span></Card><Card><strong>{tasks.filter(t=>t.status==='Completed').length}</strong><span>Completed</span></Card></div>
 <Card className="list-panel">
  <div className="list-toolbar">
   <SearchInput value={q} onChange={setQ} placeholder="Search by ID, title, project or assignee…"/>
   <div className="toolbar-select"><Filter size={16}/><Select aria-label="Filter by status" value={status} onChange={e=>setStatus(e.target.value)}><option>All</option>{[...statuses,'Overdue'].map(s=><option key={s}>{s}</option>)}</Select></div>
   <Select aria-label="Filter by priority" className="filter-priority" value={priority} onChange={e=>setPriority(e.target.value)}><option>All</option>{priorities.map(s=><option key={s}>{s}</option>)}</Select>
   {orgLabels.length>0&&<Select aria-label="Filter by label" value={labelFilter} onChange={e=>setLabelFilter(e.target.value)} style={{maxWidth:130}}><option value="All">All Labels</option>{orgLabels.map(l=><option key={l.id} value={l.name}>{l.name}</option>)}</Select>}
   <button type="button" className={`tbl-icon-btn ${showArchived?'active':''}`} style={{width:'auto',padding:'0 10px',gap:5,display:'inline-flex',border:'1px solid var(--ds-border)',background:showArchived?'var(--ds-info-bg)':undefined,color:showArchived?'var(--blue)':undefined}} title="Toggle Archived Tasks" onClick={()=>setShowArchived(v=>!v)}><Archive size={14}/><span style={{fontSize:12,fontWeight:600}}>{showArchived?'Archived':'Active'}</span></button>
   <div className="view-switch" role="tablist" aria-label="Task view mode">
    <button type="button" role="tab" aria-selected={view==='board'} className={view==='board'?'active':''} onClick={()=>setView('board')}><LayoutGrid size={14}/><span>Board</span></button>
    <button type="button" role="tab" aria-selected={view==='table'} className={view==='table'?'active':''} onClick={()=>setView('table')}><Table2 size={14}/><span>Table</span></button>
    <button type="button" role="tab" aria-selected={view==='cards'} className={view==='cards'?'active':''} onClick={()=>setView('cards')}><Grid2x2 size={14}/><span>Cards</span></button>
    <button type="button" role="tab" aria-selected={view==='list'} className={view==='list'?'active':''} onClick={()=>setView('list')}><List size={14}/><span>List</span></button>
   </div>
  </div>
  {isLoading?<Loader/>:error?<div className="error-box">{(error as Error).message}</div>:!list.length?<Empty title="No matching tasks" description="Try changing the filters or create a task."/>:view==='list'?(
   <div className="tlist-wrap">
    {(['In Progress','Assigned','Review','Waiting','On Hold','Completed','Cancelled'] as const).map(grp=>{
     const items=list.filter(t=>t.status===grp)
     if(!items.length)return null
     const collapsed=Boolean(collapsedGroups[grp])
     return <div key={grp} className="tlist-group">
      <button type="button" className="tlist-group-head" onClick={()=>setCollapsedGroups(c=>({...c,[grp]:!c[grp]}))}>
       <span style={{display:'inline-flex',alignItems:'center',gap:6}}>{collapsed?<ChevronRight size={14}/>:<ChevronDown size={14}/>}{grp}</span>
       <Badge value={grp}>{items.length}</Badge>
      </button>
      {!collapsed&&items.map(t=>{
       const done=t.status==='Completed'
       const overdue=isOverdue(t)
       const labels=parseTaskLabels(t.labels_json)
       const firstA=t.task_assignees?.[0]?.profiles?.full_name
       return <div key={t.id} className="tlist-row">
        <button type="button" className={`tlist-circle ${done?'done':''}`} aria-label={done?'Reopen task':'Complete task'} onClick={()=>void quickToggleComplete(t)}>{done?<Check size={11} strokeWidth={3}/>:null}</button>
        <span className="tlist-no">{t.task_no}</span>
        <button type="button" className={`tlist-title ${done?'done':''}`} onClick={()=>setTrelloTaskId(t.id)} title={t.title}>{t.title}</button>
        <div className="tlist-meta">
         {isSelfTaskFor(t,profile?.id)?<span className="tcard-self-chip">Self</span>:null}
         {labels.slice(0,2).map(l=><span key={l.name} className="tcard-lbl-chip" style={{background:l.color}}>{l.name}</span>)}
         {firstA?<b className="assignee-chip-dot" title={taskAssigneeText(t)}>{taskInitial(firstA)}</b>:null}
         {renderInlineTimer(t)}
         <span className={`tlist-due ${overdue?'due-overdue':''}`}>{t.due_date?dateLabel(t.due_date):'—'}</span>
         <Badge value={t.priority}/>
        </div>
       </div>
      })}
     </div>
    })}
   </div>
  ):view==='board'?(
   <SmartKanbanBoard tasks={list} timers={timers} role={profile?.role||'staff'} userId={profile?.id} disabled={moving} onOpen={t=>nav(`/tasks/${t.id}`)} onMove={(t,col)=>void dropTask(t,col)} onPreview={(t,focus)=>setPreview({task:t,focus:focus||'overview'})}/>
  ):view==='table'?(
   <div className="responsive-table">
    <table>
     <thead>
      <tr>
       <th className="th-sn">SN</th>
       <th>Task</th>
       <th><button type="button" className="th-sort" onClick={()=>toggleSort('priority')}>Priority <ArrowUpDown size={12}/></button></th>
       <th><button type="button" className="th-sort" onClick={()=>toggleSort('status')}>Status <ArrowUpDown size={12}/></button></th>
       <th>Assignee</th>
       <th><button type="button" className="th-sort" onClick={()=>toggleSort('progress')}>Progress <ArrowUpDown size={12}/></button></th>
       <th>Timer</th>
       <th><button type="button" className="th-sort" onClick={()=>toggleSort('due_date')}>Due Date <ArrowUpDown size={12}/></button></th>
       <th style={{textAlign:'right'}}>Actions</th>
      </tr>
     </thead>
     <tbody>
      {list.map((t,idx)=>{
       const firstAssignee=t.task_assignees?.[0]?.profiles?.full_name
       const extra=(t.task_assignees?.length||0)-1
       const overdue=isOverdue(t)
       return <tr key={t.id} onClick={()=>nav(`/tasks/${t.id}`)} tabIndex={0} onKeyDown={e=>e.key==='Enter'&&nav(`/tasks/${t.id}`)} className="click-row">
        <td className="td-sn">{idx+1}</td>
        <td><strong>{t.title}</strong><small>{t.task_no}{isSelfTaskFor(t,profile?.id)?' · Self':''} · {t.projects?.name||'General'}</small></td>
        <td><Badge value={t.priority}/></td>
        <td><Badge value={overdue?'Overdue':t.status}/></td>
        <td>{firstAssignee?<span className="assignee-chip" title={taskAssigneeText(t)}><b className="assignee-chip-dot">{taskInitial(firstAssignee)}</b><span>{firstAssignee}{extra>0?` +${extra}`:''}</span></span>:<span className="muted" style={{fontSize:12}}>—</span>}</td>
        <td><div className="progress-inline"><span><i style={{width:`${t.progress}%`}}/></span><small>{t.progress}%</small></div></td>
        <td>{renderInlineTimer(t)}</td>
        <td className={overdue?'due-overdue':''}>{dateLabel(t.due_date)}</td>
        <td onClick={e=>e.stopPropagation()}>
         <div className="tbl-actions">
          <button type="button" className="tbl-icon-btn" title="Quick Preview" aria-label={`Preview ${t.title}`} onClick={()=>setPreview({task:t,focus:'overview'})}><Eye size={15}/></button>
          <button type="button" className="tbl-icon-btn" title="Open Full Task" aria-label={`Open ${t.title}`} onClick={()=>nav(`/tasks/${t.id}`)}><ChevronRight size={16}/></button>
         </div>
        </td>
       </tr>
      })}
     </tbody>
    </table>
   </div>
  ):(
   <div className="task-card-grid">
    {list.map(t=>{
     const overdue=isOverdue(t)
     const running=timers.some(z=>z.task_id===t.id&&z.state==='running')
     const paused=!running&&timers.some(z=>z.task_id===t.id&&z.state==='paused')
     const assignCount=t.task_assignees?.length||0
     const flagCls=`it-flag-${(t.priority||'normal').toLowerCase()}`
     const cardLabels=parseTaskLabels(t.labels_json)
     const coverIsImg=Boolean(t.cover_value&&/^https?:|^\/api\//.test(t.cover_value))
     return <div className={`task-card-pro tcard-ultra ${taskToneClass(t)}`} key={t.id}>
      {t.cover_value&&(coverIsImg?<img src={t.cover_value} alt="cover" loading="lazy" decoding="async" className="tcard-cover-img"/>:<div className="tcard-cover-strip" style={{background:t.cover_value}}/>)}
      <div className="task-card-pro-head">
       <div style={{display:'flex',alignItems:'center',gap:8,minWidth:0}}>
        <span className="task-mini-icon"><ListTodo size={16}/></span>
        <span className="task-no-chip">{t.task_no}</span>
        {isSelfTaskFor(t,profile?.id)?<span className="tcard-self-chip">Self</span>:null}
       </div>
       <Badge value={t.priority}/>
      </div>
      <button type="button" className="task-card-pro-title" onClick={()=>setTrelloTaskId(t.id)} title="Open Trello-style Split View">{t.title}</button>
      {cardLabels.length>0&&<div className="tcard-custom-labels">{cardLabels.map(l=><span key={l.name} className="tcard-lbl-chip" style={{background:l.color}}>{l.name}</span>)}</div>}
      <div className="icon-dock" aria-label="Click an icon to preview details or View for split modal">
       <button type="button" className="itile it-project" title="Project" aria-label="View project" onClick={()=>setPreview({task:t,focus:'project'})}><FolderKanban size={16}/><span>Project</span></button>
       <button type="button" className="itile it-team" title="Team / Assignees" aria-label="View assignees" onClick={()=>setPreview({task:t,focus:'assignee'})}><UserRound size={16}/><span>Team</span>{assignCount>0&&<b className="itile-pip">{assignCount}</b>}</button>
       <button type="button" className={`itile it-due ${overdue?'overdue':''}`} title="Due Date" aria-label="View due date" onClick={()=>setPreview({task:t,focus:'due'})}><CalendarClock size={16}/><span>Due</span>{overdue&&<b className="itile-pip pip-rose">!</b>}</button>
       <button type="button" className={`itile it-time ${running?'running':paused?'paused':''}`} title="Time & Timer" aria-label="View time" onClick={()=>setPreview({task:t,focus:'time'})}><Timer size={16}/><span>Time</span>{running?<b className="itile-pip pip-green">●</b>:paused?<b className="itile-pip pip-amber">||</b>:null}</button>
       <button type="button" className={`itile it-notes ${t.description?'':'is-empty'}`} title="Description / Notes" aria-label="View description" onClick={()=>setPreview({task:t,focus:'desc'})}><FileText size={16}/><span>Notes</span></button>
       <button type="button" className={`itile ${flagCls}`} title="Priority & Status" aria-label="View priority" onClick={()=>setPreview({task:t,focus:'priority'})}><Flag size={16}/><span>Flag</span></button>
       <button type="button" className="itile it-view" title="Open Trello Split View" aria-label="Open split view" onClick={()=>setTrelloTaskId(t.id)}><Eye size={16}/><span>View</span></button>
      </div>
      <div className="task-card-pro-foot">
       <Badge value={overdue?'Overdue':t.status}/>
       {renderInlineTimer(t)}
       <div className="progress-inline" style={{minWidth:72}}><span><i style={{width:`${t.progress}%`}}/></span><small>{t.progress}%</small></div>
      </div>
     </div>
    })}
   </div>
  )}
  <div className="table-bottom">Showing {list.length} of {tasks.length} tasks <span>Up to 300 recent records loaded · server/D1 scoped</span></div>
 </Card>

 <Surface
  open={Boolean(preview)}
  onOpenChange={v=>{if(!v)setPreview(null)}}
  size={preview?.focus==='overview'?'form':'compact'}
  title={preview&&focusMeta?(preview.focus==='overview'?`${preview.task.task_no} · ${preview.task.title}`:`${focusMeta.label} · ${preview.task.task_no}`):'Task Details'}
  description={preview?(preview.focus==='overview'?`Status: ${isOverdue(preview.task)?'Overdue':preview.task.status} · Priority: ${preview.task.priority}`:preview.task.title):undefined}
  footer={preview?<><Btn variant="secondary" type="button" onClick={()=>setPreview(null)}><X size={15}/> Close</Btn><Btn variant="secondary" type="button" onClick={()=>{const id=preview.task.id;setPreview(null);setTrelloTaskId(id)}}>Split View</Btn>{preview.focus==='project'&&preview.task.project_id?<Btn type="button" onClick={()=>{const pid=preview.task.project_id!;setPreview(null);nav(`/projects/${pid}`)}}>Open Project <ChevronRight size={15}/></Btn>:null}<Btn type="button" onClick={()=>{const id=preview.task.id;setPreview(null);nav(`/tasks/${id}`)}}>Open Task <ChevronRight size={15}/></Btn></>:undefined}
 >
  {preview&&preview.focus==='project'&&(
   <div className="qv-grid" style={{gridTemplateColumns:'1fr'}}>
    <div className="qv-cell"><small><FolderKanban size={13}/> Project Name</small><b>{preview.task.projects?.name||'General / No project linked'}</b></div>
    <div className="qv-cell"><small><ListTodo size={13}/> Task</small><b>{preview.task.task_no} · {preview.task.title}</b></div>
   </div>
  )}
  {preview&&preview.focus==='assignee'&&(
   <div className="form-stack">
    {(preview.task.task_assignees||[]).length?(preview.task.task_assignees||[]).map(a=>(
     <div key={a.user_id} className="qv-cell" style={{display:'flex',alignItems:'center',justifyContent:'space-between',gap:12}}>
      <span className="assignee-chip"><b className="assignee-chip-dot">{taskInitial(a.profiles?.full_name)}</b><span style={{fontSize:14,fontWeight:600,color:'var(--ds-text)'}}>{a.profiles?.full_name||'Team member'}</span></span>
      <div className="progress-inline" style={{minWidth:96}}><span><i style={{width:`${a.progress||0}%`}}/></span><small>{a.progress||0}%</small></div>
     </div>
    )):<div className="qv-desc">No staff assigned to this task yet.</div>}
   </div>
  )}
  {preview&&preview.focus==='due'&&(
   <div className="qv-grid">
    <div className="qv-cell"><small><CalendarClock size={13}/> Start Date</small><b>{preview.task.start_date?dateLabel(preview.task.start_date):'Not set'}</b></div>
    <div className="qv-cell"><small><CalendarClock size={13}/> Due Date</small><b className={isOverdue(preview.task)?'due-overdue':''}>{dateLabel(preview.task.due_date)}</b></div>
    <div className="qv-cell"><small><Clock3 size={13}/> Due Time</small><b>{preview.task.due_time||'End of day'}</b></div>
    <div className="qv-cell"><small><Flag size={13}/> Deadline Status</small><b><Badge value={isOverdue(preview.task)?'Overdue':preview.task.status==='Completed'?'Completed':'On Track'}/></b></div>
   </div>
  )}
  {preview&&preview.focus==='time'&&(
   <div>
    <TaskClockStrip task={preview.task} timers={timers} compact/>
    <div className="qv-grid" style={{marginBottom:0}}>
     <div className="qv-cell"><small><Timer size={13}/> Estimated</small><b>{preview.task.estimated_minutes||0} min</b></div>
     <div className="qv-cell"><small><Clock3 size={13}/> Logged Active</small><b>{compactTime(previewSecs)}</b></div>
    </div>
   </div>
  )}
  {preview&&preview.focus==='desc'&&(
   <div className="qv-desc">{preview.task.description||'No description has been added for this task yet.'}</div>
  )}
  {preview&&preview.focus==='priority'&&(
   <div className="qv-grid" style={{gridTemplateColumns:'1fr 1fr'}}>
    <div className="qv-cell"><small><Flag size={13}/> Priority</small><b><Badge value={preview.task.priority}/></b></div>
    <div className="qv-cell"><small><CheckCircle2 size={13}/> Status</small><b><Badge value={isOverdue(preview.task)?'Overdue':preview.task.status}/></b></div>
    <div className="qv-cell" style={{gridColumn:'1 / -1'}}><small>Overall Progress</small><div className="progress-inline" style={{marginTop:6}}><span><i style={{width:`${preview.task.progress}%`}}/></span><small>{preview.task.progress}%</small></div></div>
   </div>
  )}
  {preview&&preview.focus==='overview'&&focusMeta&&(
   <div>
    <TaskClockStrip task={preview.task} timers={timers} compact/>
    <div className="qv-grid">
     <div className="qv-cell"><small><FolderKanban size={13}/> Project</small><b>{preview.task.projects?.name||'General'}</b></div>
     <div className="qv-cell"><small><UserRound size={13}/> Assignee(s)</small><b>{taskAssigneeText(preview.task)}</b></div>
     <div className="qv-cell"><small><CalendarClock size={13}/> Due Date</small><b className={isOverdue(preview.task)?'due-overdue':''}>{dateLabel(preview.task.due_date)}{preview.task.due_time?` · ${preview.task.due_time}`:''}</b></div>
     <div className="qv-cell"><small><Timer size={13}/> Estimate / Logged</small><b>{preview.task.estimated_minutes||0} min · {compactTime(previewSecs)}</b></div>
     <div className="qv-cell"><small><Flag size={13}/> Priority</small><b><Badge value={preview.task.priority}/></b></div>
     <div className="qv-cell"><small><CheckCircle2 size={13}/> Progress</small><b>{preview.task.progress}%</b></div>
    </div>
    {preview.task.description&&<div className="qv-desc">{preview.task.description}</div>}
   </div>
  )}
 </Surface>

 <TrelloTaskModal task={trelloTask} timers={timers} now={now} orgLabels={orgLabels} isWatching={Boolean(trelloTask&&watchedSet.has(trelloTask.id))} onClose={()=>setTrelloTaskId(null)} onToggleTimer={(e,t)=>void toggleTaskTimer(e,t)}/>
 <Surface open={tplOpen} onOpenChange={setTplOpen} size="compact" title="Task & Checklist Templates" description="Create a new task with checklists in 1 click (great for Caregiver, Silai, Parlour batches).">
  {templates.length?<div className="form-stack">{templates.map(tpl=><div key={tpl.id} className="qv-cell" style={{display:'flex',justifyContent:'space-between',alignItems:'center',gap:10}}><div><b style={{display:'block'}}>{tpl.name}</b><small>{tpl.priority} · {tpl.estimated_minutes}m</small></div><Btn onClick={()=>void useTemplate(tpl)}>Use</Btn></div>)}</div>:<Empty title="No templates saved yet" description="Open any task in Split View → ••• menu → Save as Template."/>}
 </Surface>
 <TaskForm open={createOpen} onClose={()=>setCreateOpen(false)}/>
 </div>
}
export function TaskForm({open,onClose}:{open:boolean,onClose:()=>void}){const [params]=useSearchParams(),query=useQueryClient(),{data:users=[]}=useProfiles(),{data:projects=[]}=useProjects(),{profile}=useAuth(),{unitId,units}=useUnit(),[form,setForm]=useState(defaultTask),[busy,setBusy]=useState(false),[aiText,setAiText]=useState(''),[aiBusy,setAiBusy]=useState(false),[dirty,setDirty]=useState(false),[requestId,setRequestId]=useState(()=>crypto.randomUUID())
 useEffect(()=>{if(open){setForm({...defaultTask(),unit_id:params.get('unit')||unitId||units[0]?.id||'',project_id:params.get('project')||'',title:params.get('title')||'',description:params.get('desc')||'',assignees:profile?.role==='staff'&&profile.id?[profile.id]:[]});setAiText('');setDirty(Boolean(params.get('title')));setRequestId(crypto.randomUUID())}},[open])
 async function aiFill(){if(!aiText.trim()||aiBusy)return;setAiBusy(true);try{const r=await api<{task:{title?:string;description?:string;priority?:string;due_date?:string;estimated_minutes?:number}}>('ai_parse_task',{text:aiText});const t=r.task||{};setForm(x=>({...x,title:t.title||x.title,description:t.description||x.description,priority:t.priority||x.priority,due_date:t.due_date||x.due_date,estimated_minutes:Number(t.estimated_minutes)||x.estimated_minutes}));setDirty(true);toast.success('AI filled task details — review before saving')}catch(e){toast.error((e as Error).message)}finally{setAiBusy(false)}}
 function close(){if(busy)return;if(dirty&&!window.confirm('Discard unsaved task details?'))return;onClose()}
 function change(k:keyof ReturnType<typeof defaultTask>,v:string|string[]){setForm(x=>({...x,[k]:v}));setDirty(true)}
 async function submit(e:React.FormEvent){e.preventDefault();if(busy)return;setBusy(true);try{await api('create_task',{...form,unit_id:form.unit_id||unitId,assignees:form.assignees,client_request_id:requestId});toast.success('Task created successfully');setDirty(false);query.invalidateQueries({queryKey:keys.tasks});query.invalidateQueries({queryKey:keys.notifications});onClose()}catch(e){toast.error((e as Error).message)}finally{setBusy(false)}}
 return <Surface open={open} onOpenChange={v=>{if(!v)close()}} title={profile?.role==='staff'?'Add My Self Task':'Create New Task'} description={profile?.role==='staff'?'Plan, schedule & track your own work. Visible to your Admin/Manager for transparency.':'Assign responsibilities and set clear deadlines.'} footer={<><Btn variant="secondary" type="button" onClick={close}>Cancel</Btn><Btn form="create-task" type="submit" disabled={busy} loading={busy}><Plus size={16}/> {profile?.role==='staff'?'Save My Task':'Create Task'}</Btn></>}><div className="add-user-method" style={{marginBottom:14,flexWrap:'wrap'}}><div style={{flex:1,minWidth:200}}><b>Gemini AI Smart Fill</b><small>Write in Nepali, Romanized or English to auto-fill</small><div style={{display:'flex',gap:8,marginTop:8}}><TextInput placeholder="e.g. bholi samma website update garne high priority" value={aiText} onChange={e=>setAiText(e.target.value)}/><Btn type="button" variant="secondary" loading={aiBusy} onClick={()=>void aiFill()}>Fill</Btn></div></div></div><form id="create-task" className="form-stack" onSubmit={submit}><Field label="Business Unit *"><Select required value={form.unit_id||unitId} onChange={e=>setForm(x=>({...x,unit_id:e.target.value,project_id:'',assignees:profile?.role==='staff'&&profile.id?[profile.id]:[]}))}><option value="">Select business unit</option>{units.map(u=><option value={u.id} key={u.id}>{u.name}</option>)}</Select></Field><Field label="Task title *"><TextInput required autoComplete="off" minLength={3} maxLength={220} placeholder="e.g. Prepare monthly training report" value={form.title} onChange={e=>change('title',e.target.value)}/></Field><Field label="Description"><TextArea rows={4} placeholder="What needs to be done? Add details and expected outcomes…" value={form.description} onChange={e=>change('description',e.target.value)}/></Field><div className="form-grid"><Field label="Project"><Select value={form.project_id} onChange={e=>change('project_id',e.target.value)}><option value="">General / No project</option>{projects.filter(p=>p.status==='Active'&&p.unit_id===(form.unit_id||unitId)).map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</Select></Field><Field label="Priority"><Select value={form.priority} onChange={e=>change('priority',e.target.value)}>{priorities.map(p=><option key={p}>{p}</option>)}</Select></Field><Field label="Start date"><TextInput type="date" value={form.start_date} onChange={e=>change('start_date',e.target.value)}/></Field><Field label="Due date"><TextInput type="date" min={form.start_date||undefined} value={form.due_date} onChange={e=>change('due_date',e.target.value)}/></Field><Field label="Estimated time (minutes)"><TextInput type="number" min={0} max={100000} value={form.estimated_minutes} onChange={e=>setForm(x=>({...x,estimated_minutes:Number(e.target.value)}))}/></Field><Field label="Due time"><TextInput type="time" value={form.due_time} onChange={e=>change('due_time',e.target.value)}/></Field><Field label="Supervisor"><Select value={form.supervisor_id||profile?.id||''} onChange={e=>change('supervisor_id',e.target.value)}><option value={profile?.id}>Myself</option>{users.filter(u=>u.role!=='staff'&&u.id!==profile?.id&&u.unit_memberships?.some(m=>m.unit_id===(form.unit_id||unitId))).map(u=><option key={u.id} value={u.id}>{u.full_name}</option>)}</Select></Field></div>{profile?.role==='staff'?<div className="qv-cell" style={{background:'var(--ds-success-bg)',borderColor:'var(--ds-success-bd)'}}><small style={{color:'var(--ds-success-fg)'}}>Self Task Assignment</small><b>Assigned to you ({profile.full_name}) — you can start timer & mark it completed directly.</b></div>:<Field label="Assign to Staff *" hint="Select one or multiple active team members."><div className="checkbox-list">{users.filter(u=>u.status==='Active'&&u.unit_memberships?.some(m=>m.unit_id===(form.unit_id||unitId)&&m.status==='Active')&&(profile?.role==='admin'||u.manager_id===profile?.id||u.id===profile?.id)).map(u=><label className="check-member" key={u.id}><input type="checkbox" checked={form.assignees.includes(u.id)} onChange={e=>change('assignees',e.target.checked?[...form.assignees,u.id]:form.assignees.filter(i=>i!==u.id))}/><span><strong>{u.full_name}</strong><small>{u.designation||u.role}</small></span></label>)}{users.length===0&&<p className="muted">Add active staff users before creating tasks.</p>}</div></Field>}</form></Surface>
}
export function TaskDetails(){const{id=''}=useParams(),nav=useNavigate(),query=useQueryClient(),{profile}=useAuth(),{data:tasks=[],isLoading}=useTasks(),task=tasks.find(t=>t.id===id),[tab,setTab]=useState<'activity'|'notes'|'followups'|'checklist'|'evidence'>('activity'),[busy,setBusy]=useState(false),[note,setNote]=useState(''),[checkLabel,setCheckLabel]=useState(''),[evidenceLabel,setEvidenceLabel]=useState(''),[evidenceUrl,setEvidenceUrl]=useState(''),[visibility,setVisibility]=useState('Team'),[progress,setProgress]=useState(0),[followOpen,setFollowOpen]=useState(false),[editOpen,setEditOpen]=useState(false),[assignOpen,setAssignOpen]=useState(false),[reviewOpen,setReviewOpen]=useState(false),[decision,setDecision]=useState('Approved'),[remarks,setRemarks]=useState(''),[follow,setFollow]=useState({followup_at:'',method:'Call',remarks:''})
 const{data:users=[]}=useProfiles()
 const{data:allTimers=[]}=useTimers()
 const[edit,setEdit]=useState({title:'',description:'',priority:'Normal',due_date:'',start_date:''}),[assignedIds,setAssignedIds]=useState<string[]>([])
 const{data:timeline=[]}=useQuery({queryKey:['timeline',id],queryFn:async()=>{const{data,error}=await supabase.from('task_timeline').select('*').eq('task_id',id).order('created_at',{ascending:false}).limit(100);if(error)throw error;return(data||[]) as Timeline[]},enabled:!!id})
 const{data:checklist=[]}=useQuery({queryKey:['task-checklist',id],enabled:!!id,queryFn:async()=>{const{data,error}=await supabase.from('task_checklist').select('*').eq('task_id',id).order('sort_order');if(error)throw error;return data||[]}})
 const{data:evidence=[]}=useQuery({queryKey:['task-evidence',id],enabled:!!id,queryFn:async()=>{const{data,error}=await supabase.from('task_evidence').select('*').eq('task_id',id).order('created_at',{ascending:false});if(error)throw error;return data||[]}})
 const{data:notes=[]}=useQuery({queryKey:['notes',id],queryFn:async()=>{const{data,error}=await supabase.from('task_notes').select('*').eq('task_id',id).order('created_at',{ascending:false});if(error)throw error;return(data||[]) as TaskNote[]},enabled:!!id})
 const{data:followups=[]}=useQuery({queryKey:['task-followups',id],queryFn:async()=>{const{data,error}=await supabase.from('task_followups').select('*').eq('task_id',id).order('followup_at');if(error)throw error;return(data||[]) as Followup[]},enabled:!!id})
 useEffect(()=>{if(task){setProgress(task.task_assignees?.find(a=>a.user_id===profile?.id)?.progress??task.progress);setEdit({title:task.title,description:task.description||'',priority:task.priority,due_date:task.due_date||'',start_date:task.start_date||''});setAssignedIds(task.task_assignees?.map(a=>a.user_id)||[])}},[task,profile?.id])
 async function act(action:string,payload:Record<string,unknown>={}):Promise<boolean>{if(busy)return false;setBusy(true);try{await api(action,{task_id:id,...payload});toast.success('Saved successfully');await Promise.all([query.invalidateQueries({queryKey:keys.tasks}),query.invalidateQueries({queryKey:['timeline',id]}),query.invalidateQueries({queryKey:['notes',id]}),query.invalidateQueries({queryKey:['task-followups',id]}),query.invalidateQueries({queryKey:['task-checklist',id]}),query.invalidateQueries({queryKey:['task-evidence',id]}),query.invalidateQueries({queryKey:timerKeys.all})]);return true}catch(e){toast.error((e as Error).message);return false}finally{setBusy(false)}}
 if(isLoading)return <Loader/>
 if(!task)return <Card><Empty title="Task not found" description="You may not have access to this task." action={<Btn onClick={()=>nav('/tasks')}>Back to tasks</Btn>}/></Card>
 const canManage=profile?.role!=='staff'
 const isOwnSelfTask=profile?.role==='staff'&&isSelfTaskFor(task,profile?.id)
 return <div className="fade-in"><button className="back-link" onClick={()=>nav('/tasks')}><ArrowLeft size={17}/> All Tasks</button><div className="detail-header"><div><div className="detail-eyebrow"><span>{task.task_no}</span>{isOwnSelfTask?<Badge value="Approved">Self Task</Badge>:null}<Badge value={task.priority}/><Badge value={isOverdue(task)?'Overdue':task.status}/></div><h1>{task.title}</h1><p>{task.description||'No description has been added yet.'}</p></div><div className="detail-actions">{profile?.role!=='staff'&&task.status!=='Completed'&&task.status!=='Cancelled'&&<><Btn variant="secondary" onClick={()=>setEditOpen(true)}>Edit Task</Btn><Btn variant="secondary" onClick={()=>setAssignOpen(true)}><UserPlus size={16}/>Assignees</Btn></>}{isOwnSelfTask&&!['Completed','Cancelled'].includes(task.status)?<Btn loading={busy} onClick={()=>void act('change_status',{status:'Completed'})}><CheckCircle2 size={16}/> Mark Complete</Btn>:null}{task.status==='Review'&&canManage?<Btn onClick={()=>setReviewOpen(true)}><CheckCircle2 size={16}/> Review</Btn>:null}{task.status!=='Completed'&&task.status!=='Cancelled'&&task.status!=='Review'?<Btn variant="secondary" onClick={()=>setFollowOpen(true)}><CalendarClock size={16}/> Follow-up</Btn>:null}</div></div>
 <div className="detail-grid"><div className="detail-main"><TimerPanel taskId={id} assignees={task.task_assignees||[]} isManager={canManage} estimatedMinutes={task.estimated_minutes||0}/><Card className="detail-section"><div className="section-title"><h3>Progress & workflow</h3><Badge value={task.status}/></div><div className="detail-progress-head"><strong>{task.progress}%</strong><span>Overall completion</span></div><div className="big-progress"><i style={{width:`${task.progress}%`}}/></div>{!['Completed','Cancelled','Review'].includes(task.status)?<div className="task-progress-actions"><Field label="My progress"><Select value={progress} onChange={e=>setProgress(Number(e.target.value))}>{[0,10,25,50,75,90,100].map(n=><option key={n} value={n}>{n}%</option>)}</Select></Field><Btn loading={busy} onClick={()=>void act('update_progress',{progress})}>Update Progress</Btn></div>:null}
 <div className="status-actions">{task.status==='Assigned'&&<span className="v3-helper"><Timer size={15}/> {isOwnSelfTask?'Self Task: Start Work above, or press Mark Complete when done.':'Admin Clock is already running. Assigned staff can press Start Work above.'}</span>}{task.status==='In Progress'&&!isOwnSelfTask&&<Btn variant="primary" onClick={()=>void act('change_status',{status:'Review'})}><Send size={16}/> Send for review</Btn>}{task.status==='In Progress'&&isOwnSelfTask&&<Btn variant="primary" onClick={()=>void act('change_status',{status:'Completed'})}><CheckCircle2 size={16}/> Mark Complete</Btn>}{task.status==='In Progress'&&<Btn variant="secondary" onClick={()=>void act('change_status',{status:'Waiting'})}><Clock3 size={16}/> Set waiting</Btn>}{task.status==='Waiting'&&<Btn variant="secondary" onClick={()=>void act('change_status',{status:'In Progress'})}>Resume</Btn>}{task.status==='Completed'&&canManage&&<Btn variant="secondary" onClick={()=>void act('change_status',{status:'In Progress'})}><RotateCcw size={16}/> Reopen</Btn>}</div></Card>
 <Card className="detail-section"><div className="tabs" role="tablist">{(['activity','notes','followups','checklist','evidence'] as const).map(x=><button role="tab" aria-selected={tab===x} className={tab===x?'active':''} key={x} onClick={()=>setTab(x)}>{x==='activity'?'Timeline':x==='notes'?'Notes':x==='followups'?'Follow-ups':x==='checklist'?'Checklist':'Evidence'}</button>)}</div>{tab==='activity'||tab==='notes'?<TaskActivity taskId={id} defaultFilter={tab==='notes'?'Notes':'All'}/>:tab==='followups'?(followups.length?<div className="followup-list">{followups.map(f=><div key={f.id} className="followup-entry"><CalendarClock size={19}/><div><b>{when(f.followup_at)}</b><p>{f.remarks||'No remarks'}</p><small>{f.method}</small></div></div>)}</div>:<Empty title="No follow-ups scheduled" action={<Btn onClick={()=>setFollowOpen(true)}>Add Follow-up</Btn>}/>):tab==='checklist'?<div className="form-stack"><form className="list-toolbar" onSubmit={e=>{e.preventDefault();void act('add_checklist',{label:checkLabel}).then(ok=>{if(ok)setCheckLabel('')})}}><TextInput required minLength={2} placeholder="New checklist item" value={checkLabel} onChange={e=>setCheckLabel(e.target.value)}/><Btn type="submit" loading={busy}><Plus size={16}/>Add</Btn></form>{checklist.map(item=><label className="check-member" key={item.id}><input type="checkbox" checked={item.is_done} onChange={e=>void act('toggle_checklist',{item_id:item.id,is_done:e.target.checked})}/><span><strong>{item.label}</strong><small>{item.is_done?'Completed':'Pending'}</small></span></label>)}</div>:<div className="form-stack"><form className="form-stack" onSubmit={e=>{e.preventDefault();void act('add_evidence',{label:evidenceLabel,url:evidenceUrl}).then(ok=>{if(ok){setEvidenceLabel('');setEvidenceUrl('')}})}}><Field label="Evidence description"><TextInput required placeholder="Photo, document, Facebook post, report" value={evidenceLabel} onChange={e=>setEvidenceLabel(e.target.value)}/></Field><Field label="Secure HTTPS link or uploaded file"><TextInput type="text" required placeholder="https://... or upload below" value={evidenceUrl} onChange={e=>setEvidenceUrl(e.target.value)}/></Field><div className="action-grid"><Btn type="submit" loading={busy}>Attach Link</Btn><label className="btn btn-secondary" style={{cursor:'pointer'}}>Upload File (R2)<input type="file" hidden accept=".pdf,.png,.jpg,.jpeg,.webp,.doc,.docx,.xls,.xlsx,.txt,.csv" onChange={async e=>{const f=e.target.files?.[0];e.target.value='';if(!f)return;try{const up=await uploadEvidenceFile(f);await act('add_evidence',{label:evidenceLabel.trim()||up.name,url:up.url});setEvidenceLabel('');setEvidenceUrl('')}catch(err){toast.error((err as Error).message)}}}/></label></div></form>{evidence.map(ev=><div className="unit-member-row" key={ev.id}><div><strong>{ev.label}</strong><small>{ev.kind||'Link'} · {when(ev.created_at)}</small></div><a href={ev.url} rel="noopener noreferrer" target="_blank">Open ↗</a></div>)}</div>}</Card></div>
 <aside className="detail-aside"><Card className="detail-section"><h3 className="side-heading">Task Details</h3><div className="info-pair"><span><Flag size={16}/> Priority</span><Badge value={task.priority}/></div><div className="info-pair"><span><CalendarClock size={16}/> Due date</span><b>{dateLabel(task.due_date)}</b></div><div className="info-pair"><span><Clock3 size={16}/> Created</span><b>{dateLabel(task.created_at)}</b></div><div className="info-pair"><span><ListTodo size={16}/> Project</span><b>{task.projects?.name||'General'}</b></div><div className="line-divider"/><h3 className="side-heading">Assigned members</h3>{task.task_assignees?.length?task.task_assignees.map(a=><div className="assignee-line" key={a.user_id}><span className="assignee-avatar"><UserRound size={16}/></span><div><b>{a.profiles?.full_name||'Team member'}</b><small>Progress: {a.progress}%</small></div></div>):<p className="muted">No assignees.</p>}</Card><Card className="help-card"><AlertTriangle size={18}/><p>All significant changes are recorded in the task timeline for accountability.</p></Card></aside></div>
 <Surface title="Edit Task" open={editOpen} onOpenChange={setEditOpen} footer={<><Btn variant="secondary" onClick={()=>setEditOpen(false)}>Cancel</Btn><Btn loading={busy} onClick={()=>void act('update_task',edit).then(ok=>{if(ok)setEditOpen(false)})}>Save Changes</Btn></>}><div className="form-stack"><Field label="Title"><TextInput required value={edit.title} onChange={e=>setEdit({...edit,title:e.target.value})}/></Field><Field label="Description"><TextArea rows={4} value={edit.description} onChange={e=>setEdit({...edit,description:e.target.value})}/></Field><div className="form-grid"><Field label="Priority"><Select value={edit.priority} onChange={e=>setEdit({...edit,priority:e.target.value})}>{priorities.map(s=><option key={s}>{s}</option>)}</Select></Field><Field label="Start Date"><TextInput type="date" value={edit.start_date} onChange={e=>setEdit({...edit,start_date:e.target.value})}/></Field><Field label="Due Date"><TextInput type="date" value={edit.due_date} onChange={e=>setEdit({...edit,due_date:e.target.value})}/></Field></div></div></Surface>
 <Surface size="compact" title="Manage Assignees" open={assignOpen} onOpenChange={setAssignOpen} footer={<><Btn variant="secondary" onClick={()=>setAssignOpen(false)}>Cancel</Btn><Btn loading={busy} onClick={()=>void act('assign_task',{assignees:assignedIds}).then(ok=>{if(ok)setAssignOpen(false)})}>Save Assignees</Btn></>}><div className="checkbox-list">{users.filter(u=>u.status==='Active'&&u.unit_memberships?.some(m=>m.unit_id===task.unit_id&&m.status==='Active')&&(profile?.role==='admin'||u.manager_id===profile?.id||u.id===profile?.id)).map(u=><label className="check-member" key={u.id}><input type="checkbox" checked={assignedIds.includes(u.id)} onChange={e=>setAssignedIds(ids=>e.target.checked?[...ids,u.id]:ids.filter(x=>x!==u.id))}/><span><strong>{u.full_name}</strong><small>{u.designation||u.role}</small></span></label>)}</div></Surface>
 <Surface size="compact" title="Schedule Follow-up" open={followOpen} onOpenChange={setFollowOpen} footer={<><Btn variant="secondary" onClick={()=>setFollowOpen(false)}>Cancel</Btn><Btn loading={busy} onClick={()=>{void act('add_followup',{...follow,followup_at:follow.followup_at?new Date(follow.followup_at).toISOString():''}).then(ok=>{if(ok)setFollowOpen(false)})}}>Save Follow-up</Btn></>}><div className="form-stack"><Field label="Date & Time"><TextInput type="datetime-local" value={follow.followup_at} onChange={e=>setFollow({...follow,followup_at:e.target.value})}/></Field><Field label="Method"><Select value={follow.method} onChange={e=>setFollow({...follow,method:e.target.value})}>{['Call','Meeting','Email','WhatsApp','Other'].map(x=><option key={x}>{x}</option>)}</Select></Field><Field label="Remarks"><TextArea rows={3} value={follow.remarks} onChange={e=>setFollow({...follow,remarks:e.target.value})}/></Field></div></Surface>
 <Surface size="compact" title="Review Task" open={reviewOpen} onOpenChange={setReviewOpen} footer={<><Btn variant="secondary" onClick={()=>setReviewOpen(false)}>Cancel</Btn><Btn loading={busy} onClick={()=>{void act('review_task',{decision,remarks}).then(ok=>{if(ok)setReviewOpen(false)})}}>Submit Decision</Btn></>}><div className="form-stack"><Field label="Decision"><Select value={decision} onChange={e=>setDecision(e.target.value)}><option>Approved</option><option>Returned</option></Select></Field><Field label={decision==='Returned'?'Correction reason *':'Review remarks'}><TextArea required={decision==='Returned'} value={remarks} onChange={e=>setRemarks(e.target.value)} rows={4}/></Field></div></Surface></div>
}