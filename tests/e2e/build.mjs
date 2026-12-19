// Builds the two versions the browser tests use: the real one (starts empty) and the practice one.
import { execSync } from 'node:child_process'
import { mkdirSync, rmSync, renameSync } from 'node:fs'
import { builds } from './helpers.mjs'

const root = new URL('../..', import.meta.url)
for (const [name, script] of [
  ['demo', 'build:demo'],
  ['real', 'build'],
]) {
  execSync(`npm run ${script}`, { cwd: root, stdio: ['ignore', 'ignore', 'inherit'] })
  rmSync(builds[name], { recursive: true, force: true })
  mkdirSync(new URL('./.build', import.meta.url), { recursive: true })
  renameSync(new URL('dist', root), builds[name])
  console.log(`built ${name}`)
}
