import {useEffect,useState,type ReactNode} from 'react'
import {NavLink,useNavigate} from 'react-router-dom'
import {LayoutDashboard,ListTodo,Users,FolderKanban,CalendarClock,Megaphone,BarChart3,History,Settings,Bell,Menu,X,Plus,CheckCheck,LogOut,UserRound,PanelLeftClose,Building2,CalendarDays,Repeat2,Timer,CalendarRange,CalendarOff,Fingerprint,ShieldCheck,Palette,Check,MessageSquare,Search} from 'lucide-react'
import {todayBsLabel} from '../lib/nepaliDate'
import {THEMES,useTheme} from '../lib/theme'
import {GlobalSearch} from './GlobalSearch'
import {useQueryClient} from '@tanstack/react-query'
import {useAuth} from '../lib/auth'
import {useUnit} from '../lib/units'
import {useNotifications} from '../lib/data'
import {useQuery} from '@tanstack/react-query'
import {supabase,api} from '../lib/supabase'
import {initials,when} from '../lib/utils'
import {toast} from 'sonner'
const menu=[
 {url:'/dashboard',label:'Dashboard',icon:LayoutDashboard,roles:['admin','manager','staff']},
 {url:'/tasks',label:'My Tasks & Board',icon:ListTodo,roles:['admin','manager','staff']},
 {url:'/work-updates',label:'Work Updates',icon:CheckCheck,roles:['admin','manager']},
 {url:'/planning',label:'Work Planning',icon:CalendarRange,roles:['admin','manager']},
 {url:'/time',label:'Time Tracking',icon:Timer,roles:['admin','manager','staff']},
 {url:'/attendance',label:'Attendance & Leave',icon:Fingerprint,roles:['admin','manager','staff']},
 {url:'/projects',label:'Projects',icon:FolderKanban,roles:['admin','manager','staff']},
 {url:'/messages',label:'Messages',icon:MessageSquare,roles:['admin','manager','staff']},
 {url:'/calendar',label:'Calendar',icon:CalendarDays,roles:['admin','manager','staff']},
 {url:'/followups',label:'Follow-ups',icon:CalendarClock,roles:['admin','manager','staff']},
 {url:'/notices',label:'Notices',icon:Megaphone,roles:['admin','manager','staff']},
 {url:'/team',label:'My Team',icon:Users,roles:['manager']},
 {url:'/users',label:'Team & Users',icon:Users,roles:['admin']},
 {url:'/units',label:'Workspaces',icon:Building2,roles:['admin']},
 {url:'/holidays',label:'Holiday Management',icon:CalendarOff,roles:['admin']},
 {url:'/recurring',label:'Automation & Recurring',icon:Repeat2,roles:['admin']},
 {url:'/reports',label:'Reports',icon:BarChart3,roles:['admin','manager']},
 {url:'/activity',label:'Audit History',icon:History,roles:['admin']},
 {url:'/settings',label:'My Profile & Security',icon:Settings,roles:['admin','manager','staff']},
]

