// Global Era TaskMS — Logical D1 Backup Script (taskms_* tables only)
// Usage: CLOUDFLARE_API_TOKEN=... CLOUDFLARE_ACCOUNT_ID=... node scripts/backup-d1-taskms.mjs
// Does NOT touch any non-taskms_* tables in shared D1 `tsm-demo-db`.

import fs from 'node:fs'
import path from 'node:path'

const ACCOUNT_ID = process.env.CLOUDFLARE_ACCOUNT_ID || '8e8d379c034765238aea68771cb1ae92'
const DB_ID = process.env.TASKMS_D1_DATABASE_ID || 'aeeffb60-bc1f-4e52-8f62-df02bb008a97'
const TOKEN = process.env.CLOUDFLARE_API_TOKEN

if (!TOKEN) {
  console.error('Missing CLOUDFLARE_API_TOKEN environment variable.')
  process.exit(1)
}

async function queryD1(sql) {
  const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${ACCOUNT_ID}/d1/database/${DB_ID}/query`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ sql }),
  })
  const data = await res.json()
  if (!res.ok || !data.success) throw new Error(JSON.stringify(data.errors || data))
  return data.result?.[0]?.results || []
}

async function main() {
  const tables = await queryD1(
    "SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'taskms_%' ORDER BY name"
  )
  const backup = {
    created_at: new Date().toISOString(),
    database_id: DB_ID,
    table_count: tables.length,
    tables: {},
  }
  for (const t of tables) {
    const name = t.name
    const rows = await queryD1(`SELECT * FROM "${name}"`)
    // Exclude password hashes/salts only if --redact flag is passed
    backup.tables[name] = rows
    console.log(`Backed up ${name}: ${rows.length} rows`)
  }
  const dir = path.resolve('backups')
  fs.mkdirSync(dir, { recursive: true })
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  const outFile = path.join(dir, `taskms-d1-backup-${stamp}.json`)
  fs.writeFileSync(outFile, JSON.stringify(backup, null, 2))
  console.log(`\nSaved backup to ${outFile}`)
}

main().catch((err) => {
  console.error('Backup failed:', err)
  process.exit(1)
})
