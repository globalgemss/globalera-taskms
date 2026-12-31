import { NavLink, useLocation } from 'react-router-dom'
import { ListTodo, CheckCheck, CalendarClock, Fingerprint, Timer, CalendarDays, CalendarRange, CalendarOff } from 'lucide-react'
import { useAuth } from '../lib/auth'
import { useI18n, type I18nKey } from '../lib/i18n'

type TabItem = {
  to: string
  labelKey: I18nKey
  icon: typeof ListTodo
  roles: string[]
}

const GROUPS: TabItem[][] = [
  [
    { to: '/tasks', labelKey: 'tab.tasks', icon: ListTodo, roles: ['admin', 'manager', 'staff'] },
    { to: '/work-updates', labelKey: 'tab.workUpdates', icon: CheckCheck, roles: ['admin', 'manager'] },
    { to: '/followups', labelKey: 'tab.followups', icon: CalendarClock, roles: ['admin', 'manager', 'staff'] },
  ],
  [
    { to: '/attendance', labelKey: 'tab.attendance', icon: Fingerprint, roles: ['admin', 'manager', 'staff'] },
    { to: '/time', labelKey: 'tab.time', icon: Timer, roles: ['admin', 'manager', 'staff'] },
  ],
  [
    { to: '/calendar', labelKey: 'tab.calendar', icon: CalendarDays, roles: ['admin', 'manager', 'staff'] },
    { to: '/planning', labelKey: 'tab.planning', icon: CalendarRange, roles: ['admin', 'manager'] },
    { to: '/holidays', labelKey: 'tab.holidays', icon: CalendarOff, roles: ['admin'] },
  ],
]

export function SectionTabs() {
  const { pathname } = useLocation()
  const { profile } = useAuth()
  const { t } = useI18n()
  const role = profile?.role || 'staff'

  const group = GROUPS.find((tabs) => tabs.some((tab) => pathname === tab.to))
  if (!group) return null

  const visible = group.filter((tab) => tab.roles.includes(role))
  if (visible.length <= 1) return null

  return (
    <nav className="section-tabs" aria-label="Section navigation">
      {visible.map((tab) => {
        const Icon = tab.icon
        return (
          <NavLink
            key={tab.to}
            to={tab.to}
            className={({ isActive }) => `section-tab ${isActive ? 'section-tab-active' : ''}`}
          >
            <Icon size={15} />
            <span>{t(tab.labelKey)}</span>
          </NavLink>
        )
      })}
    </nav>
  )
}
