import type { Organization, Profile } from './types'

export type EffectiveDuty = {
  start: string // HH:MM
  end: string   // HH:MM
  offDays: number[] // 0=Sun..6=Sat
  isCustom: boolean
  label: string
}

export const DAY_OPTIONS = [
  { d: 0, en: 'Sun', ne: 'आइत' },
  { d: 1, en: 'Mon', ne: 'सोम' },
  { d: 2, en: 'Tue', ne: 'मंगल' },
  { d: 3, en: 'Wed', ne: 'बुध' },
  { d: 4, en: 'Thu', ne: 'बिहि' },
  { d: 5, en: 'Fri', ne: 'शुक्र' },
  { d: 6, en: 'Sat', ne: 'शनि' },
]

export function parseOffDays(csv?: string | null): number[] {
  if (!csv || !csv.trim()) return []
  return csv
    .split(',')
    .map((x) => Number(x.trim()))
    .filter((n) => Number.isInteger(n) && n >= 0 && n <= 6)
}

export function getEffectiveDuty(
  profile?: Pick<Profile, 'duty_start_time' | 'duty_end_time' | 'weekly_off_days' | 'organization'> | null,
  org?: Pick<Organization, 'duty_start_time' | 'duty_end_time' | 'weekly_off_days'> | null,
): EffectiveDuty {
  const o = org || profile?.organization
  const start = (profile?.duty_start_time || o?.duty_start_time || '10:00').slice(0, 5)
  const end = (profile?.duty_end_time || o?.duty_end_time || '17:00').slice(0, 5)
  const hasCustomOff = profile?.weekly_off_days !== null && profile?.weekly_off_days !== undefined
  const offRaw = hasCustomOff ? profile?.weekly_off_days : (o?.weekly_off_days ?? '6')
  const offDays = parseOffDays(offRaw)
  const isCustom = Boolean(profile?.duty_start_time || profile?.duty_end_time || hasCustomOff)
  return {
    start,
    end,
    offDays,
    isCustom,
    label: `${start}–${end}`,
  }
}

function hhmmToMin(hhmm: string): number {
  const [h, m] = hhmm.split(':').map((x) => Number(x) || 0)
  return h * 60 + m
}

function getNepalParts(ms: number): { day: number; minutes: number } {
  // Nepal Standard Time is fixed UTC+05:45 (no DST)
  const npt = new Date(ms + 345 * 60_000)
  return {
    day: npt.getUTCDay(),
    minutes: npt.getUTCHours() * 60 + npt.getUTCMinutes(),
  }
}

export function checkDutyStatus(nowMs: number, duty: EffectiveDuty): { onDuty: boolean; reason: string } {
  const { day, minutes } = getNepalParts(nowMs)
  if (duty.offDays.includes(day)) {
    return { onDuty: false, reason: 'Weekly off day' }
  }
  const startM = hhmmToMin(duty.start)
  const endM = hhmmToMin(duty.end)
  if (endM > startM) {
    if (minutes < startM) return { onDuty: false, reason: `Starts at ${duty.start}` }
    if (minutes >= endM) return { onDuty: false, reason: `Ended at ${duty.end}` }
    return { onDuty: true, reason: `On duty (${duty.label})` }
  }
  // Overnight shift support
  const on = minutes >= startM || minutes < endM
  return { onDuty: on, reason: on ? `On duty (${duty.label})` : `Off duty (${duty.label})` }
}
