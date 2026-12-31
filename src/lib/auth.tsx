import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { supabase, type Session } from './supabase'
import type { Profile } from './types'

type State = { session: Session | null; profile: Profile | null; loading: boolean; refresh: () => Promise<void> }
const Ctx = createContext<State>({ session: null, profile: null, loading: true, refresh: async () => {} })
export const useAuth = () => useContext(Ctx)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [profile, setProfile] = useState<Profile | null>(null)
  const [loading, setLoading] = useState(true)

  const refresh = async () => {
    try {
      const res = await fetch('/api/auth/me', { credentials: 'include' })
      if (!res.ok) {
        setSession(null)
        setProfile(null)
        setLoading(false)
        return
      }
      const json = (await res.json()) as { user: Session['user']; profile: Profile }
      if (!json?.profile || json.profile.status !== 'Active') {
        setSession(null)
        setProfile(null)
        setLoading(false)
        return
      }
      setSession({ token_type: 'bearer', user: json.user })
      setProfile(json.profile)
    } catch {
      setSession(null)
      setProfile(null)
    }
    setLoading(false)
  }

  useEffect(() => {
    let live = true
    void refresh()
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, s) => {
      if (!live) return
      setSession(s)
      if (!s) {
        setProfile(null)
        setLoading(false)
      } else {
        setTimeout(() => { if (live) void refresh() }, 0)
      }
    })
    return () => { live = false; subscription.unsubscribe() }
  }, [])

  return <Ctx.Provider value={{ session, profile, loading, refresh }}>{children}</Ctx.Provider>
}