export function Shell({children}:{children:ReactNode}){
 const{profile}=useAuth(),navigate=useNavigate(),[mobile,setMobile]=useState(false),[collapsed,setCollapsed]=useState(false),[showBell,setShowBell]=useState(false),[showTheme,setShowTheme]=useState(false),[showSearch,setShowSearch]=useState(false),query=useQueryClient(),{data:notifications=[]}=useNotifications(),{theme,setTheme}=useTheme()
 useEffect(()=>{const onKey=(e:KeyboardEvent)=>{if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'){e.preventDefault();setShowSearch(s=>!s)}};window.addEventListener('keydown',onKey);return()=>window.removeEventListener('keydown',onKey)},[])
 const {units,unitId,setUnitId}=useUnit()
 const role=profile?.role||'staff',items=menu.filter(m=>m.roles.includes(role)),unread=notifications.filter(n=>!n.read_at)
 const {data:recentMsgs=[]}=useQuery({queryKey:['chat_unread_probe'],refetchInterval:25_000,enabled:Boolean(profile),queryFn:async()=>{const{data}=await supabase.from('chat_messages').select('id,created_at,sender_id').order('created_at',{ascending:false}).limit(30);return(data||[]) as {id:string;created_at:string;sender_id:string}[]}})
 const unreadChat=recentMsgs.filter(m=>{if(m.sender_id===profile?.id)return false;try{const seen=JSON.parse(localStorage.getItem('taskms_chat_seen_v1')||'{}').__global__||'';return m.created_at>seen}catch{return false}}).length
 useEffect(()=>{setMobile(false)},[navigate])
 useEffect(()=>{
  const channel=supabase.channel(`taskms-${profile?.id}`).on('postgres_changes',{event:'*',schema:'public',table:'tasks'},()=>{void query.invalidateQueries({queryKey:['tasks']})})
   .on('postgres_changes',{event:'*',schema:'public',table:'task_elapsed_clocks'},()=>{void query.invalidateQueries({queryKey:['task_elapsed_clocks']})})
   .on('postgres_changes',{event:'*',schema:'public',table:'task_timers'},()=>{void query.invalidateQueries({queryKey:['task_timers']})})
   .on('postgres_changes',{event:'*',schema:'public',table:'staff_break_intervals'},()=>{void query.invalidateQueries({queryKey:['staff_break_intervals']})})
   .on('postgres_changes',{event:'*',schema:'public',table:'task_timer_events'},()=>{void query.invalidateQueries({queryKey:['timer-events']})})
   .on('postgres_changes',{event:'*',schema:'public',table:'work_achievements'},()=>{void query.invalidateQueries({queryKey:['work_achievements']})})
   .on('postgres_changes',{event:'*',schema:'public',table:'task_notes'},()=>{void query.invalidateQueries({queryKey:['notes']})})
   .on('postgres_changes',{event:'*',schema:'public',table:'notices'},()=>{void query.invalidateQueries({queryKey:['notices']})})
   .on('postgres_changes',{event:'INSERT',schema:'public',table:'notifications',filter:`user_id=eq.${profile?.id}`},()=>{void query.invalidateQueries({queryKey:['notifications']})}).subscribe()
  return()=>{void supabase.removeChannel(channel)}
 },[profile?.id,query])
 async function logout(){await supabase.auth.signOut();query.clear();navigate('/login',{replace:true})}
 async function mark(id:string){
  const prev=query.getQueryData<any[]>(['notifications'])
  query.setQueryData<any[]>(['notifications'],(old=[])=>old.map(n=>n.id===id?{...n,read_at:new Date().toISOString()}:n))
  try{await api('mark_notification_read',{notification_id:id});void query.invalidateQueries({queryKey:['notifications']})}
  catch(e){if(prev)query.setQueryData(['notifications'],prev);toast.error((e as Error).message)}
 }
 return <div className={`app-shell ${collapsed?'shell-collapsed':''}`}>
  {mobile&&<button className="sidebar-scrim" aria-label="Close navigation" onClick={()=>setMobile(false)}/>}
  <aside className={`sidebar ${mobile?'sidebar-open':''}`}>
    <div className="sidebar-brand"><div className="brandmark">GE</div><div className="brand-title">{(profile?.organization?.name||'GLOBAL ERA').toUpperCase().slice(0,18)}<span>TASK MANAGEMENT</span></div><button className="icon-button mobile-only" aria-label="Close menu" onClick={()=>setMobile(false)}><X size={21}/></button></div>
    <div className="sidebar-scroll"><p className="nav-heading">WORKSPACE</p>{items.slice(0,2).map(m=><NavLink onClick={()=>setMobile(false)} key={m.url} to={m.url} className={({isActive})=>`nav-item ${isActive?'nav-active':''}`}><m.icon size={19}/><span>{m.label}</span></NavLink>)}<p className="nav-heading nav-spaced">{role==='staff'?'MY WORK':'MANAGEMENT'}</p>{items.slice(2).map(m=><NavLink onClick={()=>setMobile(false)} key={m.url} to={m.url} className={({isActive})=>`nav-item ${isActive?'nav-active':''}`}><m.icon size={19}/><span>{m.label}</span>{m.url==='/messages'&&unreadChat>0&&<b style={{marginLeft:'auto',background:'#e95062',color:'#fff',borderRadius:99,fontSize:10,padding:'2px 7px'}}>{unreadChat>9?'9+':unreadChat}</b>}</NavLink>)}{profile?.is_super_admin&&<><p className="nav-heading nav-spaced">PLATFORM</p><NavLink onClick={()=>setMobile(false)} to="/super-admin" className={({isActive})=>`nav-item ${isActive?'nav-active':''}`}><ShieldCheck size={19}/><span>Super Admin</span></NavLink></>}</div>
    <div className="sidebar-bottom">
      <div className="sidebar-account-minimal">
        <div className="avatar">{initials(profile?.full_name||'User')}</div>
        <div className="sidebar-user">
          <b>{profile?.full_name}</b>
          <span>{profile?.is_super_admin?'Super Admin':role.charAt(0).toUpperCase()+role.slice(1)} · {profile?.user_code}</span>
        </div>
        <button type="button" onClick={()=>void logout()} className="sidebar-logout-icon" title="Sign out" aria-label="Sign out">
          <LogOut size={17}/>
        </button>
      </div>
    </div>
  </aside>
  <div className="app-main"><header className="topbar"><div className="topbar-start"><button className="icon-button mobile-only" aria-label="Open menu" onClick={()=>setMobile(true)}><Menu size={22}/></button><button className="icon-button desktop-only collapse-button" aria-label="Toggle sidebar" onClick={()=>setCollapsed(!collapsed)}><PanelLeftClose size={20}/></button><div className="crumb">WORKSPACE <span>/</span> <strong>Global Era TaskMS</strong></div></div><div className="topbar-end"><select className="unit-switcher" aria-label="Select business unit" value={unitId} onChange={e=>{setUnitId(e.target.value);navigate('/dashboard')}}>{profile?.role==='admin'&&<option value="">All Workspaces</option>}{units.map(unit=><option key={unit.id} value={unit.id}>{unit.name}</option>)}</select><span className="topbar-today">{new Date().toLocaleDateString('en-US',{weekday:'short',month:'short',day:'numeric'})}{todayBsLabel()?` · ${todayBsLabel()}`:''}</span><button className="icon-button" aria-label="Search (Ctrl+K)" title="Search (Ctrl+K)" onClick={()=>setShowSearch(true)}><Search size={18}/></button><div className="notification-wrap"><button className="icon-button" aria-label="Change theme" title="Change theme" onClick={()=>{setShowTheme(!showTheme);setShowBell(false)}}><Palette size={19}/></button>{showTheme&&<><button className="bell-outside" aria-label="Close theme menu" onClick={()=>setShowTheme(false)}/><div className="theme-popover"><div className="notif-heading"><b>Material Theme</b><span>4 presets</span></div><div className="theme-swatch-list">{THEMES.map(t=><button type="button" key={t.id} className={`theme-swatch-row ${theme===t.id?'active':''}`} onClick={()=>{setTheme(t.id);setShowTheme(false)}}><span className="theme-swatch-dot" style={{background:t.primary,boxShadow:`inset 0 0 0 3px ${t.canvas}`}}/><span><strong>{t.name}</strong><small>{t.subtitle}</small></span>{theme===t.id&&<Check size={15}/>}</button>)}</div></div></>}</div><div className="notification-wrap"><button className="icon-button bell-button" aria-label={`Notifications${unread.length?' '+unread.length+' unread':''}`} onClick={()=>setShowBell(!showBell)}><Bell size={20}/>{unread.length>0&&<i>{unread.length}</i>}</button>{showBell&&<><button className="bell-outside" aria-label="Close notifications" onClick={()=>setShowBell(false)}/><div className="notification-popover"><div className="notif-heading"><b>Notifications</b><span>{unread.length} unread</span></div>{notifications.slice(0,7).length?notifications.slice(0,7).map(n=><button className={`notification-item ${n.read_at?'':'unread'}`} key={n.id} onClick={()=>{void mark(n.id);setShowBell(false);if(n.task_id)navigate(`/tasks/${n.task_id}`)}}><strong>{n.title}</strong><span>{n.body}</span><small>{when(n.created_at)}</small></button>):<p className="notif-empty">You are all caught up.</p>}</div></>}</div><div className="top-avatar">{initials(profile?.full_name||'U')}</div></div></header><main className="main-content">{children}</main></div>
  <nav className="bottom-nav" aria-label="Mobile navigation"><NavLink to="/dashboard"><LayoutDashboard size={20}/><span>Home</span></NavLink><NavLink to="/tasks"><ListTodo size={20}/><span>Tasks</span></NavLink>{role!=='staff'?<button aria-label="Create task" className="bottom-add" onClick={()=>navigate('/tasks?new=1')}><Plus size={23}/></button>:<NavLink to="/followups"><CalendarClock size={20}/><span>Follow-up</span></NavLink>}<NavLink to="/time"><Timer size={20}/><span>Timer</span></NavLink><NavLink to="/settings"><UserRound size={20}/><span>Profile</span></NavLink></nav>
  <GlobalSearch open={showSearch} onClose={()=>setShowSearch(false)}/>
 </div>
}