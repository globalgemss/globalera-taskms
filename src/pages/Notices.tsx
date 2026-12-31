import {useMemo,useState} from 'react'
import {Megaphone,Plus,Eye,EyeOff,Check,CalendarDays,Sparkles,Grid2x2,Table2,Palette,Clock3,Building2,FolderKanban} from 'lucide-react'
import {useQueryClient} from '@tanstack/react-query'
import {toast} from 'sonner'
import {useAuth} from '../lib/auth'
import {useUnit} from '../lib/units'
import {useDepartments,useNotices,useProfiles,useProjects,keys} from '../lib/data'
import {api} from '../lib/supabase'
import {Badge,Btn,Card,Empty,Field,Loader,PageTitle,SearchInput,Select,Surface,TextArea,TextInput} from '../components/UI'
import {dateLabel,todayNP} from '../lib/utils'

type DisplayStyle='fixed'|'scroll'|'card'|'hidden'
type ViewMode='cards'|'table'
type FilterMode='all'|'active'|'scheduled'|'expired'|'hidden'

const COLOR_PRESETS=[
 {name:'Royal Blue',bg:'#1d4ed8',fg:'#ffffff'},
 {name:'Emerald Info',bg:'#047857',fg:'#ffffff'},
 {name:'Amber Alert',bg:'#b45309',fg:'#ffffff'},
 {name:'Crimson Urgent',bg:'#b91c1c',fg:'#ffffff'},
 {name:'Dark Slate',bg:'#0f172a',fg:'#f8fafc'},
]

const STYLE_LABELS:Record<DisplayStyle,string>={
 fixed:'Fixed Banner',
 scroll:'Scroll Ticker',
 card:'Card Only',
 hidden:'Hidden / Draft',
}

