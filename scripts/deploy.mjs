// Dry run by default. No --force, implicit aliases or automatic index deletion.
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { checkTarget, root } from './firebase-target.mjs'

const targets = {
  all: 'firestore:rules,storage,functions,hosting', functions: 'functions', hosting: 'hosting',
  indexes: 'firestore:indexes', rules: 'firestore:rules,storage',
}
const [action, ...args] = process.argv.slice(2)
if (!Object.hasOwn(targets, action) || args.some(arg => arg !== '--apply' && arg !== '--dry-run' && !arg.startsWith('--project='))) {
  throw new Error('Expected <action> --project=PROJECT_ID [--dry-run|--apply].')
}
const projects = args.filter(arg => arg.startsWith('--project='))
if (projects.length !== 1 || (args.includes('--apply') && args.includes('--dry-run'))) throw new Error('Select a single project and mode.')
const apply = args.includes('--apply')
const project = checkTarget({ project: projects[0].slice(10), apply, deploy: true })
const only = targets[action]
if (only.includes('hosting')) {
  const build = JSON.parse(readFileSync(resolve(root, 'dist/firebase-target.json'), 'utf8'))
  if (build.project !== project || build.database !== 'default') throw new Error('Hosting build does not match this target. Rebuild first.')
}
console.log(`Deploy plan: ${only}`)
if (apply) {
  const result = spawnSync(process.execPath, [resolve(root, 'functions/node_modules/firebase-tools/lib/bin/firebase.js'),
    'deploy', '--non-interactive', '--project', project, '--only', only], { cwd: root, stdio: 'inherit' })
  process.exitCode = result.status ?? 1
}
