import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'

export type Lang = 'en' | 'ne'

const KEY = 'taskms_lang_v1'

export function readStoredLang(): Lang {
  try {
    const v = localStorage.getItem(KEY)
    if (v === 'ne' || v === 'en') return v
  } catch { /* ignore */ }
  return 'en'
}

const dict = {
  // Groups
  'grp.daily': { en: 'DAILY WORK', ne: 'दैनिक काम' },
  'grp.plan': { en: 'PLAN & TRACK', ne: 'तालिका र रिपोर्ट' },
  'grp.admin': { en: 'ADMINISTRATION', ne: 'व्यवस्थापन' },
  'grp.platform': { en: 'PLATFORM', ne: 'प्लेटफर्म' },

  // Sidebar primary items
  'nav.dashboard': { en: 'Dashboard', ne: 'गृहपृष्ठ' },
  'nav.tasks': { en: 'Tasks', ne: 'कामहरू' },
  'nav.projects': { en: 'Projects', ne: 'प्रोजेक्ट' },
  'nav.messages': { en: 'Messages', ne: 'सन्देश' },
  'nav.attendance': { en: 'Attendance & Time', ne: 'हाजिरी र समय' },
  'nav.calendar': { en: 'Calendar & Plan', ne: 'पात्रो र योजना' },
  'nav.notices': { en: 'Notices', ne: 'सूचना' },
  'nav.reports': { en: 'Reports', ne: 'रिपोर्ट' },

  // Admin / secondary items
  'nav.team': { en: 'My Team', ne: 'मेरो टोली' },
  'nav.users': { en: 'Team & Users', ne: 'कर्मचारी र प्रयोगकर्ता' },
  'nav.units': { en: 'Workspaces', ne: 'विभाग (Workspaces)' },
  'nav.recurring': { en: 'Automation', ne: 'अटोमेसन' },
  'nav.activity': { en: 'Audit History', ne: 'गतिविधि इतिहास' },
  'nav.settings': { en: 'Settings', ne: 'सेटिङ' },
  'nav.superAdmin': { en: 'Super Admin', ne: 'सुपर एडमिन' },

  // Section tabs
  'tab.tasks': { en: 'Tasks & Board', ne: 'काम र बोर्ड' },
  'tab.workUpdates': { en: 'Work Updates', ne: 'कामको प्रगति' },
  'tab.followups': { en: 'Follow-ups', ne: 'फलो-अप' },
  'tab.attendance': { en: 'Attendance & Leave', ne: 'हाजिरी र बिदा' },
  'tab.time': { en: 'Time Tracking', ne: 'समय ट्र्याकिङ' },
  'tab.calendar': { en: 'Calendar', ne: 'पात्रो' },
  'tab.planning': { en: 'Work Planning', ne: 'कार्य योजना' },
  'tab.holidays': { en: 'Holidays', ne: 'बिदा सूची' },

  // Bottom nav
  'mob.home': { en: 'Home', ne: 'गृहपृष्ठ' },
  'mob.tasks': { en: 'Tasks', ne: 'काम' },
  'mob.chat': { en: 'Chat', ne: 'सन्देश' },
  'mob.time': { en: 'Time', ne: 'समय' },
  'mob.profile': { en: 'Profile', ne: 'प्रोफाइल' },

  // Topbar
  'top.allWorkspaces': { en: 'All Workspaces', ne: 'सबै विभागहरू' },
  'top.searchTitle': { en: 'Search (Ctrl+K)', ne: 'खोज्नुहोस् (Ctrl+K)' },
  'top.themeTitle': { en: 'Change theme', ne: 'थिम बदल्नुहोस्' },
  'top.notifications': { en: 'Notifications', ne: 'सूचनाहरू' },
  'top.unread': { en: 'unread', ne: 'नपढिएको' },
  'top.caughtUp': { en: 'You are all caught up.', ne: 'सबै सूचनाहरू हेरिसक्नुभयो।' },
  'top.signOut': { en: 'Sign out', ne: 'लगआउट' },
  'top.switchLang': { en: 'नेपालीमा हेर्नुहोस्', ne: 'Switch to English' },
  'top.crumb': { en: 'WORKSPACE', ne: 'कार्यक्षेत्र' },

  // Dashboard
  'dash.title': { en: 'Dashboard', ne: 'गृहपृष्ठ' },
  'dash.desc': { en: 'Monitor your workspace, daily flow, and priorities.', ne: 'तपाईंको विभाग, दैनिक काम र प्राथमिकताहरू एकै ठाउँबाट हेर्नुहोस्।' },
  'dash.viewAllTasks': { en: 'View all tasks', ne: 'सबै काम हेर्नुहोस्' },
  'dash.allUnits': { en: 'ALL WORKSPACES', ne: 'सबै विभागहरू' },
  'dash.overview': { en: 'OVERVIEW', ne: 'सारांश' },
  'dash.greetMorning': { en: 'Good morning', ne: 'शुभ प्रभात' },
  'dash.greetAfternoon': { en: 'Good afternoon', ne: 'शुभ दिउँसो' },
  'dash.greetEvening': { en: 'Good evening', ne: 'शुभ सन्ध्या' },
  'dash.heroSub': { en: 'Start your day with clear priorities and one-click actions.', ne: 'स्पष्ट प्राथमिकता र १-क्लिक कामबाट आजको दिन सुरु गर्नुहोस्।' },
  'dash.createTask': { en: 'New Task', ne: 'नयाँ काम' },
  'dash.viewMyTasks': { en: 'My Tasks', ne: 'मेरा कामहरू' },
  'dash.checkInOut': { en: 'Attendance', ne: 'हाजिरी' },
  'dash.messages': { en: 'Messages', ne: 'सन्देश' },
  'dash.workCompleted': { en: 'Work completed', ne: 'पूरा भएको काम' },
  'dash.stayOnTrack': { en: 'Daily Flow', ne: 'दैनिक प्रवाह' },
  'dash.stayOnTrackSub': { en: 'Check-In → Timer → Complete', ne: 'हाजिरी → टाइमर → पूरा' },
  'dash.liveTimers': { en: 'Live Team Timers', ne: 'चलिरहेको टाइमर' },
  'dash.running': { en: 'running', ne: 'सक्रिय' },
  'dash.workLogged': { en: 'Work Logged', ne: 'जम्मा समय' },
  'dash.openTime': { en: 'Open Time', ne: 'समय खोल्नुहोस्' },
  'dash.todayPlanned': { en: "Today's Planned Work", ne: 'आजका योजनाबद्ध काम' },
  'dash.approvedTargets': { en: 'Completed Targets', ne: 'पूरा लक्ष्य' },
  'dash.adminClocks': { en: 'Admin Clocks', ne: 'एडमिन घडी' },
  'dash.active': { en: 'active', ne: 'सक्रिय' },
  'dash.viewPlan': { en: 'Work Planning', ne: 'कार्य योजना' },

  // Dashboard Stats
  'stat.total': { en: 'Total Tasks', ne: 'जम्मा काम' },
  'stat.totalNote': { en: 'All assigned work', ne: 'तोकिएका सबै काम' },
  'stat.inProgress': { en: 'In Progress', ne: 'भइरहेको' },
  'stat.inProgressNote': { en: 'Currently active', ne: 'अहिले चलिरहेको' },
  'stat.dueToday': { en: 'Due Today', ne: 'आज बुझाउने' },
  'stat.dueTodayNote': { en: 'Needs focus today', ne: 'आजै ध्यान दिनुपर्ने' },
  'stat.overdue': { en: 'Overdue', ne: 'समय नाघेको' },
  'stat.overdueNote': { en: 'Past due date', ne: 'म्याद सकिएको' },
  'stat.completed': { en: 'Completed', ne: 'पूरा भएको' },
  'stat.completedNote': { en: 'Finished work', ne: 'सम्पन्न काम' },
  'stat.inReview': { en: 'In Review', ne: 'समीक्षामा' },
  'stat.inReviewNote': { en: 'Awaiting approval', ne: 'स्वीकृतिको प्रतीक्षामा' },

  // Dashboard sections
  'dash.recentDone': { en: 'Recently Completed Work', ne: 'भर्खरै पूरा भएका काम' },
  'dash.recentDoneSub': { en: 'Approved tasks appear automatically here', ne: 'स्वीकृत कामहरू यहाँ स्वतः देखिन्छन्' },
  'dash.recentDoneEmpty': { en: 'Approved work will appear here.', ne: 'पूरा भएका कामहरू यहाँ देखिनेछन्।' },
  'dash.attention': { en: 'Tasks requiring attention', ne: 'ध्यान दिनुपर्ने कामहरू' },
  'dash.attentionSub': { en: "Keep an eye on what's next", ne: 'अब के गर्ने यहाँबाट हेर्नुहोस्' },
  'dash.attentionEmpty': { en: 'No outstanding tasks. Great work!', ne: 'बाँकी काम छैन। राम्रो काम!' },
  'dash.announcements': { en: 'Announcements', ne: 'सूचनाहरू' },
  'dash.announcementsSub': { en: 'Latest team updates', ne: 'ताजा टोली सूचना' },
  'dash.announcementsEmpty': { en: 'No active announcements.', ne: 'अहिले कुनै सूचना छैन।' },
  'dash.followups': { en: 'Upcoming follow-ups', ne: 'आगामी फलो-अप' },
  'dash.followupsSub': { en: "Today's priorities", ne: 'आजका प्राथमिकता' },
  'dash.followupsEmpty': { en: "No overdue or today's follow-ups.", ne: 'आज कुनै फलो-अप बाँकी छैन।' },
  'dash.teamSnap': { en: 'Team snapshot', ne: 'टोली सारांश' },
  'dash.teamSnapSub': { en: 'People working together', ne: 'सँगै काम गरिरहेका सदस्यहरू' },
  'dash.members': { en: 'visible members', ne: 'जना सदस्य' },
  'dash.viewAll': { en: 'View all', ne: 'सबै हेर्नुहोस्' },
  'dash.all': { en: 'All', ne: 'सबै' },
  'dash.loadErr': { en: 'Could not load dashboard data.', ne: 'गृहपृष्ठको डाटा लोड हुन सकेन।' },
  'dash.retry': { en: 'Retry', ne: 'पुनः प्रयास' },
} as const

export type I18nKey = keyof typeof dict

type I18nCtx = {
  lang: Lang
  setLang: (l: Lang) => void
  toggleLang: () => void
  t: (key: I18nKey) => string
}

const Ctx = createContext<I18nCtx>({
  lang: 'en',
  setLang: () => {},
  toggleLang: () => {},
  t: (k) => dict[k].en,
})

export const useI18n = () => useContext(Ctx)

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(() => readStoredLang())

  useEffect(() => {
    document.documentElement.lang = lang === 'ne' ? 'ne' : 'en'
    try { localStorage.setItem(KEY, lang) } catch { /* ignore */ }
  }, [lang])

  const setLang = (l: Lang) => setLangState(l)
  const toggleLang = () => setLangState((prev) => (prev === 'en' ? 'ne' : 'en'))
  const t = (key: I18nKey) => dict[key]?.[lang] ?? dict[key]?.en ?? key

  return <Ctx.Provider value={{ lang, setLang, toggleLang, t }}>{children}</Ctx.Provider>
}
