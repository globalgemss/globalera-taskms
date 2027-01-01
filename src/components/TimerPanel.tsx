import {useEffect,useRef,useState} from 'react'
import {Pause,Play,Square,Clock3,CheckCircle2,Timer} from 'lucide-react'
import {useQuery,useQueryClient} from '@tanstack/react-query'
import {toast} from 'sonner'
import {api,supabase} from '../lib/supabase'
import {useAuth} from '../lib/auth'
import {useUnit} from '../lib/units'
import {useTimers,liveSeconds,duration,timerKeys,type TaskTimer} from '../lib/timers'
import {useTaskClocks,useBreakIntervals,clockSeconds,breakSeconds} from '../lib/work'
import {checkDutyStatus,getEffectiveDuty} from '../lib/duty'
import {Btn,Badge,Surface,Field,Select,TextArea} from './UI'
import {keys} from '../lib/data'

export function TimerPanel({taskId,assignees=[],isManager=false,estimatedMinutes=0}:{taskId:string;assignees?:{user_id:string;profiles?:{full_name:string}|null}[];isManager?:boolean;estimatedMinutes?:number}){
 const{profile}=useAuth(),{unitId}=useUnit(),{data:timers=[],isLoading,error}=useTimers(),{data:elapsedClocks=[]}=useTaskClocks(),{data:breakIntervals=[]}=useBreakIntervals(),query=useQueryClient()
 const [now,setNow]=useState(Date.now()),[busy,setBusy]=useState(false),[reason,setReason]=useState('Break'),[reasonDetail,setReasonDetail]=useState(''),[reasonOpen,setReasonOpen]=useState<TaskTimer|null>(null),[verifyOpen,setVerifyOpen]=useState<TaskTimer|null>(null),[verifiedMin,setVerifiedMin]=useState(''),[verifyRemarks,setVerifyRemarks]=useState('')
 const autoPausedRef=useRef<Set<string>>(new Set())
 useEffect(()=>{const h=setInterval(()=>setNow(Date.now()),1000);return()=>clearInterval(h)},[])
 const duty=getEffectiveDuty(profile,profile?.organization)
 const dutyStatus=checkDutyStatus(now,duty)
 const records=timers.filter(t=>t.task_id===taskId)
 const clock=elapsedClocks.filter(c=>c.task_id===taskId).sort((a,b)=>b.cycle-a.cycle)[0]
 const breaks=breakIntervals.filter(b=>b.task_id===taskId)
 const breakTotal=breaks.reduce((sum,b)=>sum+breakSeconds(b,now),0)
 const totalWorked=records.reduce((sum,t)=>sum+liveSeconds(t,now),0)
 const {data:events=[]}=useQuery({queryKey:['timer-events',taskId],queryFn:async()=>{const {data,error}=await supabase.from('task_timer_events').select('id,event_type,reason,created_at,user_id,actor_id').eq('task_id',taskId).order('created_at',{ascending:false}).limit(80);if(error)throw error;return data||[]}})
 const {data:reviews=[]}=useQuery({queryKey:['time-reviews',taskId],queryFn:async()=>{const {data,error}=await supabase.from('task_time_reviews').select('id,user_id,verified_seconds,logged_seconds,remarks,reviewed_at').eq('task_id',taskId).order('reviewed_at',{ascending:false}).limit(50);if(error)throw error;return data||[]}})

 // Auto-pause the logged-in user's own running timer when duty hours end
 useEffect(()=>{
  if(!profile?.id||dutyStatus.onDuty)return
  const myRun=records.find(r=>r.user_id===profile.id&&r.state==='running')
  if(!myRun)return
  const key=`${myRun.id}:${new Date(now).toISOString().slice(0,13)}`
  if(autoPausedRef.current.has(key))return
  autoPausedRef.current.add(key)
  void control('pause',profile.id,`Auto-paused: ${dutyStatus.reason}`)
 },[dutyStatus.onDuty,dutyStatus.reason,profile?.id,records.map(r=>`${r.id}:${r.state}`).join(',')])

 async function verify(){if(!verifyOpen||busy)return;setBusy(true);try{const secs=Math.round(Number(verifiedMin)*60);if(!Number.isFinite(secs)||secs<0)throw Error('Enter valid minutes');await api('verify_task_time',{task_id:taskId,user_id:verifyOpen.user_id,verified_seconds:secs,remarks:verifyRemarks});toast.success('Time verified');await Promise.all([query.invalidateQueries({queryKey:['time-reviews',taskId]}),query.invalidateQueries({queryKey:['timeline',taskId]}),query.invalidateQueries({queryKey:['staff_break_intervals']})]);setVerifyOpen(null)}catch(e){toast.error((e as Error).message)}finally{setBusy(false)}}

 const currentAssignees=assignees.length?assignees:records.map(t=>({user_id:t.user_id,profiles:t.profiles}))

 // 0 ms Optimistic UI timer control
 async function control(action:'start'|'pause'|'resume'|'stop',userId:string,why=''){
  const cacheKey=[...timerKeys.all,unitId]
  const prev=query.getQueryData<TaskTimer[]>(cacheKey)
  const clickNow=Date.now()
  const clickIso=new Date(clickNow).toISOString()
  query.setQueryData<TaskTimer[]>(cacheKey,(old=[])=>{
   const exists=old.some(x=>x.task_id===taskId&&x.user_id===userId)
   if(!exists){
    return [{
     id:`temp-${taskId}-${userId}`,task_id:taskId,unit_id:unitId||'',user_id:userId,
     state:action==='start'||action==='resume'?'running':action==='pause'?'paused':'stopped',
     elapsed_seconds:0,started_at:clickIso,last_resumed_at:action==='start'||action==='resume'?clickIso:null,
     ended_at:action==='stop'?clickIso:null,estimate_minutes:estimatedMinutes||0,updated_at:clickIso,
    },...old]
   }
   return old.map(x=>{
    if(x.task_id!==taskId||x.user_id!==userId)return x
    const nextElapsed=x.state==='running'?liveSeconds(x,clickNow):Number(x.elapsed_seconds)||0
    const nextState=action==='start'||action==='resume'?'running':action==='pause'?'paused':'stopped'
    return {
     ...x,
     state:nextState,
     elapsed_seconds:nextElapsed,
     started_at:x.started_at||clickIso,
     last_resumed_at:nextState==='running'?clickIso:null,
     ended_at:nextState==='stopped'?clickIso:x.ended_at,
     updated_at:clickIso,
    }
   })
  })
  setReasonOpen(null)
  setBusy(true)
  try{
   await api('timer_transition',{task_id:taskId,user_id:userId,timer_action:action,reason:why,request_id:crypto.randomUUID()})
   toast.success(action==='start'?'Timer started':action==='pause'?(why.startsWith('Auto-paused')?why:'Timer paused'):action==='resume'?'Timer resumed':'Timer stopped')
   void Promise.all([query.invalidateQueries({queryKey:timerKeys.all}),query.invalidateQueries({queryKey:keys.tasks}),query.invalidateQueries({queryKey:['timeline',taskId]}),query.invalidateQueries({queryKey:['staff_break_intervals']})])
  }catch(e){
   if(prev)query.setQueryData(cacheKey,prev)
   toast.error((e as Error).message)
  }finally{setBusy(false)}
 }

 return <section className="v3-timer-panel v3-timer-panel-compact">
  <div className="v3-timer-top-row">
   <div className="v3-timer-mini-stats">
    <div className="v3-timer-mini-stat">
     <small><Clock3 size={11} style={{verticalAlign:'-1px',marginRight:3}}/>Admin Clock</small>
     <strong>{duration(clockSeconds(clock,now))}</strong>
    </div>
    <div style={{width:1,height:32,background:'var(--ds-border)'}}/>
    <div className="v3-timer-mini-stat">
     <small><Timer size={11} style={{verticalAlign:'-1px',marginRight:3}}/>Logged Work</small>
     <strong style={{color:records.some(r=>r.state==='running')?'var(--ds-success-fg)':'var(--ds-text)'}}>{duration(totalWorked)}</strong>
    </div>
    {estimatedMinutes>0&&<span className="muted" style={{fontSize:12}}>Est. {estimatedMinutes}m · Breaks {duration(breakTotal)}</span>}
   </div>
   <div style={{display:'flex',alignItems:'center',gap:8,flexWrap:'wrap'}}>
    <Badge value={dutyStatus.onDuty?'Completed':'Waiting'}>{dutyStatus.onDuty?`On Duty · ${duty.label}`:`Off Duty · ${duty.label}`}</Badge>
   </div>
  </div>
  {isLoading?<div className="muted">Loading timers…</div>:error?<p className="error-box">{(error as Error).message}</p>:currentAssignees.length===0?<p className="muted">Assign a staff member to start tracking work.</p>:<div className="v3-timer-list">
   {currentAssignees.map(a=>{const t=records.find(x=>x.user_id===a.user_id);const state=t?.state||'ready',mine=profile?.id===a.user_id,worked=liveSeconds(t,now);return <div className={`v3-timer-person v3-timer-${state}`} key={a.user_id} style={{padding:'12px 14px'}}>
    <div className="v3-timer-person-top"><strong>{a.profiles?.full_name||t?.profiles?.full_name||'Staff member'}</strong><Badge value={state==='ready'?'Not Started':state==='running'?'Running':state==='paused'?'Paused':'Stopped'}/></div>
    <div className="v3-digit" style={{fontSize:22}}><Clock3 size={16}/><span>{duration(worked)}</span></div>
    <div className="v3-timer-actions">
     {(mine||isManager)&&(state==='ready'||state==='stopped')&&<Btn disabled={busy} onClick={()=>void control('start',a.user_id)}><Play size={14}/> {state==='stopped'?'Restart':'Start Work'}</Btn>}
     {(mine||isManager)&&state==='running'&&<Btn disabled={busy} variant="secondary" onClick={()=>setReasonOpen(t||null)}><Pause size={14}/> Pause</Btn>}
     {(mine||isManager)&&state==='paused'&&<Btn disabled={busy} onClick={()=>void control('resume',a.user_id)}><Play size={14}/> Resume</Btn>}
     {isManager&&(state==='running'||state==='paused')&&<Btn disabled={busy} variant="ghost" onClick={()=>{if(window.confirm('Stop this staff timer? This will be recorded.'))void control('stop',a.user_id,'Manager stopped the timer')}}><Square size={14}/> Stop</Btn>}
     {state==='stopped'&&<span className="v3-done"><CheckCircle2 size={14}/> Saved</span>}
     {isManager&&state==='stopped'&&<Btn variant="secondary" disabled={busy} onClick={()=>{setVerifyOpen(t||null);setVerifiedMin(String(Math.round(worked/60)));setVerifyRemarks('')}}><CheckCircle2 size={14}/> Verify</Btn>}
     {reviews.find(r=>r.user_id===a.user_id)&&<span className="v3-done">Verified: {duration(reviews.find(r=>r.user_id===a.user_id)!.verified_seconds)}</span>}
    </div>
   </div>})}
  </div>}
  {breaks.length>0&&<details className="v3-timer-log"><summary>Break history · {breaks.length} intervals · {duration(breakTotal)}</summary><div>{breaks.map(b=><div key={b.id}><b>{b.reason}</b><span>{new Date(b.started_at).toLocaleString('en-NP',{timeZone:'Asia/Kathmandu'})}</span><small>{duration(breakSeconds(b,now))}{b.ended_at?' · Resumed/Stopped':' · Ongoing'}</small></div>)}</div></details>}
  {events.length>0&&<details className="v3-timer-log"><summary>Timer activity log · {events.length} events</summary><div>{events.map(e=><div key={e.id}><b>{e.event_type.toUpperCase()}</b><span>{new Date(e.created_at).toLocaleString('en-NP',{timeZone:'Asia/Kathmandu'})}</span><small>{e.reason||''}</small></div>)}</div></details>}
  <Surface open={Boolean(verifyOpen)} onOpenChange={v=>!v&&setVerifyOpen(null)} title="Verify logged work time" description="Keep an auditable record of time corrections." size="compact" footer={<><Btn variant="secondary" onClick={()=>setVerifyOpen(null)}>Cancel</Btn><Btn disabled={busy} onClick={()=>void verify()}>Save Verified Time</Btn></>}><Field label="Verified minutes"><input type="number" className="input" min={0} step="1" value={verifiedMin} onChange={e=>setVerifiedMin(e.target.value)}/></Field><Field label="Reason (required when adjusted)"><TextArea rows={3} value={verifyRemarks} onChange={e=>setVerifyRemarks(e.target.value)}/></Field></Surface>
  <Surface open={Boolean(reasonOpen)} onOpenChange={v=>!v&&setReasonOpen(null)} title="Pause work timer" description="Record why work was paused. Deadline continues to count down." size="compact" footer={<><Btn variant="secondary" onClick={()=>setReasonOpen(null)}>Cancel</Btn><Btn disabled={busy} onClick={()=>{if(reasonOpen)void control('pause',reasonOpen.user_id,reason==='Other work'&&reasonDetail?'Other: '+reasonDetail:reason)}}><Pause size={15}/> Pause timer</Btn></>}>
   <Field label="Pause reason"><Select value={reason} onChange={e=>setReason(e.target.value)}><option>Break</option><option>Waiting for materials</option><option>Waiting for approval</option><option>Technical issue</option><option>Other work</option></Select></Field>
   <Field label="Optional details"><TextArea rows={2} value={reasonDetail} placeholder="Additional information…" onChange={e=>setReasonDetail(e.target.value)}/></Field>
  </Surface>
 </section>
}
