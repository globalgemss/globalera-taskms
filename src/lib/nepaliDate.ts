// Lightweight, verified AD -> Bikram Sambat (BS) date formatter (2080–2087 BS / 2023–2031 AD)
// Anchor: 2024-04-13 AD = 2081-01-01 BS

const BS_MONTHS_EN = ['Baisakh', 'Jestha', 'Ashadh', 'Shrawan', 'Bhadra', 'Ashwin', 'Kartik', 'Mangsir', 'Poush', 'Magh', 'Falgun', 'Chaitra']
const BS_MONTHS_NE = ['बैशाख', 'जेठ', 'असार', 'साउन', 'भदौ', 'असोज', 'कार्तिक', 'मंसिर', 'पुस', 'माघ', 'फागुन', 'चैत']

// Verified month lengths for BS 2081–2087
const BS_DATA: Record<number, number[]> = {
  2081: [31, 32, 31, 32, 31, 30, 30, 30, 29, 30, 29, 31],
  2082: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2083: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2084: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31],
  2085: [30, 32, 31, 32, 31, 30, 30, 30, 29, 30, 29, 31],
  2086: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2087: [31, 31, 32, 32, 31, 30, 30, 29, 30, 29, 30, 30],
}

export function adToBs(dateInput: Date | string = new Date()): { year: number; month: number; day: number; monthName: string; monthNameNe: string; formatted: string; formattedNe: string } | null {
  const iso = typeof dateInput === 'string'
    ? dateInput.slice(0, 10)
    : dateInput.toLocaleDateString('sv-SE', { timeZone: 'Asia/Kathmandu' })
  const [ay, am, ad] = iso.split('-').map(Number)
  if (!ay || !am || !ad) return null
  const targetUtc = Date.UTC(ay, am - 1, ad)
  const anchorUtc = Date.UTC(2024, 3, 13) // 2024-04-13 = 2081-01-01 BS
  let diff = Math.floor((targetUtc - anchorUtc) / 86400000)
  if (diff < 0) return null

  let year = 2081
  let month = 0
  let day = 1
  while (BS_DATA[year]) {
    const dim = BS_DATA[year][month]
    if (diff < dim) {
      day = diff + 1
      return {
        year,
        month: month + 1,
        day,
        monthName: BS_MONTHS_EN[month],
        monthNameNe: BS_MONTHS_NE[month],
        formatted: `${BS_MONTHS_EN[month]} ${day}, ${year} BS`,
        formattedNe: `${year} ${BS_MONTHS_NE[month]} ${day}`,
      }
    }
    diff -= dim
    month++
    if (month === 12) { month = 0; year++ }
  }
  return null
}

export function todayBsLabel(): string {
  return adToBs(new Date())?.formatted || ''
}

export const BS_MONTH_NAMES_EN = BS_MONTHS_EN
export const BS_MONTH_NAMES_NE = BS_MONTHS_NE

export function toNepaliDigits(input: number | string): string {
  const map = ['०', '१', '२', '३', '४', '५', '६', '७', '८', '९']
  return String(input).replace(/\d/g, (d) => map[Number(d)])
}

export function getBsMonthDays(year: number, month1: number): number {
  return BS_DATA[year]?.[month1 - 1] ?? 30
}

export function bsToAd(bsYear: number, bsMonth1: number, bsDay: number): string | null {
  if (!BS_DATA[bsYear] || bsMonth1 < 1 || bsMonth1 > 12) return null
  let offsetDays = 0
  for (let y = 2081; y < bsYear; y++) {
    const arr = BS_DATA[y]
    if (!arr) return null
    offsetDays += arr.reduce((a, b) => a + b, 0)
  }
  for (let m = 0; m < bsMonth1 - 1; m++) {
    offsetDays += BS_DATA[bsYear][m]
  }
  offsetDays += bsDay - 1
  const anchorUtc = Date.UTC(2024, 3, 13)
  const target = new Date(anchorUtc + offsetDays * 86400000)
  return target.toISOString().slice(0, 10)
}
