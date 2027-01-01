import {useMemo,useState} from 'react'
import {useNavigate} from 'react-router-dom'
import {Download,BarChart3,CheckCircle2,AlertTriangle,Timer,ArrowRight,Sparkles,MessageSquare,Users,ListTodo,Grid2x2,Table2} from 'lucide-react'
import {toast} from 'sonner'
import {api} from '../lib/supabase'
import {useTasks,useProfiles} from '../lib/data'
import {useI18n} from '../lib/i18n'
import {useWorkPlans,useWorkPlanItems,useTaskClocks,useBreakIntervals,clockSeconds,breakSeconds,exportRowsCsv} from '../lib/work'
import {compactTime,duration,liveSeconds,useTimers} from '../lib/timers'
import {Badge,Btn,Card,PageTitle,Select} from '../components/UI'
import {initials,isOverdue} from '../lib/utils'
import type {Task} from '../lib/types'

type ReportTab='overview'|'workload'|'outcomes'|'ai'
type WorkloadView='table'|'cards'

export default function Reports(){
 const nav=useNavigate(),{t:tr}=useI18n()
 const {data:plans=[]}=useWorkPlans(),{data:planItems=[]}=useWorkPlanItems(),{data:clocks=[]}=useTaskClocks(),{data:breaks=[]}=useBreakIntervals()
 const {data:timers=[]}=useTimers(),{data:tasks=[]}=useTasks(),{data:users=[]}=useProfiles()
 const [filter,setFilter]=useState('All Time')
 const [tab,setTab]=useState<ReportTab>('overview')
 const [wlView,setWlView]=useState<WorkloadView>('table')
 const [aiLang,setAiLang]=useState<'ne'|'en'>('ne')
 const [aiSummary,setAiSummary]=useState('')
 const [aiBusy,setAiBusy]=useState(false)

 const today=new Date()
 const from=filter==='This Month'?new Date(today.getFullYear(),today.getMonth(),1):filter==='This Week'?new Date(today.getFullYear(),today.getMonth(),today.getDate()-today.getDay()):null
 const rows=useMemo(()=>tasks.filter(t=>!from||new Date(t.created_at)>=from),[tasks,filter])
 const completed=rows.filter(t=>t.status==='Completed').length
 const overdue=rows.filter(isOverdue).length
 const pct=rows.length?Math.round(completed/rows.length*100):0

 const byStatus=['New','Assigned','In Progress','Waiting','On Hold','Review','Completed','Cancelled'].map(s=>({s,n:rows.filter(t=>t.status===s).length}))
 const byUser=useMemo(()=>users.map(u=>{
  const assigned=rows.filter(t=>t.task_assignees?.some(a=>a.user_id===u.id))
  const active=assigned.filter(t=>!['Completed','Cancelled'].includes(t.status)).length
  const userOverdue=assigned.filter(isOverdue).length
  const loggedSec=timers.filter(tm=>tm.user_id===u.id).reduce((s,tm)=>s+liveSeconds(tm),0)
  return{u,assigned:assigned.length,active,userOverdue,completed:assigned.filter(t=>t.status==='Completed').length,loggedSec}
 }).sort((a,b)=>b.active-a.active||b.assigned-a.assigned),[users,rows,timers])

 function exportWorkCsv(){
  const pById=new Map(plans.map(p=>[p.id,p]))
  exportRowsCsv('TaskMS_Planned_vs_Actual.csv',['Plan','Period','Planned Date','Task','Status','Approved','Due Date','Admin Seconds','Staff Seconds','Break Seconds'],planItems.map(i=>[pById.get(i.plan_id)?.title,pById.get(i.plan_id)?.period_type,i.planned_date,i.tasks?.title||i.task_id,i.tasks?.status||'',i.tasks?.status==='Completed'?'Yes':'No',i.tasks?.due_date||'',clocks.filter(c=>c.task_id===i.task_id).reduce((sum,c)=>sum+clockSeconds(c),0),timers.filter(t=>t.task_id===i.task_id).reduce((sum,t)=>sum+liveSeconds(t),0),breaks.filter(b=>b.task_id===i.task_id).reduce((sum,b)=>sum+breakSeconds(b),0)]))
 }
 function exportCsv(){
  const columns=['Task ID','Title','Status','Priority','Progress','Due Date','Created At']
  const lines=[columns,...rows.map((t:Task)=>[t.task_no,t.title,t.status,t.priority,String(t.progress),t.due_date||'',t.created_at])]
  const csv=lines.map(r=>r.map(v=>`"${String(v||'').replaceAll('"','""')}"`).join(',')).join('\r\n')
  const a=document.createElement('a');a.href=URL.createObjectURL(new Blob(['\ufeff'+csv],{type:'text/csv;charset=utf-8'}));a.download='TaskMS_Task_Report.csv';a.click();URL.revokeObjectURL(a.href)
 }
 async function genSummary(){
  setAiBusy(true)
  try{const r=await api<{summary:string}>('ai_executive_summary',{language:aiLang});setAiSummary(r.summary);toast.success('AI executive summary ready')}
  catch(e){toast.error((e as Error).message)}finally{setAiBusy(false)}
 }
 async function sendDigest(){
  const phone=window.prompt('Enter mobile number (98XXXXXXXX) for Morning Digest SMS:')
  if(!phone)return
  try{
   const r=await api<{sent:boolean;status:string;reason?:string;message:string}>('send_morning_digest',{phone})
   if(r.sent)toast.success('Morning Digest SMS sent!')
   else toast.info(`${r.reason||r.status} — ${r.message}`)
  }catch(e){toast.error((e as Error).message)}
 }

 return <div className="fade-in">
  <PageTitle
   title={tr('page.reportsTitle')}
   description={tr('page.reportsDesc')}
   action={
    <div className="page-action">
     <Select aria-label="Reporting period" value={filter} onChange={e=>setFilter(e.target.value)}>
      <option>All Time</option><option>This Week</option><option>This Month</option>
     </Select>
     <Btn variant="secondary" onClick={()=>void sendDigest()}><MessageSquare size={15}/> SMS Digest</Btn>
     <Btn variant="secondary" onClick={exportWorkCsv}><Download size={15}/> Work CSV</Btn>
     <Btn onClick={exportCsv}><Download size={15}/> Tasks CSV</Btn>
    </div>
   }
  />

  {/* Persistent KPI Summary Strip */}
  <div className="task-summary">
   <Card className="kpi-accent-blue"><strong>{rows.length}</strong><span>Total Tasks</span></Card>
   <Card className="kpi-accent-green"><strong>{completed}</strong><span>Completed</span></Card>
   <Card className="kpi-accent-amber"><strong>{overdue}</strong><span>Overdue</span></Card>
   <Card><strong>{pct}%</strong><span>Completion Rate</span></Card>
  </div>

  {/* Clean Full-Width Report Tabs */}
  <div className="section-tabs" role="tablist" aria-label="Report sections" style={{marginBottom:16}}>
   <button type="button" role="tab" aria-selected={tab==='overview'} className={`section-tab ${tab==='overview'?'section-tab-active':''}`} style={{border:0,cursor:'pointer'}} onClick={()=>setTab('overview')}><BarChart3 size={15}/><span>Overview</span></button>
   <button type="button" role="tab" aria-selected={tab==='workload'} className={`section-tab ${tab==='workload'?'section-tab-active':''}`} style={{border:0,cursor:'pointer'}} onClick={()=>setTab('workload')}><Users size={15}/><span>Team Workload</span></button>
   <button type="button" role="tab" aria-selected={tab==='outcomes'} className={`section-tab ${tab==='outcomes'?'section-tab-active':''}`} style={{border:0,cursor:'pointer'}} onClick={()=>setTab('outcomes')}><ListTodo size={15}/><span>Task Outcomes</span></button>
   <button type="button" role="tab" aria-selected={tab==='ai'} className={`section-tab ${tab==='ai'?'section-tab-active':''}`} style={{border:0,cursor:'pointer'}} onClick={()=>setTab('ai')}><Sparkles size={15}/><span>AI & SMS</span></button>
  </div>

  {tab==='overview'&&(
   <div className="form-stack">
    <div className="v32-dashboard-band">
     <div><span>Planned Work Entries</span><strong>{planItems.length}</strong></div>
     <div><span>Approved Plan Entries</span><strong>{planItems.filter(i=>i.tasks?.status==='Completed').length}</strong></div>
     <div><span>Staff Breaks Logged</span><strong>{duration(breaks.reduce((n,b)=>n+breakSeconds(b),0))}</strong></div>
     <button onClick={()=>nav('/planning')}>Detailed Planning <ArrowRight size={16}/></button>
    </div>
    <Card className="dashboard-section">
     <div className="section-title"><div><h3>Task Status Breakdown</h3><p>Distribution across workflow stages ({filter})</p></div><BarChart3 size={18}/></div>
     <div className="report-bars">
      {byStatus.map(x=>(
       <div key={x.s} className="report-bar-row">
        <div><span>{x.s}</span><b style={{fontVariantNumeric:'tabular-nums'}}>{x.n}</b></div>
        <div className="bar-track"><i style={{width:`${rows.length?x.n/rows.length*100:0}%`}}/></div>
       </div>
      ))}
     </div>
    </Card>
   </div>
  )}

  {tab==='workload'&&(
   <Card className="list-panel">
    <div className="section-title" style={{marginBottom:14}}>
     <div><h3>Team Workload</h3><p>Assignments, overdue counts & logged timer hours</p></div>
     <div className="view-switch" role="tablist" aria-label="Workload view">
      <button type="button" role="tab" aria-selected={wlView==='table'} className={wlView==='table'?'active':''} onClick={()=>setWlView('table')}><Table2 size={14}/><span>Table</span></button>
      <button type="button" role="tab" aria-selected={wlView==='cards'} className={wlView==='cards'?'active':''} onClick={()=>setWlView('cards')}><Grid2x2 size={14}/><span>Cards</span></button>
     </div>
    </div>
    {wlView==='table'?(
     <div className="responsive-table">
      <table>
       <thead><tr><th className="th-sn">SN</th><th>Member</th><th>Active</th><th>Overdue</th><th>Completed</th><th>Logged Time</th></tr></thead>
       <tbody>
        {byUser.map((x,idx)=>(
         <tr key={x.u.id} className="click-row">
          <td className="td-sn">{idx+1}</td>
          <td><span className="assignee-chip"><b className="assignee-chip-dot">{initials(x.u.full_name)}</b><span style={{fontSize:13,fontWeight:600,color:'var(--ds-text)'}}>{x.u.full_name}</span></span><small>{x.u.designation||x.u.role}</small></td>
          <td style={{fontVariantNumeric:'tabular-nums'}}>{x.active}</td>
          <td>{x.userOverdue>0?<Badge value="Overdue">{x.userOverdue}</Badge>:0}</td>
          <td style={{fontVariantNumeric:'tabular-nums'}}>{x.completed}</td>
          <td className="mono" style={{fontWeight:600}}>{compactTime(x.loggedSec)}</td>
         </tr>
        ))}
       </tbody>
      </table>
     </div>
    ):(
     <div className="project-grid">
      {byUser.map(x=>(
       <div className={`project-card-pro user-tone-${x.u.role}`} key={x.u.id}>
        <div className="task-card-pro-head">
         <span className="assignee-chip"><b className="assignee-chip-dot">{initials(x.u.full_name)}</b><span style={{fontSize:14,fontWeight:700,color:'var(--ds-text)'}}>{x.u.full_name}</span></span>
         <Badge value={x.u.role}/>
        </div>
        <div className="att-card-meta">
         <span>Active: <b>{x.active}</b></span>
         <span>Done: <b>{x.completed}</b></span>
         <span>Overdue: <b className={x.userOverdue>0?'due-overdue':''}>{x.userOverdue}</b></span>
        </div>
        <div className="task-card-pro-foot">
         <small style={{fontSize:12,color:'var(--ds-text-muted)'}}><Timer size={13} style={{verticalAlign:'middle',marginRight:4}}/>Logged</small>
         <strong className="mono" style={{fontSize:14,color:'var(--ds-text)'}}>{compactTime(x.loggedSec)}</strong>
        </div>
       </div>
      ))}
     </div>
    )}
   </Card>
  )}

  {tab==='outcomes'&&(
   <Card className="list-panel">
    <div className="section-title" style={{marginBottom:14}}>
     <div><h3>Recent Task Outcomes</h3><p>Click any task row to inspect full details & timer</p></div>
     <CheckCircle2 size={18}/>
    </div>
    <div className="responsive-table">
     <table>
      <thead><tr><th className="th-sn">SN</th><th>Task</th><th>Status</th><th>Priority</th><th>Progress</th></tr></thead>
      <tbody>
       {rows.slice(0,30).map((t,idx)=>(
        <tr key={t.id} className="click-row" onClick={()=>nav(`/tasks/${t.id}`)}>
         <td className="td-sn">{idx+1}</td>
         <td><strong>{t.title}</strong><small>{t.task_no} · {t.projects?.name||'General'}</small></td>
         <td><Badge value={isOverdue(t)?'Overdue':t.status}/></td>
         <td><Badge value={t.priority}/></td>
         <td><div className="progress-inline"><span><i style={{width:`${t.progress}%`}}/></span><small>{t.progress}%</small></div></td>
        </tr>
       ))}
      </tbody>
     </table>
    </div>
   </Card>
  )}

  {tab==='ai'&&(
   <div className="form-stack">
    <Card className="dashboard-section">
     <div className="section-title">
      <div><h3><Sparkles size={17} style={{verticalAlign:'middle',marginRight:6}}/>Gemini AI Executive Summary</h3><p>Live analysis of your organization's tasks, attendance and leave</p></div>
      <div className="action-grid">
       <Select value={aiLang} onChange={e=>setAiLang(e.target.value as 'ne'|'en')}><option value="ne">नेपाली</option><option value="en">English</option></Select>
       <Btn loading={aiBusy} onClick={()=>void genSummary()}><Sparkles size={15}/> Generate</Btn>
      </div>
     </div>
     {aiSummary?<div className="qv-desc">{aiSummary}</div>:<p className="soft-empty">Click <b>Generate</b> above to create a live executive summary.</p>}
    </Card>
    <Card className="dashboard-section">
     <div className="section-title">
      <div><h3><MessageSquare size={17} style={{verticalAlign:'middle',marginRight:6}}/>Aakash SMS Morning Digest</h3><p>Send a concise daily task status summary directly to a mobile number</p></div>
      <Btn variant="secondary" onClick={()=>void sendDigest()}><MessageSquare size={15}/> Send SMS Digest</Btn>
     </div>
    </Card>
   </div>
  )}

  <p className="report-hint"><AlertTriangle size={15}/> Metrics cover authorized records visible to your role.</p>
 </div>
}
