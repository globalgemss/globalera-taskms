import {useEffect,useState,type ReactNode} from 'react'
import {NavLink,useLocation,useNavigate} from 'react-router-dom'
import {LayoutDashboard,ListTodo,Users,FolderKanban,Megaphone,BarChart3,History,Settings,Bell,Menu,X,Plus,LogOut,UserRound,PanelLeftClose,Building2,CalendarDays,Repeat2,Timer,Fingerprint,ShieldCheck,Palette,Check,MessageSquare,Search,ChevronDown,ChevronRight,Globe,Wallet,HardDrive,StickyNote} from 'lucide-react'
import {todayBsLabel} from '../lib/nepaliDate'
import {THEMES,useTheme} from '../lib/theme'
import {useI18n,type I18nKey} from '../lib/i18n'
import {GlobalSearch} from './GlobalSearch'
import {SectionTabs} from './SectionTabs'
import {NoticeBanner} from './NoticeBanner'
import {FloatingChat} from './FloatingChat'
import {useQueryClient,useQuery} from '@tanstack/react-query'
import {useAuth} from '../lib/auth'
import {hasOrgFeature,type OrgFeatureKey} from '../lib/types'
import {useUnit} from '../lib/units'
import {useNotifications} from '../lib/data'
import {supabase,api} from '../lib/supabase'
import {initials,when} from '../lib/utils'
import {toast} from 'sonner'

type NavItem={url:string;labelKey:I18nKey;icon:typeof LayoutDashboard;roles:string[];match?:string[];feature?:OrgFeatureKey}

const dailyMenu:NavItem[]=[
 {url:'/dashboard',labelKey:'nav.dashboard',icon:LayoutDashboard,roles:['admin','manager','staff']},
 {url:'/tasks',labelKey:'nav.tasks',icon:ListTodo,roles:['admin','manager','staff'],match:['/tasks','/work-updates','/followups'],feature:'tasks_projects'},
 {url:'/projects',labelKey:'nav.projects',icon:FolderKanban,roles:['admin','manager','staff'],match:['/projects'],feature:'tasks_projects'},
 {url:'/documents',labelKey:'nav.documents',icon:HardDrive,roles:['admin','manager','staff'],feature:'document_drive'},
 {url:'/notes',labelKey:'nav.notes',icon:StickyNote,roles:['admin','manager','staff'],feature:'notes_voice'},
 {url:'/messages',labelKey:'nav.messages',icon:MessageSquare,roles:['admin','manager','staff'],feature:'team_chat'},
 {url:'/attendance',labelKey:'nav.attendance',icon:Fingerprint,roles:['admin','manager','staff'],match:['/attendance','/time'],feature:'attendance_gps'},
]

const planMenu:NavItem[]=[
 {url:'/calendar',labelKey:'nav.calendar',icon:CalendarDays,roles:['admin','manager','staff'],match:['/calendar','/planning','/holidays'],feature:'calendar_planning'},
 {url:'/notices',labelKey:'nav.notices',icon:Megaphone,roles:['admin','manager','staff'],feature:'notices_board'},
 {url:'/reports',labelKey:'nav.reports',icon:BarChart3,roles:['admin','manager'],feature:'reports_analytics'},
 {url:'/payroll',labelKey:'nav.payroll',icon:Wallet,roles:['admin'],feature:'payroll_rent'},
 {url:'/payroll',labelKey:'nav.payslips',icon:Wallet,roles:['manager','staff'],feature:'payroll_rent'},
]

const adminMenu:NavItem[]=[
 {url:'/team',labelKey:'nav.team',icon:Users,roles:['manager']},
 {url:'/users',labelKey:'nav.users',icon:Users,roles:['admin']},
 {url:'/units',labelKey:'nav.units',icon:Building2,roles:['admin'],feature:'tasks_projects'},
 {url:'/recurring',labelKey:'nav.recurring',icon:Repeat2,roles:['admin'],feature:'calendar_planning'},
 {url:'/activity',labelKey:'nav.activity',icon:History,roles:['admin']},
 {url:'/settings',labelKey:'nav.settings',icon:Settings,roles:['admin','manager','staff']},
]

const ADMIN_PATHS=new Set(adminMenu.map(i=>i.url))

function isGroupMatch(item:NavItem,pathname:string){
 if(item.match)return item.match.some(p=>pathname===p||pathname.startsWith(p+'/'))
 return pathname===item.url||pathname.startsWith(item.url+'/')
}

