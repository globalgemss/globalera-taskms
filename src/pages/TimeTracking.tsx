import {useEffect,useMemo,useState} from 'react'
import {useNavigate} from 'react-router-dom'
import {useAuth} from '../lib/auth'
import {useUnit} from '../lib/units'
import {useI18n} from '../lib/i18n'
import {useTimers,liveSeconds,compactTime,duration} from '../lib/timers'
import {useTasks} from '../lib/data'
import {useTaskClocks,useBreakIntervals,clockSeconds,breakSeconds,exportRowsCsv} from '../lib/work'
import {PageTitle,Card,Badge,Select,SearchInput,Empty,Loader} from '../components/UI'
import {Timer,PlayCircle,PauseCircle,Clock3,CalendarClock,Download,ChevronRight,Grid2x2,Table2} from 'lucide-react'

type ViewMode='table'|'cards'
const TIME_VIEW_KEY='taskms_time_view_v1'
function readTimeView():ViewMode{try{const v=localStorage.getItem(TIME_VIEW_KEY);if(v==='cards'||v==='table')return v}catch{/*ignore*/}return 'table'}

export default function TimeTracking(){
 const {profile}=useAuth(),{unit}=useUnit(),{t:tr}=useI18n(),nav=useNavigate(),{data:timers=[],isLoading,error}=useTimers(),{data:tasks=[]}=useTasks(),{data:clocks=[]}=useTaskClocks(),{data:breaks=[]}=useBreakIntervals()
 const [now,setNow]=useState(Date.now()),[filter,setFilter]=useState('All'),[search,setSearch]=useState('')
 const [view,setViewState]=useState<ViewMode>(()=>readTimeView())
 const setView=(v:ViewMode)=>{setViewState(v);try{localStorage.setItem(TIME_VIEW_KEY,v)}catch{/*ignore*/}}
 useEffect(()=>{const id=setInterval(()=>setNow(Date.now()),1000);return()=>clearInterval(id)},[])

 const list=useMemo(()=>timers.filter(t=>(filter==='All'||t.state===filter)&&[t.tasks?.title,t.tasks?.task_no,t.profiles?.full_name].join(' ').toLowerCase().includes(search.toLowerCase())),[timers,filter,search])
 const running=timers.filter(t=>t.state==='running').length,paused=timers.filter(t=>t.state==='paused').length,seconds=timers.reduce((a,t)=>a+liveSeconds(t,now),0)
 const elapsedTotal=clocks.reduce((n,c)=>n+clockSeconds(c,now),0),breakTotal=breaks.reduce((n,b)=>n+breakSeconds(b,now),0)
 const active=new Set(timers.filter(t=>t.state==='running').map(t=>t.user_id)).size

 function csv(){
  const header=['Task','Staff','Workspace','Timer status','Staff seconds','Break seconds','Admin elapsed seconds','Estimated minutes','Task status']
  const rows=list.map(t=>[t.tasks?.title||'',t.profiles?.full_name||'',unit?.name||'',t.state,liveSeconds(t,now),breaks.filter(b=>b.task_id===t.task_id&&b.user_id===t.user_id).reduce((n,b)=>n+breakSeconds(b,now),0),clockSeconds(clocks.filter(c=>c.task_id===t.task_id).sort((a,b)=>b.cycle-a.cycle)[0],now),t.estimate_minutes||t.tasks?.estimated_minutes||0,t.tasks?.status||''])
  exportRowsCsv('TaskMS_Dual_Timer_Report.csv',header,rows)
 }

 return <div className="fade-in">
  <PageTitle title={tr('page.timeTitle')} description={tr('page.timeDesc')} action={<button className="btn btn-secondary" onClick={csv}><Download size={16}/> Export CSV</button>}/>

  <div className="stats-grid" style={{marginBottom:16}}>
   <Card className="stat-card"><div className="stat-icon stat-icon-4"><Timer size={18}/></div><div className="stat-value">{running}</div><b>Running</b><small>Active now</small></Card>
   <Card className="stat-card"><div className="stat-icon stat-icon-1"><PauseCircle size={18}/></div><div className="stat-value">{paused}</div><b>Paused</b><small>On break</small></Card>
   <Card className="stat-card"><div className="stat-icon stat-icon-2"><PlayCircle size={18}/></div><div className="stat-value">{active}</div><b>Staff Working</b><small>Unique members</small></Card>
   <Card className="stat-card"><div className="stat-icon stat-icon-0"><Clock3 size={18}/></div><div className="stat-value">{compactTime(seconds)}</div><b>Active Logged</b><small>Excludes breaks</small></Card>
   <Card className="stat-card"><div className="stat-icon stat-icon-0"><Clock3 size={18}/></div><div className="stat-value">{compactTime(elapsedTotal)}</div><b>Admin SLA</b><small>Assigned → Done</small></Card>
   <Card className="stat-card"><div className="stat-icon stat-icon-3"><PauseCircle size={18}/></div><div className="stat-value">{compactTime(breakTotal)}</div><b>Break Time</b><small>Recorded pauses</small></Card>
  </div>

  <Card className="list-panel">
   <div className="list-toolbar">
    <SearchInput value={search} onChange={setSearch} placeholder="Search task title, ID or staff…"/>
    <Select aria-label="Filter timer state" className="filter-priority" value={filter} onChange={e=>setFilter(e.target.value)}>
     <option value="All">All timers</option><option value="running">Running</option><option value="paused">Paused</option><option value="stopped">Stopped</option>
    </Select>
    <div className="view-switch" role="tablist" aria-label="Time view mode">
     <button type="button" role="tab" aria-selected={view==='table'} className={view==='table'?'active':''} onClick={()=>setView('table')}><Table2 size={14}/><span>Table</span></button>
     <button type="button" role="tab" aria-selected={view==='cards'} className={view==='cards'?'active':''} onClick={()=>setView('cards')}><Grid2x2 size={14}/><span>Cards</span></button>
    </div>
   </div>

   {isLoading?<Loader/>:error?<div className="error-box">{(error as Error).message}</div>:!list.length?(
    <Empty title="No timers yet" description="Start Work from any assigned task to begin live time tracking."/>
   ):view==='table'?(
    <div className="responsive-table">
     <table>
      <thead><tr><th className="th-sn">SN</th><th>Task / Staff</th><th>Timer</th><th>Logged Work</th><th>Breaks</th><th>Admin SLA</th><th>Estimate</th><th>Status</th><th/></tr></thead>
      <tbody>
       {list.map((t,idx)=>{
        const brk=breaks.filter(b=>b.task_id===t.task_id&&b.user_id===t.user_id).reduce((n,b)=>n+breakSeconds(b,now),0)
        const sla=clockSeconds(clocks.filter(c=>c.task_id===t.task_id).sort((a,b)=>b.cycle-a.cycle)[0],now)
        return <tr key={t.id} className="click-row" onClick={()=>nav(`/tasks/${t.task_id}`)}>
         <td className="td-sn">{idx+1}</td>
         <td><strong>{t.tasks?.title||'Task'}</strong><small>{t.profiles?.full_name||'Staff'} · {t.tasks?.task_no||''}</small></td>
         <td><Badge value={t.state}/></td>
         <td className="mono" style={{fontWeight:600}}>{duration(liveSeconds(t,now))}</td>
         <td className="mono">{duration(brk)}</td>
         <td className="mono">{duration(sla)}</td>
         <td>{t.estimate_minutes||t.tasks?.estimated_minutes||0} min</td>
         <td><Badge value={t.tasks?.status||'Assigned'}/></td>
         <td><ChevronRight size={16}/></td>
        </tr>
       })}
      </tbody>
     </table>
    </div>
   ):(
    <div className="project-grid">
     {list.map(t=>{
      const brk=breaks.filter(b=>b.task_id===t.task_id&&b.user_id===t.user_id).reduce((n,b)=>n+breakSeconds(b,now),0)
      const sla=clockSeconds(clocks.filter(c=>c.task_id===t.task_id).sort((a,b)=>b.cycle-a.cycle)[0],now)
      const tone=t.state==='running'?'proj-tone-done':t.state==='paused'?'proj-tone-hold':'proj-tone-muted'
      return <button key={t.id} type="button" className={`project-card-pro ${tone}`} style={{textAlign:'left',width:'100%',cursor:'pointer'}} onClick={()=>nav(`/tasks/${t.task_id}`)}>
       <div className="task-card-pro-head">
        <span className="proj-folder-mini"><Timer size={16}/></span>
        <span className="task-no-chip">{t.tasks?.task_no||'TASK'}</span>
        <Badge value={t.state}/>
       </div>
       <strong className="task-card-pro-title">{t.tasks?.title||'Task'}</strong>
       <div className="time-card-clock mono">{duration(liveSeconds(t,now))}</div>
       <div className="att-card-meta">
        <span>{t.profiles?.full_name||'Staff'}</span>
        <span>Break: {compactTime(brk)}</span>
        <span>SLA: {compactTime(sla)}</span>
       </div>
       <div className="task-card-pro-foot">
        <small style={{fontSize:12,color:'var(--ds-text-muted)'}}>Est. {t.estimate_minutes||t.tasks?.estimated_minutes||0} min</small>
        <Badge value={t.tasks?.status||'Assigned'}/>
       </div>
      </button>
     })}
    </div>
   )}
   <div className="table-bottom">Showing {list.length} of {timers.length} timers · {tasks.length} tasks loaded</div>
  </Card>
  {profile?.role==='staff'&&<p className="v3-helper" style={{marginTop:12}}><CalendarClock size={15}/> Start Work from Task Details, then Pause/Resume when needed.</p>}
 </div>
}
