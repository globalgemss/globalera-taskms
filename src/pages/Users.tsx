import {useState} from 'react'
import {useNavigate} from 'react-router-dom'
import {Copy,Download,KeyRound,Link2,MoreHorizontal,Plus,Printer,RefreshCw,Shield,ExternalLink,LayoutList,LayoutGrid,UsersRound,Building2,CheckCircle2,AlertCircle,Camera,MessageSquare,ListTodo,CheckCheck} from 'lucide-react'
import {QRCodeSVG} from 'qrcode.react'
import {toast} from 'sonner'
import {useQuery,useQueryClient} from '@tanstack/react-query'
import {useProfiles,useDepartments,useTasks,keys} from '../lib/data'
import {useUnit} from '../lib/units'
import {useAuth} from '../lib/auth'
import {DAY_OPTIONS,getEffectiveDuty,parseOffDays} from '../lib/duty'
import {useI18n} from '../lib/i18n'
import {api,supabase,uploadEvidenceFile} from '../lib/supabase'
import type {Profile} from '../lib/types'
import {Badge,Btn,Card,Empty,Field,Loader,PageTitle,SearchInput,Select,Surface,TextInput,TextArea} from '../components/UI'
import {dateLabel,initials,isOverdue,todayNP} from '../lib/utils'