export function Shell({children}:{children:ReactNode}){
 const{profile}=useAuth(),navigate=useNavigate(),{pathname}=useLocation(),{lang,toggleLang,t}=useI18n()
 const[mobile,setMobile]=useState(false),[collapsed,setCollapsed]=useState(false),[showBell,setShowBell]=useState(false),[showTheme,setShowTheme]=useState(false),[showSearch,setShowSearch]=useState(false),[showAccount,setShowAccount]=useState(false)
 const[adminOpen,setAdminOpen]=useState(()=>ADMIN_PATHS.has(pathname))
 const query=useQueryClient(),{data:notifications=[]}=useNotifications(),{theme,setTheme}=useTheme()
 useEffect(()=>{if(ADMIN_PATHS.has(pathname))setAdminOpen(true)},[pathname])
 useEffect(()=>{const onKey=(e:KeyboardEvent)=>{if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'){e.preventDefault();setShowSearch(s=>!s)}};window.addEventListener('keydown',onKey);return()=>window.removeEventListener('keydown',onKey)},[])
 const {units,unitId,setUnitId}=useUnit()
 const role=profile?.role||'staff'
 const isSA=Boolean(profile?.is_super_admin)
 const orgFeatures=profile?.organization?.features
 const canSee=(m:NavItem)=>m.roles.includes(role)&&(isSA||!m.feature||hasOrgFeature(orgFeatures,m.feature))
 const dailyItems=dailyMenu.filter(canSee)
 const planItems=planMenu.filter(canSee)
 const adminItems=adminMenu.filter(canSee)
 const unread=notifications.filter(n=>!n.read_at)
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
 const renderItem=(m:NavItem)=>(
  <NavLink onClick={()=>setMobile(false)} key={m.url} to={m.url} title={collapsed?t(m.labelKey):undefined} aria-label={t(m.labelKey)} className={`nav-item ${isGroupMatch(m,pathname)?'nav-active':''}`}>
    <m.icon size={19}/><span>{t(m.labelKey)}</span>
    {m.url==='/messages'&&unreadChat>0&&<b style={{marginLeft:'auto',background:'#e95062',color:'#fff',borderRadius:99,fontSize:10,padding:'2px 7px'}}>{unreadChat>9?'9+':unreadChat}</b>}
  </NavLink>
 )
 return <div className={`app-shell ${collapsed?'shell-collapsed':''}`}>
  {mobile&&<button className="sidebar-scrim" aria-label="Close navigation" onClick={()=>setMobile(false)}/>}
  <aside className={`sidebar ${mobile?'sidebar-open':''}`}>
    <div className="sidebar-brand"><div className="brandmark">GE</div><div className="brand-title">{(profile?.organization?.name||'GLOBAL ERA').toUpperCase().slice(0,18)}<span>TASK MANAGEMENT</span></div><button className="icon-button mobile-only" aria-label="Close menu" onClick={()=>setMobile(false)}><X size={21}/></button></div>
    <div className="sidebar-scroll">
      <p className="nav-heading">{t('grp.daily')}</p>
      {dailyItems.map(renderItem)}
      <p className="nav-heading nav-spaced">{t('grp.plan')}</p>
      {planItems.map(renderItem)}
      {role==='staff'?(
        <>{adminItems.map(renderItem)}</>
      ):(
        <>
          <button type="button" className="nav-heading nav-spaced sidebar-group-toggle" onClick={()=>setAdminOpen(o=>!o)} aria-expanded={adminOpen}>
            <span>{t('grp.admin')}</span>
            {adminOpen?<ChevronDown size={13}/>:<ChevronRight size={13}/>}
          </button>
          {adminOpen&&adminItems.map(renderItem)}
        </>
      )}
      {profile?.is_super_admin&&<>
        <p className="nav-heading nav-spaced">{t('grp.platform')}</p>
        <NavLink onClick={()=>setMobile(false)} to="/super-admin" title={collapsed?t('nav.superAdmin'):undefined} className={({isActive})=>`nav-item ${isActive?'nav-active':''}`}><ShieldCheck size={19}/><span>{t('nav.superAdmin')}</span></NavLink>
      </>}
    </div>
  </aside>
  <div className="app-main">
    <header className="topbar">
      <div className="topbar-start">
        <button className="icon-button mobile-only" aria-label="Open menu" onClick={()=>setMobile(true)}><Menu size={22}/></button>
        <button className="icon-button desktop-only collapse-button" aria-label="Toggle sidebar" onClick={()=>setCollapsed(!collapsed)}><PanelLeftClose size={20}/></button>
        <div className="crumb">{t('top.crumb')} <span>/</span> <strong>Global Era TaskMS</strong></div>
      </div>
      <div className="topbar-end">
        <select className="unit-switcher" aria-label="Select business unit" value={unitId} onChange={e=>{setUnitId(e.target.value);navigate('/dashboard')}}>
          {profile?.role==='admin'&&<option value="">{t('top.allWorkspaces')}</option>}
          {units.map(unit=><option key={unit.id} value={unit.id}>{unit.name}</option>)}
        </select>
        <span className="topbar-today">{new Date().toLocaleDateString('en-US',{weekday:'short',month:'short',day:'numeric'})}{todayBsLabel()?` · ${todayBsLabel()}`:''}</span>
        <button type="button" className="lang-toggle" onClick={toggleLang} title={t('top.switchLang')} aria-label={t('top.switchLang')}>
          <Globe size={14}/><span>{lang==='en'?'ने':'EN'}</span>
        </button>
        <button className="icon-button" aria-label={t('top.searchTitle')} title={t('top.searchTitle')} onClick={()=>setShowSearch(true)}><Search size={18}/></button>
        <div className="notification-wrap">
          <button className="icon-button" aria-label={t('top.themeTitle')} title={t('top.themeTitle')} onClick={()=>{setShowTheme(!showTheme);setShowBell(false)}}><Palette size={19}/></button>
          {showTheme&&<><button className="bell-outside" aria-label="Close theme menu" onClick={()=>setShowTheme(false)}/><div className="theme-popover"><div className="notif-heading"><b>Material Theme</b><span>4 presets</span></div><div className="theme-swatch-list">{THEMES.map(th=><button type="button" key={th.id} className={`theme-swatch-row ${theme===th.id?'active':''}`} onClick={()=>{setTheme(th.id);setShowTheme(false)}}><span className="theme-swatch-dot" style={{background:th.primary,boxShadow:`inset 0 0 0 3px ${th.canvas}`}}/><span><strong>{th.name}</strong><small>{th.subtitle}</small></span>{theme===th.id&&<Check size={15}/>}</button>)}</div></div></>}
        </div>
        <div className="notification-wrap">
          <button className="icon-button bell-button" aria-label={`${t('top.notifications')}${unread.length?' '+unread.length+' '+t('top.unread'):''}`} onClick={()=>setShowBell(!showBell)}><Bell size={20}/>{unread.length>0&&<i>{unread.length}</i>}</button>
          {showBell&&<><button className="bell-outside" aria-label="Close notifications" onClick={()=>setShowBell(false)}/><div className="notification-popover"><div className="notif-heading"><b>{t('top.notifications')}</b><span>{unread.length} {t('top.unread')}</span></div>{notifications.slice(0,7).length?notifications.slice(0,7).map(n=><button className={`notification-item ${n.read_at?'':'unread'}`} key={n.id} onClick={()=>{void mark(n.id);setShowBell(false);if(n.task_id)navigate(`/tasks/${n.task_id}`)}}><strong>{n.title}</strong><span>{n.body}</span><small>{when(n.created_at)}</small></button>):<p className="notif-empty">{t('top.caughtUp')}</p>}</div></>}
        </div>
        <div className="notification-wrap">
          <button type="button" className="top-avatar top-avatar-btn" aria-label={profile?.full_name||'Account'} title={profile?.full_name||'Account'} onClick={()=>{setShowAccount(o=>!o);setShowBell(false);setShowTheme(false)}}>{initials(profile?.full_name||'U')}</button>
          {showAccount&&<>
            <button className="bell-outside" aria-label="Close account menu" onClick={()=>setShowAccount(false)}/>
            <div className="account-popover">
              <div className="account-pop-head">
                <div className="avatar account-pop-avatar">{initials(profile?.full_name||'U')}</div>
                <div className="account-pop-meta">
                  <b>{profile?.full_name}</b>
                  <span>{profile?.is_super_admin?'Super Admin':role.charAt(0).toUpperCase()+role.slice(1)} · {profile?.user_code}</span>
                </div>
              </div>
              <button type="button" className="account-pop-item" onClick={()=>{setShowAccount(false);navigate('/settings')}}><Settings size={15}/><span>{t('nav.settings')}</span></button>
              <button type="button" className="account-pop-item account-pop-logout" onClick={()=>{setShowAccount(false);void logout()}}><LogOut size={15}/><span>{t('top.signOut')}</span></button>
            </div>
          </>}
        </div>
      </div>
    </header>
    <NoticeBanner/>
    <main className="main-content"><SectionTabs/>{children}</main>
  </div>
  <nav className="bottom-nav" aria-label="Mobile navigation">
    <NavLink to="/dashboard"><LayoutDashboard size={20}/><span>{t('mob.home')}</span></NavLink>
    <NavLink to="/tasks"><ListTodo size={20}/><span>{t('mob.tasks')}</span></NavLink>
    {role!=='staff'?<button aria-label={t('dash.createTask')} className="bottom-add" onClick={()=>navigate('/tasks?new=1')}><Plus size={23}/></button>:<NavLink to="/messages"><MessageSquare size={20}/><span>{t('mob.chat')}</span></NavLink>}
    <NavLink to="/attendance"><Timer size={20}/><span>{t('mob.time')}</span></NavLink>
    <NavLink to="/settings"><UserRound size={20}/><span>{t('mob.profile')}</span></NavLink>
  </nav>
  <GlobalSearch open={showSearch} onClose={()=>setShowSearch(false)}/>
  <FloatingChat unreadCount={unreadChat}/>
 </div>
}
