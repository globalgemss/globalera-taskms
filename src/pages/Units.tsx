import {useMemo,useState} from 'react'
import {useQuery,useQueryClient} from '@tanstack/react-query'
import {Building2,Plus,Users as People,Grid2x2,Table2,ArrowUpRight} from 'lucide-react'
import {toast} from 'sonner'
import {api,supabase} from '../lib/supabase'
import {useUnit} from '../lib/units'
import {useI18n} from '../lib/i18n'
import {Badge,Btn,Card,Empty,Field,PageTitle,SearchInput,Select,Surface,TextArea,TextInput} from '../components/UI'
import {keys} from '../lib/data'

type Membership={unit_id:string,user_id:string,role:string,status:string}
type ViewMode='cards'|'table'
const VIEW_KEY='taskms_units_view_v1'
function readView():ViewMode{try{const v=localStorage.getItem(VIEW_KEY);if(v==='cards'||v==='table')return v}catch{/*ignore*/}return 'cards'}

export default function Units(){
 const {units,setUnitId}=useUnit(),{t:tr}=useI18n(),query=useQueryClient()
 const {data:people=[]}=useQuery({queryKey:['all-profiles'],queryFn:async()=>{const {data,error}=await supabase.from('profiles').select('id,full_name,user_code').order('full_name');if(error)throw error;return data||[]}})
 const {data:members=[]}=useQuery({queryKey:['all_unit_memberships'],queryFn:async()=>{const{data,error}=await supabase.from('unit_memberships').select('unit_id,user_id,role,status');if(error)throw error;return(data||[]) as Membership[]}})
 const [open,setOpen]=useState(false),[assign,setAssign]=useState(false),[busy,setBusy]=useState(false)
 const [search,setSearch]=useState(''),[view,setViewState]=useState<ViewMode>(()=>readView())
 const [name,setName]=useState(''),[code,setCode]=useState(''),[description,setDescription]=useState(''),[color,setColor]=useState('#2458a6')
 const [selected,setSelected]=useState(''),[person,setPerson]=useState(''),[role,setRole]=useState('staff')
 const setView=(v:ViewMode)=>{setViewState(v);try{localStorage.setItem(VIEW_KEY,v)}catch{/*ignore*/}}
 const active=selected||units[0]?.id||''
 const filtered=useMemo(()=>units.filter(u=>[u.name,u.code,u.description||''].join(' ').toLowerCase().includes(search.toLowerCase())),[units,search])
 const memberCount=(id:string)=>members.filter(m=>m.unit_id===id&&m.status==='Active').length

 async function create(e:React.FormEvent){e.preventDefault();if(busy)return;setBusy(true);try{await api('create_unit',{name,code,description,color});toast.success('Workspace created');setOpen(false);setName('');setCode('');setDescription('');await query.invalidateQueries({queryKey:keys.units})}catch(e){toast.error((e as Error).message)}finally{setBusy(false)}}
 async function setMember(status='Active'){if(!active||!person)return;setBusy(true);try{await api('set_unit_member',{unit_id:active,user_id:person,role,status});toast.success('Workspace access updated');await query.invalidateQueries({queryKey:['all_unit_memberships']});await query.invalidateQueries({queryKey:keys.profiles});}catch(e){toast.error((e as Error).message)}finally{setBusy(false)}}
 async function updateMember(m:Membership,status:string){setSelected(m.unit_id);setPerson(m.user_id);setRole(m.role);setBusy(true);try{await api('set_unit_member',{unit_id:m.unit_id,user_id:m.user_id,role:m.role,status});toast.success('Access updated');await query.invalidateQueries({queryKey:['all_unit_memberships']})}catch(e){toast.error((e as Error).message)}finally{setBusy(false)}}

 return <div className="fade-in">
  <PageTitle title={tr('page.unitsTitle')} description="Create separate workspaces (branches or business lines) inside your company. Projects and tasks live inside each workspace." action={<Btn onClick={()=>setOpen(true)}><Plus size={16}/>New Workspace</Btn>}/>
  <div className="task-summary">
   <Card><strong>{units.length}</strong><span>Total Workspaces</span></Card>
   <Card><strong>{units.filter(u=>u.status==='Active').length}</strong><span>Active</span></Card>
   <Card><strong>{members.filter(m=>m.status==='Active').length}</strong><span>Active Memberships</span></Card>
   <Card><strong>{people.length}</strong><span>Total Users</span></Card>
  </div>
  <Card className="list-panel">
   <div className="list-toolbar">
    <SearchInput value={search} onChange={setSearch} placeholder="Search workspaces by name or code…"/>
    <div className="view-switch" role="tablist" aria-label="Workspace view mode">
     <button type="button" role="tab" aria-selected={view==='cards'} className={view==='cards'?'active':''} onClick={()=>setView('cards')}><Grid2x2 size={14}/><span>Cards</span></button>
     <button type="button" role="tab" aria-selected={view==='table'} className={view==='table'?'active':''} onClick={()=>setView('table')}><Table2 size={14}/><span>Table</span></button>
    </div>
   </div>
   {!filtered.length?(
    <Empty title={units.length?'No matching workspaces':'No workspaces created yet'} action={!units.length?<Btn onClick={()=>setOpen(true)}><Plus size={16}/>Create Workspace</Btn>:undefined}/>
   ):view==='cards'?(
    <div className="project-grid">
     {filtered.map(u=>(
      <div className="project-card-pro" style={{borderLeftColor:u.color||'var(--blue)'}} key={u.id}>
       <div className="task-card-pro-head">
        <span className="proj-folder-mini" style={{background:u.color||'var(--blue)',color:'#fff'}}><Building2 size={17}/></span>
        <span className="task-no-chip">{u.code}</span>
        <Badge value={u.status}/>
       </div>
       <strong className="task-card-pro-title" style={{cursor:'default'}}>{u.name}</strong>
       <p style={{margin:0,fontSize:12,color:'var(--ds-text-muted)',lineHeight:1.5,minHeight:36}}>{u.description||'Business operations workspace'}</p>
       <div className="task-card-pro-foot">
        <small style={{display:'inline-flex',alignItems:'center',gap:5,fontSize:12,color:'var(--ds-text-muted)'}}><People size={14}/> {memberCount(u.id)} members</small>
        <div style={{display:'flex',gap:6}}>
         <button type="button" className="btn btn-ghost" style={{minHeight:32,padding:'0 10px',fontSize:12}} onClick={()=>{setSelected(u.id);setAssign(true)}}>Team</button>
         <button type="button" className="btn btn-secondary" style={{minHeight:32,padding:'0 10px',fontSize:12}} onClick={()=>{setUnitId(u.id);toast.success(u.name+' selected')}}>Open <ArrowUpRight size={13}/></button>
        </div>
       </div>
      </div>
     ))}
    </div>
   ):(
    <div className="responsive-table">
     <table>
      <thead><tr><th className="th-sn">SN</th><th>Workspace</th><th>Code</th><th>Members</th><th>Status</th><th style={{textAlign:'right'}}>Actions</th></tr></thead>
      <tbody>
       {filtered.map((u,idx)=>(
        <tr key={u.id} className="click-row">
         <td className="td-sn">{idx+1}</td>
         <td><span className="assignee-chip"><b className="assignee-chip-dot" style={{background:u.color||'var(--blue)',color:'#fff'}}><Building2 size={12}/></b><span style={{fontSize:14,fontWeight:600,color:'var(--ds-text)'}}>{u.name}</span></span><small>{u.description||'Business operations workspace'}</small></td>
         <td className="mono" style={{fontSize:12}}>{u.code}</td>
         <td style={{fontVariantNumeric:'tabular-nums'}}>{memberCount(u.id)}</td>
         <td><Badge value={u.status}/></td>
         <td><div className="tbl-actions"><button type="button" className="btn btn-ghost" style={{minHeight:30,padding:'0 10px',fontSize:12}} onClick={()=>{setSelected(u.id);setAssign(true)}}>Team</button><button type="button" className="btn btn-secondary" style={{minHeight:30,padding:'0 10px',fontSize:12}} onClick={()=>{setUnitId(u.id);toast.success(u.name+' selected')}}>Open</button></div></td>
        </tr>
       ))}
      </tbody>
     </table>
    </div>
   )}
   <div className="table-bottom">Showing {filtered.length} of {units.length} workspaces</div>
  </Card>
  <Surface open={open} onOpenChange={setOpen} title="Create New Workspace" description="Organize teams, projects, tasks, and permissions by workspace or branch." footer={<><Btn variant="secondary" onClick={()=>setOpen(false)}>Cancel</Btn><Btn type="submit" form="unit-form" loading={busy}>Create Workspace</Btn></>}><form className="form-stack" id="unit-form" onSubmit={create}><Field label="Workspace Name *"><TextInput required minLength={3} placeholder="e.g. Pokhara Branch, Marketing" value={name} onChange={e=>{setName(e.target.value);setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]+/g,'_').slice(0,40))}}/></Field><Field label="Workspace Code *"><TextInput required minLength={2} value={code} onChange={e=>setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9_]/g,''))}/></Field><Field label="Description"><TextArea rows={3} value={description} onChange={e=>setDescription(e.target.value)}/></Field><Field label="Workspace Color"><TextInput type="color" value={color} onChange={e=>setColor(e.target.value)}/></Field></form></Surface>
  <Surface open={assign} onOpenChange={setAssign} title="Workspace Membership" description="Roles apply only within the selected workspace; user account stays unchanged." footer={<Btn variant="secondary" onClick={()=>setAssign(false)}>Close</Btn>}><div className="form-stack"><Field label="Workspace"><Select value={active} onChange={e=>setSelected(e.target.value)}>{units.map(u=><option key={u.id} value={u.id}>{u.name}</option>)}</Select></Field><Field label="Staff / Manager"><Select value={person} onChange={e=>setPerson(e.target.value)}><option value="">Select user</option>{people.map(p=><option key={p.id} value={p.id}>{p.full_name} · {p.user_code}</option>)}</Select></Field><Field label="Workspace Role"><Select value={role} onChange={e=>setRole(e.target.value)}><option value="unit_admin">Unit Admin</option><option value="manager">Manager</option><option value="staff">Staff</option><option value="viewer">Viewer</option></Select></Field><Btn disabled={!person||busy} onClick={()=>void setMember()}>Add / Update Member</Btn><div className="divider"/><h3>Existing access</h3>{members.filter(m=>m.unit_id===active).map(m=><div className="unit-member-row" key={m.user_id}><div><strong>{people.find(p=>p.id===m.user_id)?.full_name||m.user_id.slice(0,8)}</strong><small>{m.role} · {m.status}</small></div><Btn variant="secondary" disabled={busy} onClick={()=>void updateMember(m,m.status==='Active'?'Inactive':'Active')}>{m.status==='Active'?'Disable':'Activate'}</Btn></div>)}</div></Surface>
 </div>
}
