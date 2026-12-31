import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'

export type ThemeId = 'indigo' | 'emerald' | 'amber' | 'slate'

export type ThemeMeta = {
  id: ThemeId
  name: string
  subtitle: string
  primary: string
  canvas: string
  surface: string
}

export const THEMES: ThemeMeta[] = [
  { id: 'indigo', name: 'Royal Blue', subtitle: 'Crisp Material light', primary: '#3265ee', canvas: '#f4f7fb', surface: '#ffffff' },
  { id: 'emerald', name: 'Forest Emerald', subtitle: 'Calm botanical teal', primary: '#0f766e', canvas: '#f2f7f6', surface: '#ffffff' },
  { id: 'amber', name: 'Warm Terracotta', subtitle: 'Editorial warm stone', primary: '#b45309', canvas: '#f9f5ef', surface: '#fffdfa' },
  { id: 'slate', name: 'Midnight Slate', subtitle: 'Premium dark surface', primary: '#4f8cff', canvas: '#0e1520', surface: '#17202e' },
]

const KEY = 'taskms_theme_v1'

export function readStoredTheme(): ThemeId {
  try {
    const v = localStorage.getItem(KEY)
    if (v === 'indigo' || v === 'emerald' || v === 'amber' || v === 'slate') return v
  } catch { /* ignore */ }
  return 'indigo'
}

export function applyTheme(id: ThemeId) {
  document.documentElement.setAttribute('data-theme', id)
  try { localStorage.setItem(KEY, id) } catch { /* ignore */ }
}

type ThemeCtx = { theme: ThemeId; setTheme: (id: ThemeId) => void }
const Ctx = createContext<ThemeCtx>({ theme: 'indigo', setTheme: () => {} })
export const useTheme = () => useContext(Ctx)

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<ThemeId>(() => readStoredTheme())
  useEffect(() => { applyTheme(theme) }, [theme])
  const setTheme = (id: ThemeId) => {
    setThemeState(id)
    applyTheme(id)
  }
  return <Ctx.Provider value={{ theme, setTheme }}>{children}</Ctx.Provider>
}
