import {useMemo,useState} from 'react'
import {useQuery,useQueryClient} from '@tanstack/react-query'
import {Repeat2,Plus,Play,CalendarClock,Grid2x2,Table2,Pause,Building2} from 'lucide-react'
import {toast} from 'sonner'
import {api,supabase} from '../lib/supabase'
import {useUnit} from '../lib/units'
import {useI18n} from '../lib/i18n'
import {useProfiles,keys} from '../lib/data'
import {Badge,Btn,Card,Empty,Field,PageTitle,SearchInput,Select,Surface,TextArea,TextInput} from '../components/UI'

type ViewMode='cards'|'table'
const VIEW_KEY='taskms_recurring_view_v1'
function readView():ViewMode{try{const v=localStorage.getItem(VIEW_KEY);if(v==='cards'||v==='table')return v}catch{/*ignore*/}return 'cards'}

export default function Recurring(){
 const {units,unitId}=useUnit(),{t:tr}=useI18n(),{data:users=[]}=useProfiles(),query=useQueryClient()
 const [open,setOpen]=useState(false),[busy,setBusy]=useState(false)
 const [search,setSearch]=useState(''),[view,setViewState]=useState<ViewMode>(()=>readView())
 const [form,setForm]=useState({unit_id:'',title:'',description:'',priority:'Normal',frequency:'Weekly',next_run:'',assignee_id:'',holiday_behavior:'Next Working Day'})
 const setView=(v:ViewMode)=>{setViewState(v);try{localStorage.setItem(VIEW_KEY,v)}catch{/*ignore*/}}
 const {data:rules=[]}=useQuery({queryKey:['recurring',unitId],queryFn:async()=>{let q=supabase.from('recurring_rules').select('*').order('next_run');if(unitId)q=q.eq('unit_id',unitId);const{data,error}=await q;if(error)throw error;return data||[]}})
 const unitName=(id:string)=>units.find(u=>u.id===id)?.name||'General'
 const filtered=useMemo(()=>rules.filter((r:any)=>[r.title,r.frequency,unitName(r.unit_id)].join(' ').toLowerCase().includes(search.toLowerCase())),[rules,search,units])

 async function create(e:React.FormEvent){e.preventDefault();setBusy(true);try{await api('create_recurring_rule',{...form,unit_id:form.unit_id||unitId});toast.success('Recurring rule created');query.invalidateQueries({queryKey:['recurring']});setOpen(false)}catch(e){toast.error((e as Error).message)}finally{setBusy(false)}}
 async function toggle(id:string,value:boolean){setBusy(true);try{await api('toggle_recurring_rule',{rule_id:id,active:value});toast.success('Recurring rule updated');query.invalidateQueries({queryKey:['recurring']})}catch(e){toast.error((e as Error).message)}finally{setBusy(false)}}
 async function run(){if(!window.confirm('Generate pending recurring tasks now?'))return;setBusy(true);try{const r=await api<{created:number}>('run_recurring_rules');toast.success(`${r.created} tasks generated`);query.invalidateQueries({queryKey:['recurring']});query.invalidateQueries({queryKey:keys.tasks})}catch(e){toast.error((e as Error).message)}finally{setBusy(false)}}

 return <div className="fade-in">
  <PageTitle title={tr('page.recurringTitle')} description="Daily, weekly or monthly work templates. Generate scheduled tasks safely anytime." action={<div className="page-action"><Btn variant="secondary" disabled={busy} onClick={()=>void run()}><Play size={16}/> Run Due Now</Btn><Btn onClick={()=>setOpen(true)}><Plus size={16}/> New Rule</Btn></div>}/>
  <div className="task-summary">
   <Card><strong>{rules.length}</strong><span>Total Rules</span></Card>
   <Card><strong>{rules.filter((r:any)=>r.active).length}</strong><span>Active</span></Card>
   <Card><strong>{rules.filter((r:any)=>!r.active).length}</strong><span>Paused</span></Card>
   <Card><strong>{rules.filter((r:any)=>r.frequency==='Daily').length}</strong><span>Daily Templates</span></Card>
  </div>
  <Card className="list-panel">
   <div className="list-toolbar">
    <SearchInput value={search} onChange={setSearch} placeholder="Search recurring rules…"/>
    <div className="view-switch" role="tablist" aria-label="Recurring view mode">
     <button type="button" role="tab" aria-selected={view==='cards'} className={view==='cards'?'active':''} onClick={()=>setView('cards')}><Grid2x2 size={14}/><span>Cards</span></button>
     <button type="button" role="tab" aria-selected={view==='table'} className={view==='table'?'active':''} onClick={()=>setView('table')}><Table2 size={14}/><span>Table</span></button>
    </div>
   </div>
   {!filtered.length?(
    <Empty title="No recurring rules yet" action={<Btn onClick={()=>setOpen(true)}><Plus size={16}/> Create Rule</Btn>}/>
   ):view==='cards'?(
    <div className="project-grid">
     {filtered.map((r:any)=>(
      <div className={`project-card-pro ${r.active?'proj-tone-done':'proj-tone-hold'}`} key={r.id}>
       <div className="task-card-pro-head">
        <span className="proj-folder-mini"><Repeat2 size={16}/></span>
        <span className="task-no-chip">{r.frequency}</span>
        <Badge value={r.active?'Active':'Inactive'}/>
       </div>
       <strong className="task-card-pro-title" style={{cursor:'default'}}>{r.title}</strong>
       <div style={{display:'flex',flexWrap:'wrap',gap:10,fontSize:12,color:'var(--ds-text-muted)'}}>
        <span style={{display:'inline-flex',alignItems:'center',gap:5}}><Building2 size={13}/>{unitName(r.unit_id)}</span>
        <span style={{display:'inline-flex',alignItems:'center',gap:5}}><CalendarClock size={13}/>Next: {r.next_run}</span>
       </div>
       <div className="task-card-pro-foot">
        <small style={{fontSize:12,color:'var(--ds-text-muted)'}}>{r.holiday_behavior||'Next Working Day'}</small>
        <Btn variant="secondary" disabled={busy} style={{minHeight:32,padding:'0 12px',fontSize:12}} onClick={()=>void toggle(r.id,!r.active)}>{r.active?<><Pause size={13}/>Pause</>:<><Play size={13}/>Resume</>}</Btn>
       </div>
      </div>
     ))}
    </div>
   ):(
    <div className="responsive-table">
     <table>
      <thead><tr><th className="th-sn">SN</th><th>Task Rule</th><th>Frequency</th><th>Next Run</th><th>Holiday Rule</th><th>Status</th><th style={{textAlign:'right'}}>Action</th></tr></thead>
      <tbody>
       {filtered.map((r:any,idx:number)=>(
        <tr key={r.id} className="click-row">
         <td className="td-sn">{idx+1}</td>
         <td><strong>{r.title}</strong><small>{unitName(r.unit_id)}</small></td>
         <td>{r.frequency}</td>
         <td style={{fontVariantNumeric:'tabular-nums'}}>{r.next_run}</td>
         <td>{r.holiday_behavior||'Next Working Day'}</td>
         <td><Badge value={r.active?'Active':'Inactive'}/></td>
         <td style={{textAlign:'right'}}><Btn variant="secondary" disabled={busy} style={{minHeight:30,padding:'0 12px',fontSize:12}} onClick={()=>void toggle(r.id,!r.active)}>{r.active?'Pause':'Resume'}</Btn></td>
        </tr>
       ))}
      </tbody>
     </table>
    </div>
   )}
   <div className="table-bottom">Showing {filtered.length} of {rules.length} rules</div>
  </Card>
  <Surface open={open} onOpenChange={setOpen} title="New Recurring Task" footer={<><Btn variant="secondary" onClick={()=>setOpen(false)}>Cancel</Btn><Btn form="recurring-form" type="submit" loading={busy}>Save Rule</Btn></>}><form id="recurring-form" onSubmit={create} className="form-stack"><Field label="Workspace"><Select value={form.unit_id||unitId} required onChange={e=>setForm({...form,unit_id:e.target.value})}>{!unitId&&<option value="">Select Workspace</option>}{units.map(u=><option key={u.id} value={u.id}>{u.name}</option>)}</Select></Field><Field label="Task Name"><TextInput required minLength={3} value={form.title} onChange={e=>setForm({...form,title:e.target.value})}/></Field><Field label="Description"><TextArea rows={3} value={form.description} onChange={e=>setForm({...form,description:e.target.value})}/></Field><div className="form-grid"><Field label="Frequency"><Select value={form.frequency} onChange={e=>setForm({...form,frequency:e.target.value})}><option>Daily</option><option>Weekly</option><option>Monthly</option></Select></Field><Field label="First Due Date"><TextInput type="date" required value={form.next_run} onChange={e=>setForm({...form,next_run:e.target.value})}/></Field></div><Field label="On Holiday"><Select value={form.holiday_behavior} onChange={e=>setForm({...form,holiday_behavior:e.target.value})}><option>Next Working Day</option><option>Skip</option></Select></Field><Field label="Assigned User"><Select required value={form.assignee_id} onChange={e=>setForm({...form,assignee_id:e.target.value})}><option value="">Select Staff</option>{users.filter(u=>!form.unit_id||u.unit_memberships?.some(m=>m.unit_id===form.unit_id)).map(u=><option value={u.id} key={u.id}>{u.full_name}</option>)}</Select></Field></form></Surface>
 </div>
}
