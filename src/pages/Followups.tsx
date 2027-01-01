import {useMemo,useState} from 'react'
import {useQueryClient} from '@tanstack/react-query'
import {toast} from 'sonner'
import {api} from '../lib/supabase'
import {keys,useFollowups} from '../lib/data'
import {CalendarClock,Clock3,CheckCircle2,AlertTriangle,Grid2x2,Table2,ChevronRight} from 'lucide-react'
import {useNavigate} from 'react-router-dom'
import {useI18n} from '../lib/i18n'
import {Badge,Btn,Card,Empty,Loader,PageTitle,SearchInput} from '../components/UI'
import {when,todayNP} from '../lib/utils'

type ViewMode='cards'|'table'

export default function Followups(){
 const{data:items=[],isLoading}=useFollowups(),{t}=useI18n()
 const[tab,setTab]=useState('All'),[q,setQ]=useState(''),[view,setView]=useState<ViewMode>('cards')
 const nav=useNavigate(),query=useQueryClient(),[busyId,setBusyId]=useState(''),today=todayNP()
 async function complete(id:string){if(busyId)return;setBusyId(id);try{await api('complete_followup',{followup_id:id});toast.success('Follow-up completed');await query.invalidateQueries({queryKey:keys.followups})}catch(e){toast.error((e as Error).message)}finally{setBusyId('')}}
 const status=(date:string)=>date.slice(0,10)<today?'Overdue':date.slice(0,10)===today?'Today':'Upcoming'
 const filtered=useMemo(()=>items.filter(f=>(tab==='All'||(tab==='Completed'?!!f.completed_at:!f.completed_at&&status(f.followup_at)===tab))&&[f.tasks?.title||'',f.remarks||'',f.method||''].join(' ').toLowerCase().includes(q.toLowerCase())),[items,tab,q,today])
 const todayCount=items.filter(f=>!f.completed_at&&status(f.followup_at)==='Today').length
 const overdueCount=items.filter(f=>!f.completed_at&&status(f.followup_at)==='Overdue').length
 const upcomingCount=items.filter(f=>!f.completed_at&&status(f.followup_at)==='Upcoming').length
 const doneCount=items.filter(f=>!!f.completed_at).length

 return <div className="fade-in">
  <PageTitle title={t('page.followupsTitle')} description={t('page.followupsDesc')}/>
  <div className="task-summary">
   <Card className="kpi-accent-blue"><strong>{todayCount}</strong><span><CalendarClock size={13} style={{verticalAlign:'middle',marginRight:4}}/>Today</span></Card>
   <Card className="kpi-accent-amber"><strong>{overdueCount}</strong><span><AlertTriangle size={13} style={{verticalAlign:'middle',marginRight:4}}/>Overdue</span></Card>
   <Card><strong>{upcomingCount}</strong><span><Clock3 size={13} style={{verticalAlign:'middle',marginRight:4}}/>Upcoming</span></Card>
   <Card className="kpi-accent-green"><strong>{doneCount}</strong><span><CheckCircle2 size={13} style={{verticalAlign:'middle',marginRight:4}}/>Completed</span></Card>
  </div>
  <Card className="list-panel">
   <div className="list-toolbar">
    <SearchInput value={q} onChange={setQ} placeholder="Search task follow-ups…"/>
    <div className="view-switch" role="tablist" aria-label="Follow-up view mode">
     <button type="button" role="tab" aria-selected={view==='cards'} className={view==='cards'?'active':''} onClick={()=>setView('cards')}><Grid2x2 size={14}/><span>{t('ui.cards')}</span></button>
     <button type="button" role="tab" aria-selected={view==='table'} className={view==='table'?'active':''} onClick={()=>setView('table')}><Table2 size={14}/><span>{t('ui.table')}</span></button>
    </div>
   </div>
   <div className="filter-tabs">{['All','Today','Overdue','Upcoming','Completed'].map(x=><button key={x} type="button" className={x===tab?'active':''} onClick={()=>setTab(x)}>{x}</button>)}</div>
   {isLoading?<Loader/>:!filtered.length?<Empty title="No follow-ups match" description="Follow-ups can be scheduled from any task page."/>:view==='cards'?(
    <div className="project-grid">
     {filtered.map(f=>{
      const st=f.completed_at?'Completed':status(f.followup_at)
      const tone=st==='Completed'?'proj-tone-done':st==='Overdue'?'task-tone-overdue':st==='Today'?'proj-tone-active':'proj-tone-muted'
      return <div className={`project-card-pro ${tone}`} key={f.id}>
       <div className="task-card-pro-head">
        <span className="proj-folder-mini"><CalendarClock size={16}/></span>
        <span className="task-no-chip">{f.method}</span>
        <Badge value={st}/>
       </div>
       <button type="button" className="task-card-pro-title" onClick={()=>nav(`/tasks/${f.task_id}`)}>{f.tasks?.title||'Task follow-up'}</button>
       <p style={{margin:0,fontSize:12,color:'var(--ds-text-muted)',lineHeight:1.5,minHeight:34}}>{f.remarks||'No remarks added'}</p>
       <div className="task-card-pro-foot">
        <small style={{fontSize:12,color:'var(--ds-text-muted)'}}>{when(f.followup_at)}</small>
        {!f.completed_at?<Btn variant="secondary" disabled={!!busyId} style={{minHeight:30,padding:'0 10px',fontSize:12}} onClick={()=>void complete(f.id)}><CheckCircle2 size={13}/> Done</Btn>:<span className="read-label"><CheckCircle2 size={13}/> Done</span>}
       </div>
      </div>
     })}
    </div>
   ):(
    <div className="responsive-table">
     <table>
      <thead><tr><th className="th-sn">{t('ui.sn')}</th><th>Task / Remarks</th><th>Method</th><th>Scheduled</th><th>{t('ui.status')}</th><th style={{textAlign:'right'}}>{t('ui.actions')}</th></tr></thead>
      <tbody>
       {filtered.map((f,idx)=>{
        const st=f.completed_at?'Completed':status(f.followup_at)
        return <tr key={f.id} className="click-row" onClick={()=>nav(`/tasks/${f.task_id}`)}>
         <td className="td-sn">{idx+1}</td>
         <td><strong>{f.tasks?.title||'Task follow-up'}</strong><small>{f.remarks||'No remarks'}</small></td>
         <td>{f.method}</td>
         <td style={{fontVariantNumeric:'tabular-nums'}}>{when(f.followup_at)}</td>
         <td><Badge value={st}/></td>
         <td onClick={e=>e.stopPropagation()}>
          <div className="tbl-actions">
           {!f.completed_at&&<Btn variant="secondary" disabled={!!busyId} style={{minHeight:30,padding:'0 10px',fontSize:12}} onClick={()=>void complete(f.id)}>Complete</Btn>}
           <button type="button" className="tbl-icon-btn" title="Open Task" onClick={()=>nav(`/tasks/${f.task_id}`)}><ChevronRight size={16}/></button>
          </div>
         </td>
        </tr>
       })}
      </tbody>
     </table>
    </div>
   )}
   <div className="table-bottom">Showing {filtered.length} of {items.length} follow-ups</div>
  </Card>
 </div>
}