export default function Notices(){
 const{profile}=useAuth(),{unitId,units}=useUnit(),{data:notices=[],isLoading}=useNotices(),{data:users=[]}=useProfiles(),{data:departments=[]}=useDepartments(),{data:projects=[]}=useProjects(),query=useQueryClient()
 const[open,setOpen]=useState(false),[busy,setBusy]=useState(false),[search,setSearch]=useState(''),[view,setView]=useState<ViewMode>('cards'),[filter,setFilter]=useState<FilterMode>('all')
 const[aiTopic,setAiTopic]=useState(''),[aiBusy,setAiBusy]=useState(false)
 const[form,setForm]=useState({
  unit_id:'',project_id:'',title:'',message:'',priority:'Normal',
  target_type:'all',target_user_id:'',target_department_id:'',target_manager_id:'',
  start_date:'',end_date:'',start_time:'',end_time:'',
  bg_color:'#1d4ed8',text_color:'#ffffff',display_style:'scroll' as DisplayStyle,
 })

 const today=todayNP()
 function statusOf(n:any):FilterMode{
  if(!n.is_active||n.display_style==='hidden')return 'hidden'
  if(n.start_date&&n.start_date>today)return 'scheduled'
  if(n.end_date&&n.end_date<today)return 'expired'
  return 'active'
 }

 const activeCount=notices.filter(n=>statusOf(n)==='active').length
 const filtered=useMemo(()=>notices.filter((n:any)=>{
  const st=statusOf(n)
  if(filter!=='all'&&st!==filter)return false
  return [n.title,n.message,n.priority].join(' ').toLowerCase().includes(search.toLowerCase())
 }),[notices,filter,search,today])

 async function create(e:React.FormEvent){
  e.preventDefault();setBusy(true)
  try{
   await api('create_notice',{...form,unit_id:form.unit_id||unitId,project_id:form.project_id||null})
   toast.success(form.display_style==='hidden'?'Notice saved as draft':'Notice published!')
   query.invalidateQueries({queryKey:keys.notices})
   setOpen(false)
   setForm({unit_id:'',project_id:'',title:'',message:'',priority:'Normal',target_type:'all',target_user_id:'',target_department_id:'',target_manager_id:'',start_date:'',end_date:'',start_time:'',end_time:'',bg_color:'#1d4ed8',text_color:'#ffffff',display_style:'scroll'})
  }catch(ex){toast.error((ex as Error).message)}finally{setBusy(false)}
 }
 async function read(id:string){try{await api('read_notice',{notice_id:id});query.invalidateQueries({queryKey:keys.notices})}catch(ex){toast.error((ex as Error).message)}}
 async function toggle(id:string,is_active:boolean){setBusy(true);try{await api('toggle_notice',{notice_id:id,is_active});toast.success('Notice updated');query.invalidateQueries({queryKey:keys.notices})}catch(ex){toast.error((ex as Error).message)}finally{setBusy(false)}}
 async function aiDraft(){if(!aiTopic.trim()||aiBusy)return;setAiBusy(true);try{const r=await api<{draft:{title?:string;message?:string;priority?:string}}>('ai_draft_notice',{topic:aiTopic,language:'ne'});setForm(f=>({...f,title:r.draft.title||f.title,message:r.draft.message||f.message,priority:r.draft.priority||f.priority}));toast.success('AI draft ready — check Live Preview!')}catch(ex){toast.error((ex as Error).message)}finally{setAiBusy(false)}}

 const targetUnit=form.unit_id||unitId||units[0]?.id||''
 const targetProjects=projects.filter(p=>p.unit_id===targetUnit)
 const unitName=(id?:string|null)=>units.find(u=>u.id===id)?.name||'All'

 return <div className="fade-in">
  <PageTitle
   title="Notice Center"
   description="Create live-preview announcements with custom colors, scrolling banners, targeting & schedules."
   action={profile?.role!=='staff'?<Btn onClick={()=>{setForm(f=>({...f,unit_id:unitId||units[0]?.id||''}));setOpen(true)}}><Plus size={17}/>New Notice</Btn>:undefined}
  />

  <div className="task-summary">
   <Card className="kpi-accent-blue"><strong>{notices.length}</strong><span>Total Notices</span></Card>
   <Card className="kpi-accent-green"><strong>{activeCount}</strong><span>Active Now</span></Card>
   <Card className="kpi-accent-amber"><strong>{notices.filter((n:any)=>n.display_style==='scroll'&&n.is_active).length}</strong><span>Scrolling Banners</span></Card>
   <Card><strong>{notices.filter(n=>n.notice_reads?.some(r=>r.user_id===profile?.id)).length}</strong><span>Read by Me</span></Card>
  </div>

  <Card className="list-panel">
   <div className="list-toolbar">
    <SearchInput value={search} onChange={setSearch} placeholder="Search notices…"/>
    <Select aria-label="Filter status" value={filter} onChange={e=>setFilter(e.target.value as FilterMode)}>
     <option value="all">All Status</option>
     <option value="active">Active</option>
     <option value="scheduled">Scheduled</option>
     <option value="expired">Expired</option>
     <option value="hidden">Hidden / Draft</option>
    </Select>
    <div className="view-switch" role="tablist" aria-label="Notice view mode">
     <button type="button" role="tab" aria-selected={view==='cards'} className={view==='cards'?'active':''} onClick={()=>setView('cards')}><Grid2x2 size={14}/><span>Cards</span></button>
     <button type="button" role="tab" aria-selected={view==='table'} className={view==='table'?'active':''} onClick={()=>setView('table')}><Table2 size={14}/><span>Table</span></button>
    </div>
   </div>

   {isLoading?<Loader/>:!filtered.length?(
    <Empty title="No matching notices" description="Publish a notice with custom colors and scrolling banner."/>
   ):view==='cards'?(
    <div className="notice-list">
     {filtered.map((n:any)=>{
      const seen=n.notice_reads?.some((r:any)=>r.user_id===profile?.id)
      const st=statusOf(n)
      const bg=n.bg_color||undefined
      return <Card key={n.id} className={`notice-card notice-border-${(n.priority||'normal').toLowerCase()}`} style={bg?{borderLeftColor:bg,borderLeftWidth:4}:undefined}>
       <div className="notice-card-top">
        <div style={{display:'flex',gap:6,flexWrap:'wrap',alignItems:'center'}}>
         <Badge value={n.priority}/>
         <Badge value={st==='active'?'Completed':st==='hidden'?'Slate':st==='expired'?'Overdue':'Pending'}>{STYLE_LABELS[(n.display_style||'card') as DisplayStyle]||'Card Only'}</Badge>
        </div>
        <span className="notice-date"><CalendarDays size={13}/> {dateLabel(n.created_at)}</span>
       </div>
       {bg&&<div style={{display:'inline-flex',alignItems:'center',gap:6,marginTop:10,padding:'3px 9px',borderRadius:99,background:bg,color:n.text_color||'#fff',fontSize:11,fontWeight:600}}><Megaphone size={11}/> Banner Style</div>}
       <h3>{n.title}</h3>
       <p>{n.message}</p>
       <div className="att-card-meta" style={{marginBottom:8}}>
        <span><Building2 size={12}/> {unitName(n.unit_id)}</span>
        <span><Clock3 size={12}/> {n.end_date?`Until ${dateLabel(n.end_date)}${n.end_time?` ${n.end_time}`:''}`:'No end date'}</span>
       </div>
       <div className="notice-card-actions">
        <span style={{fontSize:11,textTransform:'capitalize',color:'var(--ds-text-muted)'}}>Audience: {String(n.target_type||'all').replace('_',' ')}</span>
        <div>
         {profile?.role!=='staff'?(
          <Btn variant="secondary" disabled={busy} style={{minHeight:32,padding:'0 10px',fontSize:12}} onClick={()=>void toggle(n.id,!n.is_active)}>{n.is_active?<EyeOff size={14}/>:<Eye size={14}/>} {n.is_active?'Hide':'Show'}</Btn>
         ):!seen?(
          <Btn variant="secondary" style={{minHeight:32,padding:'0 10px',fontSize:12}} onClick={()=>void read(n.id)}><Check size={14}/> Mark Read</Btn>
         ):<span className="read-label"><Check size={14}/> Read</span>}
        </div>
       </div>
      </Card>
     })}
    </div>
   ):(
    <div className="responsive-table">
     <table>
      <thead><tr><th className="th-sn">SN</th><th>Notice</th><th>Style</th><th>Workspace</th><th>Priority</th><th>Valid Until</th><th>Status</th><th style={{textAlign:'right'}}>Action</th></tr></thead>
      <tbody>
       {filtered.map((n:any,idx:number)=>{
        const st=statusOf(n)
        return <tr key={n.id} className="click-row">
         <td className="td-sn">{idx+1}</td>
         <td><strong>{n.title}</strong><small>{n.message.slice(0,65)}</small></td>
         <td><span style={{display:'inline-flex',alignItems:'center',gap:5,fontSize:12}}><span style={{width:10,height:10,borderRadius:3,background:n.bg_color||'#1d4ed8'}}/>{STYLE_LABELS[(n.display_style||'card') as DisplayStyle]||'Card'}</span></td>
         <td>{unitName(n.unit_id)}</td>
         <td><Badge value={n.priority}/></td>
         <td>{n.end_date?dateLabel(n.end_date):'—'}</td>
         <td><Badge value={st==='active'?'Completed':st==='expired'?'Overdue':st==='scheduled'?'Pending':'Slate'}>{st}</Badge></td>
         <td style={{textAlign:'right'}}>{profile?.role!=='staff'&&<Btn variant="secondary" disabled={busy} style={{minHeight:30,padding:'0 10px',fontSize:12}} onClick={()=>void toggle(n.id,!n.is_active)}>{n.is_active?'Hide':'Show'}</Btn>}</td>
        </tr>
       })}
      </tbody>
     </table>
    </div>
   )}
   <div className="table-bottom">Showing {filtered.length} of {notices.length} notices</div>
  </Card>

  {/* Live Preview Notice Studio Modal */}
  <Surface
   open={open}
   onOpenChange={setOpen}
   size="wide"
   title="Notice Studio — Live Preview"
   description="Customize colors, scroll/fixed display motion, audience targeting & time window."
   footer={<><Btn variant="secondary" onClick={()=>setOpen(false)}>Cancel</Btn><Btn form="new-notice" type="submit" loading={busy}><Megaphone size={16}/> {form.display_style==='hidden'?'Save Draft':'Publish Notice'}</Btn></>}
  >
   <div className="notice-studio-grid">
    <form id="new-notice" className="form-stack" onSubmit={create}>
     <div className="add-user-method" style={{padding:12}}>
      <div style={{flex:1}}>
       <b style={{fontSize:13}}><Sparkles size={13}/> Gemini AI Drafter</b>
       <div style={{display:'flex',gap:8,marginTop:6}}>
        <TextInput placeholder="e.g. माघे संक्रान्ति बिदा सूचना" value={aiTopic} onChange={e=>setAiTopic(e.target.value)}/>
        <Btn type="button" variant="secondary" loading={aiBusy} onClick={()=>void aiDraft()}>Draft</Btn>
       </div>
      </div>
     </div>

     <div className="form-grid">
      <Field label="Workspace *">
       <Select required value={targetUnit} onChange={e=>setForm({...form,unit_id:e.target.value,project_id:''})}>
        {units.map(u=><option key={u.id} value={u.id}>{u.name}</option>)}
       </Select>
      </Field>
      <Field label="Project (optional)">
       <Select value={form.project_id} onChange={e=>setForm({...form,project_id:e.target.value})}>
        <option value="">All Projects in Workspace</option>
        {targetProjects.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}
       </Select>
      </Field>
     </div>

     <Field label="Notice Title *"><TextInput required placeholder="e.g. भोलि बिहान ९ बजे मिटिङ" value={form.title} onChange={e=>setForm({...form,title:e.target.value})}/></Field>
     <Field label="Message *"><TextArea required rows={3} placeholder="सूचनाको पूरा विवरण लेख्नुहोस्…" value={form.message} onChange={e=>setForm({...form,message:e.target.value})}/></Field>

     <div className="form-grid">
      <Field label="Display Style">
       <Select value={form.display_style} onChange={e=>setForm({...form,display_style:e.target.value as DisplayStyle})}>
        <option value="scroll">Scroll Ticker (दायाँ → बायाँ)</option>
        <option value="fixed">Fixed Top Banner (स्थिर)</option>
        <option value="card">Card Only (Notice भित्र मात्र)</option>
        <option value="hidden">Hidden / Draft (नदेखाउने)</option>
       </Select>
      </Field>
      <Field label="Priority">
       <Select value={form.priority} onChange={e=>setForm({...form,priority:e.target.value})}>
        <option>Normal</option><option>Important</option><option>Urgent</option>
       </Select>
      </Field>
     </div>

     <div className="field">
      <span className="field-label"><Palette size={13} style={{verticalAlign:'middle',marginRight:4}}/>Color Presets & Custom</span>
      <div style={{display:'flex',flexWrap:'wrap',gap:6,alignItems:'center',marginTop:4}}>
       {COLOR_PRESETS.map(p=>(
        <button key={p.name} type="button" title={p.name} onClick={()=>setForm(f=>({...f,bg_color:p.bg,text_color:p.fg}))} style={{width:26,height:26,borderRadius:7,background:p.bg,border:form.bg_color===p.bg?'2.5px solid var(--ds-text)':'1px solid var(--ds-border)',cursor:'pointer'}}/>
       ))}
       <label style={{display:'inline-flex',alignItems:'center',gap:5,fontSize:11,color:'var(--ds-text-muted)',marginLeft:6}}>BG <input type="color" value={form.bg_color} onChange={e=>setForm({...form,bg_color:e.target.value})} style={{width:28,height:26,border:0,padding:0,background:'transparent',cursor:'pointer'}}/></label>
       <label style={{display:'inline-flex',alignItems:'center',gap:5,fontSize:11,color:'var(--ds-text-muted)'}}>Text <input type="color" value={form.text_color} onChange={e=>setForm({...form,text_color:e.target.value})} style={{width:28,height:26,border:0,padding:0,background:'transparent',cursor:'pointer'}}/></label>
      </div>
     </div>

     <div className="form-grid">
      <Field label="Audience">
       <Select value={form.target_type} onChange={e=>setForm({...form,target_type:e.target.value})}>
        <option value="all">All Users</option>
        <option value="department">Department</option>
        <option value="manager_team">Manager Team</option>
        <option value="user">Selected User</option>
       </Select>
      </Field>
      {form.target_type==='user'&&<Field label="Select User"><Select required value={form.target_user_id} onChange={e=>setForm({...form,target_user_id:e.target.value})}><option value="">Choose User</option>{users.map(u=><option key={u.id} value={u.id}>{u.full_name}</option>)}</Select></Field>}
      {form.target_type==='department'&&<Field label="Department"><Select required value={form.target_department_id} onChange={e=>setForm({...form,target_department_id:e.target.value})}><option value="">Choose Department</option>{departments.map(d=><option key={d.id} value={d.id}>{d.name}</option>)}</Select></Field>}
      {form.target_type==='manager_team'&&<Field label="Manager"><Select required value={form.target_manager_id} onChange={e=>setForm({...form,target_manager_id:e.target.value})}><option value="">Choose Manager</option>{users.filter(u=>u.role==='manager').map(u=><option key={u.id} value={u.id}>{u.full_name}</option>)}</Select></Field>}
     </div>

     <div className="form-grid">
      <Field label="Start Date"><TextInput type="date" value={form.start_date} onChange={e=>setForm({...form,start_date:e.target.value})}/></Field>
      <Field label="Start Time"><TextInput type="time" value={form.start_time} onChange={e=>setForm({...form,start_time:e.target.value})}/></Field>
      <Field label="End Date"><TextInput type="date" value={form.end_date} min={form.start_date||undefined} onChange={e=>setForm({...form,end_date:e.target.value})}/></Field>
      <Field label="End Time"><TextInput type="time" value={form.end_time} onChange={e=>setForm({...form,end_time:e.target.value})}/></Field>
     </div>
    </form>

    {/* RIGHT: Real-time Live Preview Pane */}
    <aside className="notice-preview-pane">
     <div className="notice-preview-label">LIVE PREVIEW · {STYLE_LABELS[form.display_style]}</div>
     {form.display_style==='hidden'?(
      <div className="qv-desc" style={{textAlign:'center'}}>Hidden / Draft mode — users will not see this notice until activated.</div>
     ):(
      <div className={`global-notice-banner ${form.display_style==='scroll'?'gnb-scroll':'gnb-fixed'}`} style={{background:form.bg_color,color:form.text_color,borderRadius:10}}>
       <Megaphone size={15} className="gnb-icon"/>
       <div className="gnb-track">
        {form.display_style==='scroll'?(
         <div className="gnb-marquee">
          <span><strong>{form.title||'Notice Title'}</strong> — {form.message||'Your announcement message will scroll smoothly here.'}</span>
          <span aria-hidden="true"><strong>{form.title||'Notice Title'}</strong> — {form.message||'Your announcement message will scroll smoothly here.'}</span>
         </div>
        ):(
         <div className="gnb-static"><strong>{form.title||'Notice Title'}:</strong> {form.message||'Your announcement message will appear fixed here.'}</div>
        )}
       </div>
      </div>
     )}

     <div className="notice-preview-label" style={{marginTop:18}}>CARD PREVIEW</div>
     <div className="notice-card card" style={{borderLeftColor:form.bg_color,borderLeftWidth:4,padding:16}}>
      <div className="notice-card-top"><Badge value={form.priority}/><span className="notice-date">{STYLE_LABELS[form.display_style]}</span></div>
      <h3 style={{margin:'10px 0 6px',fontSize:16}}>{form.title||'Notice Title Preview'}</h3>
      <p style={{margin:'0 0 10px',fontSize:13,lineHeight:1.6,color:'var(--ds-text-secondary)'}}>{form.message||'Your formatted notice text will appear cleanly inside the Notice Center card.'}</p>
      <div className="att-card-meta">
       <span><Building2 size={12}/> {unitName(targetUnit)}</span>
       {form.project_id&&<span><FolderKanban size={12}/> {targetProjects.find(p=>p.id===form.project_id)?.name}</span>}
       <span><Clock3 size={12}/> {form.end_date?`Until ${form.end_date}`:'No end date'}</span>
      </div>
     </div>
    </aside>
   </div>
  </Surface>
 </div>
}
