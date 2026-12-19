// Builds the three apps with one shared build stamp (the commit time), so every app of one
// version carries the same number. A till on an older number than the data has seen
// refuses to sell until it updates (round 4, H1).
import { execSync } from 'node:child_process'
let stamp = process.env.SINIMART_STAMP
if (!stamp) {
  try {
    stamp = execSync('git log -1 --format=%ct', { stdio: ['ignore', 'pipe', 'ignore'] })
      .toString()
      .trim()
  } catch {
    stamp = '0'
  }
}
const env = { ...process.env, SINIMART_STAMP: stamp || '0' }
const run = (c) => execSync(c, { stdio: 'inherit', env })
run('rm -rf dist')
for (const mode of ['pos', 'backoffice', 'cds']) run(`npx vite build --mode ${mode}`)
run('mkdir -p dist/supabase && cp supabase/setup.sql dist/supabase/')