type UserForm={full_name:string,email:string,phone:string,alternate_phone:string,address:string,joining_date:string,designation:string,role:string,department_id:string,manager_id:string,unit_id:string,unit_ids:string[],duty_start_time:string,duty_end_time:string,weekly_off_days:string}
type UsersView='people'|'cards'|'table'
type ProfileTab='tasks'|'done'|'overview'|'security'|'workspaces'|'timeline'
const USERS_VIEW_KEY='taskms_users_view_v2'
function readUsersView():UsersView{try{const v=localStorage.getItem(USERS_VIEW_KEY);if(v==='people'||v==='cards'||v==='table')return v}catch{/*ignore*/}return 'people'}
const roleColor=(role:string)=>role==='admin'?'#2563eb':role==='manager'?'#d97706':'#059669'
const blank=(ds='10:00',de='17:00',off='6'):UserForm=>({full_name:'',email:'',phone:'',alternate_phone:'',address:'',joining_date:'',designation:'',role:'staff',department_id:'',manager_id:'',unit_id:'',unit_ids:[],duty_start_time:ds,duty_end_time:de,weekly_off_days:off})
const isInternal=(email:string)=>email.endsWith('@example.invalid')
export default function Users(){
 const nav=useNavigate()
 const {units,unitId}=useUnit(),{t:tr}=useI18n(),{profile:me}=useAuth()
 const orgDuty=getEffectiveDuty(null,me?.organization)
 const {data:users=[],isLoading,error}=useProfiles()
 const {data:tasks=[]}=useTasks()
 const {data:departments=[]}=useDepartments()
 const today=todayNP()
 const {data:presentIds=new Set<string>()}=useQuery({
  queryKey:['attendance_today_ids',today],
  queryFn:async()=>{
   const {data}=await supabase.from('attendance').select('user_id').eq('work_date',today)
   return new Set(((data||[]) as {user_id:string}[]).map(r=>r.user_id))
  },
  refetchInterval:30_000,
 })
 const query=useQueryClient()
 const [search,setSearch]=useState(''),[role,setRole]=useState('All'),[status,setStatus]=useState('All')
 const [view,setViewState]=useState<UsersView>(()=>readUsersView())
 const setView=(v:UsersView)=>{setViewState(v);try{localStorage.setItem(USERS_VIEW_KEY,v)}catch{/*ignore*/}}
 const [uploadingAvatar,setUploadingAvatar]=useState(false)
 const [addOpen,setAddOpen]=useState(false),[form,setForm]=useState<UserForm>(()=>blank(orgDuty.start,orgDuty.end,orgDuty.offDays.join(','))),[busy,setBusy]=useState(false),[formError,setFormError]=useState('')
 const [departmentName,setDepartmentName]=useState(''),[creatingDepartment,setCreatingDepartment]=useState(false),[newDepartment,setNewDepartment]=useState(false)
 const [details,setDetails]=useState<Profile|null>(null),[editOpen,setEditOpen]=useState(false)
 const [editUser,setEditUser]=useState({full_name:'',phone:'',alternate_phone:'',address:'',joining_date:'',designation:'',status:'Active',department_id:'',manager_id:'',duty_start_time:'10:00',duty_end_time:'17:00',weekly_off_days:'6'})
 const [qrToken,setQrToken]=useState(''),[qrName,setQrName]=useState(''),[qrCode,setQrCode]=useState(''),[qrOpen,setQrOpen]=useState(false)
 const [tempSecret,setTempSecret]=useState(''),[tempKind,setTempKind]=useState<'pin'|'password'>('pin')
 const [note,setNote]=useState(''),[notePrivacy,setNotePrivacy]=useState('User'),[timelineFilter,setTimelineFilter]=useState('All'),[profileTab,setProfileTab]=useState<ProfileTab>('tasks')
 async function uploadAvatar(u:Profile,file:File|undefined){
  if(!file)return
  setUploadingAvatar(true)
  try{
   const up=await uploadEvidenceFile(file)
   await api('set_profile_avatar',{user_id:u.id,avatar_url:up.url})
   setDetails(d=>d&&d.id===u.id?{...d,avatar_url:up.url}:d)
   await query.invalidateQueries({queryKey:keys.profiles})
   toast.success('Profile photo updated!')
  }catch(err){toast.error((err as Error).message)}finally{setUploadingAvatar(false)}
 }
 const userTasks=(uid:string)=>tasks.filter(x=>x.task_assignees?.some(a=>a.user_id===uid))
 const renderAvatar=(u:Profile,size=44,dotSize=11)=>{
  const c=roleColor(u.role)
  const isHere=presentIds.has(u.id)
  return <span className="person-avatar-wrap" style={{width:size,height:size}}>
   {u.avatar_url?<img src={u.avatar_url} alt={u.full_name} className="person-avatar-img" style={{boxShadow:`0 0 0 2px ${c}55`}}/>:<span className="person-avatar-fallback" style={{background:`${c}20`,color:c,boxShadow:`0 0 0 2px ${c}44`,fontSize:Math.max(12,Math.round(size*0.32))}}>{initials(u.full_name)}</span>}
   <span className={`person-status-dot ${isHere?'dot-online':'dot-offline'}`} style={{width:dotSize,height:dotSize}} title={isHere?'Present Today':'Not Checked In'}/>
  </span>
 }
 const {data:userTimeline=[]}=useQuery({queryKey:['user-timeline',details?.id],enabled:!!details,queryFn:async()=>{const{data,error}=await supabase.from('user_timeline').select('*').eq('user_id',details!.id).order('created_at',{ascending:false}).limit(80);if(error)throw error;return data||[]}})
 const filtered=users.filter(u=>(role==='All'||u.role===role)&&(status==='All'||u.status===status)&&[u.full_name,u.user_code,u.email,u.phone||'',u.designation||''].join(' ').toLowerCase().includes(search.toLowerCase()))
 const mutate=(name:keyof UserForm,value:string)=>setForm(f=>({...f,[name]:value}))
 function showQR(token:string,name:string,code:string){setQrToken(token);setQrName(name);setQrCode(code);setQrOpen(true)}
 function qrLink(token:string){return `${window.location.origin}/u/${token}`}
 function openAdd(){const initUnit=unitId||units[0]?.id||'';setForm({...blank(),unit_id:initUnit,unit_ids:initUnit?[initUnit]:[]});setFormError('');setNewDepartment(false);setTempSecret('');setAddOpen(true)}
 async function create(e:React.FormEvent){
  e.preventDefault();if(busy)return
  setBusy(true);setFormError('')
  try{
   if(form.full_name.trim().length<2)throw Error('Full name must have at least 2 characters')
   if(form.role!=='staff'&&!form.email.trim())throw Error('Email is required for Admin and Manager')
   const response=await api<{user:Profile,link_token?:string,temporary_pin?:string,temporary_password?:string}>('create_user',form)
   toast.success(`${response.user.full_name} created successfully`)
   await query.invalidateQueries({queryKey:keys.profiles})
   setAddOpen(false);setForm(blank())
   if(response.temporary_pin){setTempKind('pin');setTempSecret(response.temporary_pin)}
   else if(response.temporary_password){setTempKind('password');setTempSecret(response.temporary_password)}
   if(response.link_token)showQR(response.link_token,response.user.full_name,response.user.user_code)
  }catch(err){const message=(err as Error).message;setFormError(message);toast.error(message)}finally{setBusy(false)}
 }
 async function addDepartment(){
  if(!departmentName.trim())return
  setCreatingDepartment(true)
  try{
   const r=await api<{department:{id:string,name:string}}>('create_department',{name:departmentName.trim(),unit_id:form.unit_id||unitId})
   await query.invalidateQueries({queryKey:keys.departments})
   setForm(f=>({...f,department_id:r.department.id}))
   setDepartmentName('');setNewDepartment(false);toast.success('Department created')
  }catch(e){toast.error((e as Error).message)}finally{setCreatingDepartment(false)}
 }
 async function action(name:string,user:Profile){
  if(busy)return
  if(name==='rotate_link'&&!window.confirm(`Generate a new QR for ${user.full_name}? The old QR will stop working.`))return
  if(name==='reset_pin'&&!window.confirm(`Reset PIN for ${user.full_name}?`))return
  if(name==='admin_reset_password'&&!window.confirm(`Reset password for ${user.full_name}? Existing sessions will be signed out.`))return
  if(name==='toggle'&&!window.confirm(`${user.status==='Active'?'Deactivate':'Activate'} ${user.full_name}?`))return
  setBusy(true)
  try{
   if(name==='get_link'||name==='rotate_link'){
    const r=await api<{link_token:string,temporary_pin?:string,restored?:boolean}>(name,{user_id:user.id})
    if(r.temporary_pin){setTempKind('pin');setTempSecret(r.temporary_pin);toast.success('QR access activated. Copy the temporary PIN once.')}
    showQR(r.link_token,user.full_name,user.user_code)
    if(name==='rotate_link')toast.success('New QR generated; old QR revoked')
   }
   if(name==='reset_pin'){
    const r=await api<{temporary_pin:string}>('reset_pin',{user_id:user.id})
    setTempSecret(r.temporary_pin);setTempKind('pin');toast.success('Temporary PIN generated')
   }
   if(name==='admin_reset_password'){
    const r=await api<{temporary_password:string}>('admin_reset_password',{user_id:user.id})
    setTempSecret(r.temporary_password);setTempKind('password');toast.success('Temporary password generated')
   }
   if(name==='toggle'){
    const next=user.status==='Active'?'Inactive':'Active'
    await api('update_user',{user_id:user.id,status:next})
    toast.success(`User ${next.toLowerCase()}`)
    await query.invalidateQueries({queryKey:keys.profiles})
    setDetails(null)
   }
  }catch(e){toast.error((e as Error).message)}finally{setBusy(false)}
 }
 function editProfile(u:Profile){const d=getEffectiveDuty(u,me?.organization);setEditUser({full_name:u.full_name,phone:u.phone||'',alternate_phone:u.alternate_phone||'',address:u.address||'',joining_date:u.joining_date||'',designation:u.designation||'',status:u.status,department_id:u.department_id||'',manager_id:u.manager_id||'',duty_start_time:d.start,duty_end_time:d.end,weekly_off_days:d.offDays.join(',')});setEditOpen(true)}
 async function saveEdit(e:React.FormEvent){e.preventDefault();if(!details||busy)return;setBusy(true)
  try{await api('update_user',{user_id:details.id,...editUser});toast.success('Profile updated');await query.invalidateQueries({queryKey:keys.profiles});void query.invalidateQueries({queryKey:['user-timeline',details.id]});setDetails({...details,...editUser});setEditOpen(false)}
  catch(e){toast.error((e as Error).message)}finally{setBusy(false)}
 }
 async function saveNote(e:React.FormEvent){e.preventDefault();if(!details||!note.trim()||busy)return;setBusy(true)
  try{await api('add_user_note',{user_id:details.id,note,visibility:notePrivacy});toast.success('Note added');setNote('');void query.invalidateQueries({queryKey:['user-timeline',details.id]})}
  catch(e){toast.error((e as Error).message)}finally{setBusy(false)}
 }
 function copy(value:string){void navigator.clipboard.writeText(value).then(()=>toast.success('Copied')).catch(()=>toast.error('Copy failed'))}
 function downloadQR(){const svg=document.getElementById('taskms-qr') as SVGSVGElement|null;if(!svg)return;const xml=new XMLSerializer().serializeToString(svg),blob=new Blob([xml],{type:'image/svg+xml'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=`taskms-${qrCode}.svg`;a.click();URL.revokeObjectURL(url)}
 return <div className="fade-in">
  <PageTitle title={tr('page.usersTitle')} description={tr('page.usersDesc')} action={<Btn onClick={openAdd}><Plus size={17}/> Add User</Btn>}/>
  <div className="team-onboard"><div className="team-onboard-symbol"><UsersRound size={27}/></div><div><h3>Manage your entire team here</h3><p>Add Staff without an email address, issue a personal QR + PIN, and assign their first task. Admin and Manager accounts use email and password.</p></div><Btn variant="secondary" onClick={openAdd}><Plus size={16}/> Add team member</Btn></div>
  <div className="task-summary"><Card><strong>{users.length}</strong><span>Total Users</span></Card><Card><strong>{users.filter(u=>u.status==='Active').length}</strong><span>Active Users</span></Card><Card><strong>{users.filter(u=>u.role==='manager').length}</strong><span>Managers</span></Card><Card><strong>{users.filter(u=>u.role==='staff').length}</strong><span>Staff Members</span></Card></div>
  <Card className="list-panel"><div className="list-toolbar"><SearchInput value={search} onChange={setSearch} placeholder="Search name, ID, phone or role…"/><Select aria-label="User role filter" value={role} onChange={e=>setRole(e.target.value)}><option value="All">All Roles</option><option value="admin">Admin</option><option value="manager">Manager</option><option value="staff">Staff</option></Select><Select aria-label="User status filter" value={status} onChange={e=>setStatus(e.target.value)}><option value="All">All Status</option><option value="Active">Active</option><option value="Inactive">Inactive</option><option value="Suspended">Suspended</option></Select><div className="view-switch" role="tablist" aria-label="User view mode"><button type="button" role="tab" aria-selected={view==='people'} className={view==='people'?'active':''} onClick={()=>setView('people')}><UsersRound size={14}/><span>People</span></button><button type="button" role="tab" aria-selected={view==='cards'} className={view==='cards'?'active':''} onClick={()=>setView('cards')}><LayoutGrid size={14}/><span>Cards</span></button><button type="button" role="tab" aria-selected={view==='table'} className={view==='table'?'active':''} onClick={()=>setView('table')}><LayoutList size={14}/><span>Table</span></button></div></div>
  {isLoading?<Loader/>:error?<div className="error-box">{(error as Error).message}</div>:!filtered.length?<Empty title={users.length?'No matching users':'No team members added yet'} description="Create a team member to start assigning tasks." action={<Btn onClick={openAdd}><Plus size={16}/> Add first user</Btn>}/>:view==='people'?<div className="people-grid">{filtered.map(u=>{const activeCount=userTasks(u.id).filter(x=>!['Completed','Cancelled'].includes(x.status)).length;return <button key={u.id} type="button" className="person-card" onClick={()=>{setDetails(u);setProfileTab('tasks')}}>{renderAvatar(u,78,16)}<div className="person-card-name">{u.full_name}</div><div className="person-card-role">{u.designation||u.role}</div><div className="person-card-chips"><Badge value={activeCount>0?'In Progress':'Slate'}>{activeCount} active</Badge><Badge value={presentIds.has(u.id)?'Completed':'Slate'}>{presentIds.has(u.id)?'Present':'Offline'}</Badge></div></button>})}</div>:view==='cards'?<div className="user-cards">{filtered.map(u=><button key={u.id} className={`user-card user-card-pro user-tone-${u.role}`} onClick={()=>{setDetails(u);setProfileTab('tasks')}}><div className="user-card-top">{renderAvatar(u,46,12)}<Badge value={u.status}/></div><h3>{u.full_name}</h3><p>{u.designation||u.role}</p><div className="user-card-meta"><span>{u.user_code}</span><span>{u.departments?.name||'General'}</span></div><div className="user-card-bottom"><span>{isInternal(u.email)?'QR + PIN access':u.email}</span><MoreHorizontal size={19}/></div></button>)}</div>:<div className="responsive-table"><table><thead><tr><th className="th-sn">SN</th><th>Team Member</th><th>Role</th><th>Department</th><th>Status</th><th>Access</th><th/></tr></thead><tbody>{filtered.map((u,idx)=><tr className="click-row" key={u.id} tabIndex={0} onClick={()=>{setDetails(u);setProfileTab('tasks')}} onKeyDown={e=>{if(e.key==='Enter'){setDetails(u);setProfileTab('tasks')}}}><td className="td-sn">{idx+1}</td><td><span className="assignee-chip">{renderAvatar(u,32,10)}<span style={{fontSize:13,fontWeight:600,color:'var(--ds-text)'}}>{u.full_name}</span></span><small>{u.user_code} · {u.phone||u.designation||''}</small></td><td><Badge value={u.role}/></td><td>{u.departments?.name||'General'}</td><td><Badge value={u.status}/></td><td>{u.role==='staff'?'QR + PIN':'Email + Password'}</td><td><MoreHorizontal size={18}/></td></tr>)}</tbody></table></div>}<div className="table-bottom">Showing {filtered.length} of {users.length} team members</div></Card>
  <Surface title="Add Team Member" description="Set up secure access and a new staff profile in one step." open={addOpen} onOpenChange={v=>!busy&&setAddOpen(v)} footer={<><Btn variant="secondary" disabled={busy} onClick={()=>setAddOpen(false)}>Cancel</Btn><Btn loading={busy} disabled={busy} form="create-user" type="submit"><CheckCircle2 size={16}/> Create User</Btn></>}>
   <form id="create-user" className="form-stack" onSubmit={create}><Field label="Primary Workspace *"><Select required value={form.unit_id} onChange={e=>{const id=e.target.value;setForm(f=>({...f,unit_id:id,unit_ids:id?[...new Set([id,...f.unit_ids])]:f.unit_ids}))}}><option value="">Select Workspace</option>{units.map(u=><option key={u.id} value={u.id}>{u.name}</option>)}</Select></Field>
    {units.length>1&&<Field label="Additional Workspaces (optional)" hint="Allow this team member to work in multiple workspaces."><div className="checkbox-list">{units.map(u=><label className="check-member" key={u.id}><input type="checkbox" checked={form.unit_id===u.id||form.unit_ids.includes(u.id)} disabled={form.unit_id===u.id} onChange={e=>setForm(f=>({...f,unit_ids:e.target.checked?[...new Set([...f.unit_ids,u.id])]:f.unit_ids.filter(x=>x!==u.id)}))}/><span><strong>{u.name}</strong><small>{form.unit_id===u.id?'Primary workspace':'Additional access'}</small></span></label>)}</div></Field>}
    <div className="add-user-method"><Shield size={21}/><div><b>{form.role==='staff'?'Staff · QR + 4-digit PIN':'Email + strong password'}</b><small>{form.role==='staff'?'Email optional. Generate a secure personal link and PIN instantly.':'A valid email is required; a one-time password is generated.'}</small></div></div>
    {formError&&<div className="error-box" role="alert"><AlertCircle size={17}/> {formError}</div>}
    <div className="form-grid"><Field label="Full name *"><TextInput required minLength={2} placeholder="Name of the team member" value={form.full_name} onChange={e=>mutate('full_name',e.target.value)}/></Field><Field label="Role *"><Select value={form.role} onChange={e=>mutate('role',e.target.value)}><option value="staff">Staff — QR + PIN</option><option value="manager">Manager — Email / Password</option><option value="admin">Admin — Email / Password</option></Select></Field><Field label={form.role==='staff'?'Email (optional)':'Email address *'} hint={form.role==='staff'?'Leave blank for QR-only staff account. An internal login identity is created automatically.':undefined}><TextInput type="email" required={form.role!=='staff'} placeholder="name@example.com" value={form.email} onChange={e=>mutate('email',e.target.value)}/></Field><Field label="Mobile number"><TextInput type="tel" placeholder="98XXXXXXXX" value={form.phone} onChange={e=>mutate('phone',e.target.value)}/></Field><Field label="Alternate number"><TextInput type="tel" value={form.alternate_phone} onChange={e=>mutate('alternate_phone',e.target.value)}/></Field><Field label="Designation"><TextInput placeholder="Trainer / Staff / Supervisor" value={form.designation} onChange={e=>mutate('designation',e.target.value)}/></Field><Field label="Joining date"><TextInput type="date" value={form.joining_date} onChange={e=>mutate('joining_date',e.target.value)}/></Field><Field label="Department"><Select value={form.department_id} onChange={e=>mutate('department_id',e.target.value)}><option value="">General</option>{departments.filter(d=>d.unit_id===(form.unit_id||unitId)).map(d=><option key={d.id} value={d.id}>{d.name}</option>)}</Select><button type="button" className="inline-action" onClick={()=>setNewDepartment(x=>!x)}><Building2 size={15}/> {newDepartment?'Cancel new department':'Create department'}</button></Field><Field label="Reporting Manager"><Select value={form.manager_id} onChange={e=>mutate('manager_id',e.target.value)}><option value="">Not assigned</option>{users.filter(u=>u.role==='manager'||u.role==='admin').map(u=><option key={u.id} value={u.id}>{u.full_name}</option>)}</Select></Field></div>
    {newDepartment&&<div className="department-create"><TextInput value={departmentName} onChange={e=>setDepartmentName(e.target.value)} placeholder="New department name"/><Btn type="button" variant="secondary" disabled={creatingDepartment||!departmentName.trim()} loading={creatingDepartment} onClick={()=>void addDepartment()}><Plus size={15}/> Save Department</Btn></div>}
    <Field label="Address"><TextArea rows={2} value={form.address} onChange={e=>mutate('address',e.target.value)} placeholder="Current address / location"/></Field>
    <div className="qv-cell" style={{background:'var(--ds-surface-subtle)'}}>
     <small style={{fontWeight:600,marginBottom:8,display:'block'}}>Duty Time / Shift (NPT) · Pre-filled with company default ({orgDuty.label})</small>
     <div className="form-grid" style={{marginBottom:10}}>
      <Field label="Duty Start"><TextInput type="time" value={form.duty_start_time} onChange={e=>mutate('duty_start_time',e.target.value)}/></Field>
      <Field label="Duty End"><TextInput type="time" value={form.duty_end_time} onChange={e=>mutate('duty_end_time',e.target.value)}/></Field>
     </div>
     <div style={{display:'flex',flexWrap:'wrap',gap:6,alignItems:'center'}}>
      <span className="muted" style={{fontSize:12,marginRight:4}}>Weekly Off:</span>
      {DAY_OPTIONS.map(x=>{const offs=parseOffDays(form.weekly_off_days);const active=offs.includes(x.d);return <button key={x.d} type="button" className={`duty-day-pill ${active?'active':''}`} onClick={()=>{const next=active?offs.filter(d=>d!==x.d):[...offs,x.d].sort();mutate('weekly_off_days',next.join(','))}}>{x.en}</button>})}
     </div>
    </div>
   </form>
  </Surface>
  <Surface size="wide" title="Person Profile & Responsibilities" description={details?`${details.user_code} · ${details.designation||details.role}`:undefined} open={!!details} onOpenChange={v=>{if(!v){setDetails(null);setProfileTab('tasks')}}}>
   {details&&(()=>{
    const allMyTasks=userTasks(details.id)
    const activeList=allMyTasks.filter(x=>!['Completed','Cancelled'].includes(x.status))
    const doneList=allMyTasks.filter(x=>x.status==='Completed')
    const overdueCount=activeList.filter(isOverdue).length
    const isHere=presentIds.has(details.id)
    return <div className="form-stack">
     <div className={`project-card-pro user-tone-${details.role}`} style={{flexDirection:'row',alignItems:'center',justifyContent:'space-between',flexWrap:'wrap',gap:14,padding:'18px 20px'}}>
      <div style={{display:'flex',alignItems:'center',gap:14,minWidth:0}}>
       {renderAvatar(details,68,15)}
       <div style={{minWidth:0}}>
        <h2 style={{margin:'0 0 4px',fontSize:20,fontWeight:700,color:'var(--ds-text)'}}>{details.full_name}</h2>
        <div style={{display:'flex',alignItems:'center',gap:6,flexWrap:'wrap'}}>
         <span className="task-no-chip">{details.user_code}</span>
         <Badge value={details.role}/>
         <Badge value={isHere?'Completed':'Slate'}>{isHere?'Present Today':'Not Checked In'}</Badge>
        </div>
       </div>
      </div>
      <div style={{display:'flex',gap:6,flexWrap:'wrap'}}>
       <label className="btn btn-secondary" style={{cursor:uploadingAvatar?'wait':'pointer',minHeight:36,padding:'0 12px',fontSize:12}}>
        <Camera size={14}/> {uploadingAvatar?'Uploading…':'Photo (R2)'}
        <input type="file" hidden accept="image/png,image/jpeg,image/webp" disabled={uploadingAvatar} onChange={e=>{const f=e.target.files?.[0];e.target.value='';void uploadAvatar(details,f)}}/>
       </label>
       <Btn variant="secondary" style={{minHeight:36,padding:'0 12px',fontSize:12}} onClick={()=>{setDetails(null);nav('/messages')}}><MessageSquare size={14}/> Message</Btn>
       <Btn style={{minHeight:36,padding:'0 12px',fontSize:12}} onClick={()=>{setDetails(null);nav('/tasks?new=1')}}><Plus size={14}/> Assign Task</Btn>
      </div>
     </div>

     <div className="task-summary" style={{marginBottom:0}}>
      <Card className="kpi-accent-blue"><strong>{activeList.length}</strong><span>Active Tasks</span></Card>
      <Card className="kpi-accent-amber"><strong>{overdueCount}</strong><span>Overdue</span></Card>
      <Card className="kpi-accent-green"><strong>{doneList.length}</strong><span>Completed</span></Card>
      <Card><strong>{isHere?'Present':'Offline'}</strong><span>Today Status</span></Card>
     </div>

     <div className="section-tabs" role="tablist" aria-label="User profile tabs" style={{marginBottom:4}}>
      <button type="button" role="tab" aria-selected={profileTab==='tasks'} className={`section-tab ${profileTab==='tasks'?'section-tab-active':''}`} style={{border:0,cursor:'pointer'}} onClick={()=>setProfileTab('tasks')}><ListTodo size={14}/><span>Responsibilities ({activeList.length})</span></button>
      <button type="button" role="tab" aria-selected={profileTab==='done'} className={`section-tab ${profileTab==='done'?'section-tab-active':''}`} style={{border:0,cursor:'pointer'}} onClick={()=>setProfileTab('done')}><CheckCheck size={14}/><span>Completed ({doneList.length})</span></button>
      <button type="button" role="tab" aria-selected={profileTab==='overview'} className={`section-tab ${profileTab==='overview'?'section-tab-active':''}`} style={{border:0,cursor:'pointer'}} onClick={()=>setProfileTab('overview')}>Overview</button>
      <button type="button" role="tab" aria-selected={profileTab==='security'} className={`section-tab ${profileTab==='security'?'section-tab-active':''}`} style={{border:0,cursor:'pointer'}} onClick={()=>setProfileTab('security')}>Access & Security</button>
      <button type="button" role="tab" aria-selected={profileTab==='workspaces'} className={`section-tab ${profileTab==='workspaces'?'section-tab-active':''}`} style={{border:0,cursor:'pointer'}} onClick={()=>setProfileTab('workspaces')}>Workspaces</button>
      <button type="button" role="tab" aria-selected={profileTab==='timeline'} className={`section-tab ${profileTab==='timeline'?'section-tab-active':''}`} style={{border:0,cursor:'pointer'}} onClick={()=>setProfileTab('timeline')}>Notes</button>
     </div>

     {profileTab==='tasks'&&(
      <div className="form-stack" style={{gap:8,maxHeight:300,overflowY:'auto'}}>
       {activeList.length?activeList.map(x=>(
        <button key={x.id} type="button" className="qv-cell" style={{display:'flex',alignItems:'center',justifyContent:'space-between',gap:12,cursor:'pointer',textAlign:'left',width:'100%'}} onClick={()=>{setDetails(null);nav(`/tasks/${x.id}`)}}>
         <div style={{minWidth:0,flex:1}}>
          <b style={{display:'block',overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}}>{x.title}</b>
          <small style={{margin:0}}>{x.task_no} · Due: {x.due_date?dateLabel(x.due_date):'Flexible'}</small>
         </div>
         <div style={{display:'grid',justifyItems:'end',gap:4,flex:'none'}}>
          <Badge value={isOverdue(x)?'Overdue':x.status}/>
          <div className="progress-inline" style={{minWidth:80}}><span><i style={{width:`${x.progress}%`}}/></span><small>{x.progress}%</small></div>
         </div>
        </button>
       )):<Empty title="No active tasks" description="Assign a task to track this person's responsibilities."/>}
      </div>
     )}

     {profileTab==='done'&&(
      <div className="form-stack" style={{gap:8,maxHeight:300,overflowY:'auto'}}>
       {doneList.length?doneList.map(x=>(
        <button key={x.id} type="button" className="qv-cell" style={{display:'flex',alignItems:'center',justifyContent:'space-between',gap:12,cursor:'pointer',textAlign:'left',width:'100%'}} onClick={()=>{setDetails(null);nav(`/tasks/${x.id}`)}}>
         <div style={{minWidth:0,flex:1}}>
          <b style={{display:'block',overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}}>✅ {x.title}</b>
          <small style={{margin:0}}>{x.task_no}</small>
         </div>
         <small style={{flex:'none'}}>{x.completed_at?dateLabel(x.completed_at):'Completed'}</small>
        </button>
       )):<Empty title="No completed tasks yet" description="Completed tasks will appear here automatically."/>}
      </div>
     )}

     {profileTab==='overview'&&(
      <div className="qv-grid" style={{marginBottom:0}}>
       <div className="qv-cell"><small><Shield size={13}/> Access Method</small><b>{isInternal(details.email)?'QR + 4-digit PIN (staff)':details.email}</b></div>
       <div className="qv-cell"><small><UsersRound size={13}/> Designation / Role</small><b>{details.designation||details.role}</b></div>
       <div className="qv-cell"><small>Phone</small><b>{details.phone||'—'}</b></div>
       <div className="qv-cell"><small>Alternate Phone</small><b>{details.alternate_phone||'—'}</b></div>
       <div className="qv-cell"><small><Building2 size={13}/> Department</small><b>{details.departments?.name||'General'}</b></div>
       <div className="qv-cell"><small>Joining Date</small><b>{details.joining_date?dateLabel(details.joining_date):'—'}</b></div>
       <div className="qv-cell"><small>Duty Time / Shift</small><b>{getEffectiveDuty(details,me?.organization).label}{getEffectiveDuty(details,me?.organization).isCustom?' (Custom)':' (Default)'}</b></div>
       <div className="qv-cell" style={{gridColumn:'1 / -1',display:'flex',justifyContent:'space-between',alignItems:'center',gap:10}}>
        <div><small>Address / Location</small><b>{details.address||'—'}</b></div>
        <Btn variant="secondary" onClick={()=>editProfile(details)}>Edit Profile</Btn>
       </div>
      </div>
     )}

     {profileTab==='security'&&(
      <div className="form-stack">
       <div className="add-user-method">
        <Shield size={20}/>
        <div>
         <b>{details.role==='staff'?'QR Code + 4-digit PIN Authentication':'Email + Strong Password Authentication'}</b>
         <small>{details.role==='staff'?'Share the personal QR link separately from the temporary PIN.':'Admin can issue a one-time password reset at any time.'}</small>
        </div>
       </div>
       <div className="action-grid">
        {details.role==='staff'?(
         <>
          <Btn variant="secondary" onClick={()=>void action('get_link',details)} loading={busy}><Link2 size={16}/> Show QR / Link</Btn>
          <Btn variant="secondary" onClick={()=>void action('reset_pin',details)} loading={busy}><KeyRound size={16}/> Reset PIN</Btn>
          <Btn variant="secondary" onClick={()=>void action('rotate_link',details)} loading={busy}><RefreshCw size={16}/> Regenerate QR</Btn>
         </>
        ):(
         <Btn variant="secondary" onClick={()=>void action('admin_reset_password',details)} loading={busy}><KeyRound size={16}/> Reset Password</Btn>
        )}
        <Btn variant={details.status==='Active'?'danger':'secondary'} onClick={()=>void action('toggle',details)} loading={busy}><Shield size={16}/>{details.status==='Active'?'Deactivate Account':'Activate Account'}</Btn>
       </div>
      </div>
     )}

     {profileTab==='workspaces'&&(
      <div className="checkbox-list" style={{maxHeight:320}}>
       {units.map(u=>{
        const mem=details.unit_memberships?.find(m=>m.unit_id===u.id&&m.status==='Active')
        return <label className="check-member" key={u.id}>
         <input type="checkbox" checked={Boolean(mem)} disabled={busy} onChange={async e=>{setBusy(true);try{const targetRole=details.role==='admin'?'unit_admin':details.role==='manager'?'manager':'staff';await api('set_unit_member',{unit_id:u.id,user_id:details.id,role:mem?.role||targetRole,status:e.target.checked?'Active':'Inactive'});toast.success(e.target.checked?`Added to ${u.name}`:`Removed from ${u.name}`);await query.invalidateQueries({queryKey:keys.profiles});setDetails(d=>d?{...d,unit_memberships:[...(d.unit_memberships||[]).filter(m=>m.unit_id!==u.id),{unit_id:u.id,role:mem?.role||targetRole,status:e.target.checked?'Active':'Inactive'}]}:d)}catch(err){toast.error((err as Error).message)}finally{setBusy(false)}}}/>
         <span><strong>{u.name}</strong><small>{mem?`${mem.role} · Active`:'No access'}</small></span>
        </label>
       })}
      </div>
     )}

     {profileTab==='timeline'&&(
      <div>
       <form onSubmit={saveNote} className="user-note-form" style={{marginTop:0}}>
        <TextInput required value={note} placeholder="Add a profile note…" onChange={e=>setNote(e.target.value)}/>
        <Select aria-label="Note visibility" value={notePrivacy} onChange={e=>setNotePrivacy(e.target.value)}><option value="User">User visible</option><option value="Admin">Admin only</option></Select>
        <Btn loading={busy} type="submit">Add Note</Btn>
       </form>
       <div className="v33-user-timeline-filters">{['All','Notes','Activity'].map(f=><button type="button" key={f} className={timelineFilter===f?'active':''} onClick={()=>setTimelineFilter(f)}>{f}</button>)}</div>
       <div className="user-timeline">
        {userTimeline.filter(x=>timelineFilter==='All'||(timelineFilter==='Notes'?x.entry_type==='Note':x.entry_type!=='Note')).map(x=>(
         <div key={x.id}><span className="tiny-timeline-dot"/><div><b>{x.entry_type}</b><p>{x.description}</p><small>{dateLabel(x.created_at)} · {x.visibility} · {users.find(u=>u.id===x.actor_id)?.full_name||'System'}</small></div></div>
        ))}
        {!userTimeline.length&&<p className="muted">No timeline entries yet.</p>}
       </div>
      </div>
     )}
    </div>
   })()}
  </Surface>
  <Surface title="Edit User Profile" open={editOpen} onOpenChange={setEditOpen} footer={<><Btn variant="secondary" onClick={()=>setEditOpen(false)}>Cancel</Btn><Btn type="submit" form="edit-user-form" loading={busy}>Save Changes</Btn></>}><form id="edit-user-form" className="form-stack" onSubmit={saveEdit}><div className="form-grid"><Field label="Full Name"><TextInput required minLength={2} value={editUser.full_name} onChange={e=>setEditUser({...editUser,full_name:e.target.value})}/></Field><Field label="Phone"><TextInput type="tel" value={editUser.phone} onChange={e=>setEditUser({...editUser,phone:e.target.value})}/></Field><Field label="Alternate Phone"><TextInput type="tel" value={editUser.alternate_phone} onChange={e=>setEditUser({...editUser,alternate_phone:e.target.value})}/></Field><Field label="Designation"><TextInput value={editUser.designation} onChange={e=>setEditUser({...editUser,designation:e.target.value})}/></Field><Field label="Joining date"><TextInput type="date" value={editUser.joining_date} onChange={e=>setEditUser({...editUser,joining_date:e.target.value})}/></Field><Field label="Status"><Select value={editUser.status} onChange={e=>setEditUser({...editUser,status:e.target.value})}><option>Active</option><option>Inactive</option><option>Suspended</option></Select></Field><Field label="Department"><Select value={editUser.department_id} onChange={e=>setEditUser({...editUser,department_id:e.target.value})}><option value="">General</option>{departments.filter(d=>d.unit_id===(form.unit_id||unitId)).map(d=><option key={d.id} value={d.id}>{d.name}</option>)}</Select></Field><Field label="Reporting Manager"><Select value={editUser.manager_id} onChange={e=>setEditUser({...editUser,manager_id:e.target.value})}><option value="">Not assigned</option>{users.filter(u=>u.id!==details?.id&&(u.role==='admin'||u.role==='manager')).map(u=><option key={u.id} value={u.id}>{u.full_name}</option>)}</Select></Field></div><Field label="Address"><TextArea rows={2} value={editUser.address} onChange={e=>setEditUser({...editUser,address:e.target.value})}/></Field><div className="qv-cell" style={{background:'var(--ds-surface-subtle)'}}><small style={{fontWeight:600,marginBottom:8,display:'block'}}>Duty Time / Shift (NPT)</small><div className="form-grid" style={{marginBottom:10}}><Field label="Duty Start"><TextInput type="time" value={editUser.duty_start_time} onChange={e=>setEditUser({...editUser,duty_start_time:e.target.value})}/></Field><Field label="Duty End"><TextInput type="time" value={editUser.duty_end_time} onChange={e=>setEditUser({...editUser,duty_end_time:e.target.value})}/></Field></div><div style={{display:'flex',flexWrap:'wrap',gap:6,alignItems:'center'}}><span className="muted" style={{fontSize:12,marginRight:4}}>Weekly Off:</span>{DAY_OPTIONS.map(x=>{const offs=parseOffDays(editUser.weekly_off_days);const active=offs.includes(x.d);return <button key={x.d} type="button" className={`duty-day-pill ${active?'active':''}`} onClick={()=>{const next=active?offs.filter(d=>d!==x.d):[...offs,x.d].sort();setEditUser({...editUser,weekly_off_days:next.join(',')})}}>{x.en}</button>})}</div></div></form></Surface>
  <Surface title="Staff Access QR" description="Scan this QR to open the personal dashboard. The PIN is separate." size="compact" open={qrOpen} onOpenChange={v=>{setQrOpen(v);if(!v){setTempSecret('');setQrToken('')}}}><div className="qr-print-area"><b>GLOBAL ERA TASKMS</b><h3>{qrName}</h3><p>{qrCode}</p><div className="qr-image">{qrToken&&<QRCodeSVG id="taskms-qr" value={qrLink(qrToken)} size={214} marginSize={2}/>}</div><small>Scan to access the Task Dashboard</small></div>{tempSecret&&tempKind==='pin'&&<div className="qr-private-pin"><small>Private temporary PIN — share separately, never print on the QR card</small><strong>{tempSecret}</strong><Btn variant="secondary" onClick={()=>copy(tempSecret)}><Copy size={15}/>Copy PIN</Btn></div>}<div className="qr-actions"><Btn variant="secondary" onClick={()=>copy(qrLink(qrToken))}><Copy size={16}/> Copy Link</Btn><Btn variant="secondary" onClick={downloadQR}><Download size={16}/> SVG</Btn><Btn variant="secondary" onClick={()=>window.print()}><Printer size={16}/> Print</Btn><Btn variant="secondary" onClick={()=>window.open(qrLink(qrToken),'_blank','noopener,noreferrer')}><ExternalLink size={16}/> Open</Btn></div></Surface>
  <Surface size="compact" title="Temporary credentials" open={Boolean(tempSecret)&&!qrOpen} onOpenChange={v=>!v&&setTempSecret('')}><div className="temporary-secret"><small>Copy this {tempKind} now. It will not be shown again.</small><strong>{tempSecret}</strong><Btn onClick={()=>copy(tempSecret)}><Copy size={16}/> Copy {tempKind==='pin'?'PIN':'Password'}</Btn></div></Surface>
 </div>
}