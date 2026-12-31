import {useNavigate} from 'react-router-dom'
import {ArrowUpRight,CalendarDays,CheckCircle2,Clock3,ListChecks,Plus,AlertTriangle,ArrowRight,Activity,Target,Users,MoreHorizontal,Timer,Fingerprint,MessageSquare} from 'lucide-react'
import {useTasks,useNotices,useProfiles,useFollowups} from '../lib/data'
import {useAuth} from '../lib/auth'
import {useUnit} from '../lib/units'
import {useI18n} from '../lib/i18n'
import {Badge,Card,DashboardSkeleton,PageTitle,PrimaryLink} from '../components/UI'
import {isOverdue,dateLabel,initials,todayNP} from '../lib/utils'
import type {Task} from '../lib/types'
import {StaffHome} from '../components/StaffHome'
import {useTimers,compactTime,liveSeconds} from '../lib/timers'
import {useWorkPlans,useWorkPlanItems,useTaskClocks} from '../lib/work'

const iconMap=[ListChecks,Clock3,CalendarDays,AlertTriangle,CheckCircle2,Target]
function StatCard({title,value,index,note}:{title:string,value:number,index:number,note:string}){
  const Icon=iconMap[index%iconMap.length]
  return <Card className="stat-card"><div className={`stat-icon stat-icon-${index}`}><Icon size={21}/></div><div className="stat-value">{value.toLocaleString()}</div><b>{title}</b><small>{note}</small></Card>
}

