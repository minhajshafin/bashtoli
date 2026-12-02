import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { execSync } from 'node:child_process'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const rootDir = path.resolve(__dirname, '..')

const migrationsDir = path.join(rootDir, 'supabase/migrations')
const targetFile = path.join(rootDir, 'supabase/scripts/master-schema.sql')

const migrationFiles = fs
  .readdirSync(migrationsDir)
  .filter((name) => name.endsWith('.sql'))
  .sort()

if (migrationFiles.length === 0) {
  throw new Error(`No migration files found in ${migrationsDir}`)
}

const migrationListComment = migrationFiles
  .map((filename, index) => `--   ${index + 1}. ${filename}`)
  .join('\n')

const header = `-- ============================================================
-- BASHTOLI E-COMMERCE MASTER DATABASE SCHEMA
-- ============================================================
-- This master script contains the complete, consolidated schema
-- for the Bashtoli e-commerce application. It is compiled from
-- the ${migrationFiles.length} modular migrations in supabase/migrations/:
${migrationListComment}
--
-- USAGE (Supabase Web Dashboard):
-- 1. Open your Supabase project dashboard.
-- 2. Navigate to SQL Editor -> New Query.
-- 3. Copy and paste the entire contents of this file.
-- 4. Click "Run" to provision the complete database in one execution.
-- 5. Afterward, run bootstrap-admin.sql to promote your admin user.
-- ============================================================`

const fileContents = migrationFiles.map((filename) => {
  const filePath = path.join(migrationsDir, filename)
  return fs.readFileSync(filePath, 'utf8').trimEnd()
})

const reconstructed = header + '\n\n' + fileContents.join('\n\n\n\n') + '\n'

const currentDisk = fs.existsSync(targetFile) ? fs.readFileSync(targetFile, 'utf8') : ''
const isIdentical = currentDisk === reconstructed

fs.writeFileSync(targetFile, reconstructed, 'utf8')
console.log(`Successfully rebuilt ${targetFile} from ${migrationFiles.length} migrations.`)
console.log(`In-sync with current disk before write: ${isIdentical}`)

try {
  const diffOutput = execSync(`git diff --no-ext-diff ${targetFile}`, { encoding: 'utf8' })
  console.log(`Git diff against HEAD (${diffOutput.split('\n').length} lines changed):`)
  console.log(diffOutput ? diffOutput.slice(0, 400) + '... (truncated)' : 'No diff against HEAD.')
} catch (err) {
  console.error('Diff error:', err)
}
