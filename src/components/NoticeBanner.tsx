import { useState } from 'react'
import { Megaphone, X } from 'lucide-react'
import { useNotices } from '../lib/data'
import { useAuth } from '../lib/auth'
import { todayNP } from '../lib/utils'

function isNoticeLiveNow(n: any, today: string, nowTime: string) {
  if (!n.is_active) return false
  if (n.display_style !== 'fixed' && n.display_style !== 'scroll') return false
  if (n.start_date && n.start_date > today) return false
  if (n.end_date && n.end_date < today) return false
  if (n.start_date === today && n.start_time && nowTime < n.start_time) return false
  if (n.end_date === today && n.end_time && nowTime > n.end_time) return false
  return true
}

export function NoticeBanner() {
  const { profile } = useAuth()
  const { data: notices = [] } = useNotices()
  const [dismissed, setDismissed] = useState<string[]>(() => {
    try { return JSON.parse(sessionStorage.getItem('taskms_dismissed_notices') || '[]') } catch { return [] }
  })

  const today = todayNP()
  const nowTime = new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kathmandu' })

  const active = notices.filter((n: any) => {
    if (dismissed.includes(n.id)) return false
    if (!isNoticeLiveNow(n, today, nowTime)) return false
    if (n.target_type === 'user' && n.target_user_id && n.target_user_id !== profile?.id && profile?.role !== 'admin') return false
    if (n.target_type === 'manager_team' && n.target_manager_id && n.target_manager_id !== profile?.manager_id && n.target_manager_id !== profile?.id && profile?.role !== 'admin') return false
    return true
  })

  if (!active.length) return null
  const notice: any = active[0]
  const bg = notice.bg_color || (notice.priority === 'Urgent' ? '#b91c1c' : notice.priority === 'Important' ? '#b45309' : '#1d4ed8')
  const fg = notice.text_color || '#ffffff'
  const isScroll = notice.display_style === 'scroll'

  function dismiss(id: string) {
    const next = [...dismissed, id]
    setDismissed(next)
    try { sessionStorage.setItem('taskms_dismissed_notices', JSON.stringify(next)) } catch { /* ignore */ }
  }

  return (
    <div
      className={`global-notice-banner ${isScroll ? 'gnb-scroll' : 'gnb-fixed'}`}
      style={{ background: bg, color: fg }}
      role="status"
      aria-live="polite"
    >
      <Megaphone size={15} className="gnb-icon" />
      <div className="gnb-track">
        {isScroll ? (
          <div className="gnb-marquee">
            <span><strong>{notice.title}</strong> — {notice.message}</span>
            <span aria-hidden="true"><strong>{notice.title}</strong> — {notice.message}</span>
          </div>
        ) : (
          <div className="gnb-static">
            <strong>{notice.title}:</strong> {notice.message}
          </div>
        )}
      </div>
      <button
        type="button"
        className="gnb-close"
        aria-label="Dismiss notice"
        style={{ color: fg }}
        onClick={() => dismiss(notice.id)}
      >
        <X size={15} />
      </button>
    </div>
  )
}