export default function Dashboard(){
  const{profile}=useAuth(),{unit}=useUnit(),nav=useNavigate(),{t}=useI18n()
  const tasksQuery=useTasks(),timerQuery=useTimers(),{data:workPlans=[]}=useWorkPlans(),{data:workItems=[]}=useWorkPlanItems(),{data:adminClocks=[]}=useTaskClocks(),{data:notices=[]}=useNotices(),{data:users=[]}=useProfiles(),{data:followups=[]}=useFollowups()
  if(tasksQuery.isLoading)return <DashboardSkeleton/>
  if(tasksQuery.isError)return <div className="error-box"><strong>{t('dash.loadErr')}</strong><p style={{margin:'6px 0 12px',fontSize:13}}>{(tasksQuery.error as Error)?.message||''}</p><button className="btn btn-secondary" onClick={()=>void tasksQuery.refetch()}>{t('dash.retry')}</button></div>
  const tasks=tasksQuery.data||[],today=todayNP()
  const stats=[
    [t('stat.total'),tasks.length,t('stat.totalNote')],
    [t('stat.inProgress'),tasks.filter(x=>x.status==='In Progress').length,t('stat.inProgressNote')],
    [t('stat.dueToday'),tasks.filter(x=>x.due_date===today&&!['Completed','Cancelled'].includes(x.status)).length,t('stat.dueTodayNote')],
    [t('stat.overdue'),tasks.filter(isOverdue).length,t('stat.overdueNote')],
    [t('stat.completed'),tasks.filter(x=>x.status==='Completed').length,t('stat.completedNote')],
    [t('stat.inReview'),tasks.filter(x=>x.status==='Review').length,t('stat.inReviewNote')],
  ] as const
  const activePlanIds=new Set(workPlans.filter(p=>p.status==='Published'&&p.period_start<=today&&p.period_end>=today).map(p=>p.id))
  const todayPlanItems=workItems.filter(i=>activePlanIds.has(i.plan_id)&&i.planned_date===today)
  const todayDone=todayPlanItems.filter(i=>i.tasks?.status==='Completed').length
  const hour=new Date().getHours(),greet=hour<12?t('dash.greetMorning'):hour<17?t('dash.greetAfternoon'):t('dash.greetEvening')
  const approvedRecent=tasks.filter(x=>x.status==='Completed').sort((a,b)=>Date.parse(b.completed_at||'')-Date.parse(a.completed_at||'')).slice(0,5)
  const outstanding=tasks.filter(x=>x.status!=='Completed'&&x.status!=='Cancelled').slice(0,6)
  const pending=followups.filter(f=>f.followup_at.slice(0,10)<=today&&!f.completed_at).slice(0,4)
  const pct=tasks.length?Math.round(tasks.filter(x=>x.status==='Completed').length/tasks.length*100):0

  return <div className="fade-in">
    {profile?.role==='staff'&&<StaffHome tasks={tasks}/>}
    <PageTitle title={t('dash.title')} description={t('dash.desc')} action={<button className="text-link quiet-link" onClick={()=>nav('/tasks')}>{t('dash.viewAllTasks')} <ArrowUpRight size={17}/></button>}/>
    <div className="welcome-hero">
      <div className="welcome-decor decor1"/><div className="welcome-decor decor2"/>
      <div className="hero-info">
        <div className="hero-tag"><Activity size={13}/> {unit?.name||t('dash.allUnits')} {t('dash.overview')}</div>
        <h2>{greet}, {profile?.full_name.split(' ')[0]} <span>👋</span></h2>
        <p>{t('dash.heroSub')}</p>
        <div className="hero-actions">
          <button onClick={()=>nav(profile?.role==='staff'?'/tasks':'/tasks?new=1')}><Plus size={17}/>{profile?.role==='staff'?t('dash.viewMyTasks'):t('dash.createTask')}</button>
          <button className="hero-secondary" onClick={()=>nav('/attendance')}><Fingerprint size={15}/> {t('dash.checkInOut')}</button>
          <button className="hero-secondary" onClick={()=>nav('/messages')}><MessageSquare size={15}/> {t('dash.messages')}</button>
        </div>
      </div>
      <div className="hero-graphic">
        <div className="hero-mini-card"><CheckCircle2 size={20}/><div><b>{t('dash.stayOnTrack')}</b><small>{t('dash.stayOnTrackSub')}</small></div></div>
        <div className="hero-progress"><span>{t('dash.workCompleted')}</span><strong>{pct}%</strong><div><i style={{width:`${pct}%`}}/></div></div>
      </div>
    </div>
    <div className="v3-overview-strip">
      <div><span><Timer size={18}/> {t('dash.liveTimers')}</span><strong>{(timerQuery.data||[]).filter(x=>x.state==='running').length} {t('dash.running')}</strong></div>
      <div><span>{t('dash.workLogged')}</span><strong>{compactTime((timerQuery.data||[]).reduce((sum,x)=>sum+liveSeconds(x),0))}</strong></div>
      <button onClick={()=>nav('/time')}>{t('dash.openTime')} <ArrowRight size={16}/></button>
    </div>
    {profile?.role!=='staff'&&<div className="v32-dashboard-band">
      <div><span>{t('dash.todayPlanned')}</span><strong>{todayPlanItems.length}</strong></div>
      <div><span>{t('dash.approvedTargets')}</span><strong>{todayDone}/{todayPlanItems.length}</strong></div>
      <div><span>{t('dash.adminClocks')}</span><strong>{adminClocks.filter(c=>!c.stopped_at).length} {t('dash.active')}</strong></div>
      <button onClick={()=>nav('/planning')}>{t('dash.viewPlan')} <ArrowRight size={16}/></button>
    </div>}
    <div className="stats-grid">{stats.map(([title,value,note],index)=><StatCard key={title} title={title} value={value} note={note} index={index}/>)}</div>
    {profile?.role!=='staff'&&<Card className="v33-dashboard-updates">
      <div className="section-title"><div><h3>{t('dash.recentDone')}</h3><p>{t('dash.recentDoneSub')}</p></div><PrimaryLink onClick={()=>nav('/work-updates')}>{t('dash.viewAll')}</PrimaryLink></div>
      {approvedRecent.length?<div className="v33-dashboard-update-list">{approvedRecent.map(x=><button key={x.id} onClick={()=>nav(`/tasks/${x.id}`)}><CheckCircle2 size={17}/><span><strong>{x.title}</strong><small>{x.task_no} · {dateLabel(x.completed_at)}</small></span><ArrowUpRight size={16}/></button>)}</div>:<div className="soft-empty">{t('dash.recentDoneEmpty')}</div>}
    </Card>}
    <div className="dashboard-columns">
      <Card className="dashboard-section">
        <div className="section-title"><div><h3>{t('dash.attention')}</h3><p>{t('dash.attentionSub')}</p></div><PrimaryLink onClick={()=>nav('/tasks')}>{t('dash.viewAll')}</PrimaryLink></div>
        {outstanding.length?outstanding.map(x=><TaskRow key={x.id} task={x} onClick={()=>nav(`/tasks/${x.id}`)}/>):<div className="soft-empty">{t('dash.attentionEmpty')}</div>}
      </Card>
      <div className="dashboard-side">
        <Card className="dashboard-section">
          <div className="section-title"><div><h3>{t('dash.announcements')}</h3><p>{t('dash.announcementsSub')}</p></div><PrimaryLink onClick={()=>nav('/notices')}>{t('dash.all')}</PrimaryLink></div>
          {notices.filter(n=>n.is_active).slice(0,3).length?notices.filter(n=>n.is_active).slice(0,3).map(n=><div className="notice-preview" key={n.id}><span className={`notice-dot notice-${n.priority.toLowerCase()}`}/><div><b>{n.title}</b><p>{n.message}</p><small><Badge value={n.priority}/></small></div></div>):<div className="soft-empty">{t('dash.announcementsEmpty')}</div>}
        </Card>
        <Card className="dashboard-section">
          <div className="section-title"><div><h3>{t('dash.followups')}</h3><p>{t('dash.followupsSub')}</p></div><CalendarDays size={18} className="subtle-icon"/></div>
          {pending.length?pending.map(f=><button key={f.id} className="follow-row" onClick={()=>nav('/followups')}><div className="follow-date">{new Date(f.followup_at).getDate()}</div><div><b>{f.tasks?.title||'Task follow-up'}</b><small>{f.method} · {dateLabel(f.followup_at)}</small></div><ArrowRight size={16}/></button>):<div className="soft-empty">{t('dash.followupsEmpty')}</div>}
        </Card>
        {profile?.role!=='staff'&&<Card className="dashboard-section">
          <div className="section-title"><div><h3>{t('dash.teamSnap')}</h3><p>{t('dash.teamSnapSub')}</p></div><Users size={18} className="subtle-icon"/></div>
          <div className="team-avatars">{users.slice(0,5).map(u=><span title={u.full_name} key={u.id}>{initials(u.full_name)}</span>)}<strong>{users.length} {t('dash.members')}</strong></div>
        </Card>}
      </div>
    </div>
  </div>
}
function TaskRow({task,onClick}:{task:Task,onClick:()=>void}){return <button className="dashboard-task" onClick={onClick}><div className={`task-row-icon ${isOverdue(task)?'urgent-row':''}`}><ListChecks size={18}/></div><div className="dashboard-task-info"><strong>{task.title}</strong><span>{task.task_no} · {task.projects?.name||'General'}</span></div><div className="task-row-tags"><Badge value={isOverdue(task)?'Overdue':task.status}/><span className="due-mini">{dateLabel(task.due_date)}</span></div><MoreHorizontal size={18} className="task-row-more"/></button>}
