// All privileged CLIs must select an actual project, never a local alias,
// credential default or the Firebase provider's '(default)' database.
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

export const root = fileURLToPath(new URL('../', import.meta.url))
const requireFunctions = createRequire(new URL('../functions/package.json', import.meta.url))
export const databaseId = 'default'
const production = 'vriddhi-engineering'

export function validateTarget({ project, apply = false, seed = false, deploy = false }, env) {
  if (typeof project !== 'string' || !/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(project)
      || ['default', 'production', 'staging'].includes(project)) {
    throw new Error('Set --project to a concrete Firebase project ID (not an alias).')
  }
  if (env.VRIDDHI_DATABASE_ID !== databaseId) throw new Error('Explicitly select VRIDDHI_DATABASE_ID=default (named database).')
  for (const value of [env.GCLOUD_PROJECT, env.GOOGLE_CLOUD_PROJECT, env.FIREBASE_PROJECT_ID, env.VRIDDHI_PROJECT_ID]) {
    if (value && value !== project) throw new Error('Conflicting project configuration. Nothing run.')
  }
  if (seed && project === production) throw new Error('Seeds are forbidden in production.')
  if (project === production && env.VRIDDHI_ENVIRONMENT !== 'production') {
    throw new Error('The primary project is not staging. Stop and verify the environment.')
  }
  if (project !== production && env.VRIDDHI_ENVIRONMENT === 'production') throw new Error('Unexpected production project.')
  const emulator = Boolean(env.FIRESTORE_EMULATOR_HOST || env.FIREBASE_AUTH_EMULATOR_HOST || env.FIREBASE_STORAGE_EMULATOR_HOST)
  if (emulator || project.startsWith('demo-')) {
    if (deploy || !project.startsWith('demo-') || ![env.FIRESTORE_EMULATOR_HOST, env.FIREBASE_AUTH_EMULATOR_HOST]
      .every(host => /^(127\.0\.0\.1|localhost):\d+$/.test(host))) {
      throw new Error('Demo operations require both local emulators and cannot deploy.')
    }
  } else if (apply && (env.VRIDDHI_CONFIRM_TARGET !== `${project}/${databaseId}` ||
      !['VRIDDHI_DRY_RUN_REF', 'VRIDDHI_BACKUP_REF', 'VRIDDHI_ROLLBACK_REF'].every(key => env[key]?.trim()))) {
    throw new Error('Write blocked. Review the dry run, backup and rollback plan, then confirm the exact project/database.')
  }
  return { project, database: databaseId, mode: apply ? 'APPLY' : 'DRY RUN', emulator }
}

export function checkTarget(options) {
  const target = validateTarget(options, process.env)
  const credential = options.serviceAccount || process.env.GOOGLE_APPLICATION_CREDENTIALS
  if (credential && JSON.parse(readFileSync(credential.replace(/^~\//, `${process.env.HOME}/`), 'utf8')).project_id !== target.project) {
    throw new Error('The service account does not belong to the selected project.')
  }
  console.log('[firebase-target]', target)
  return target.project
}

export function namedDb(app) {
  return requireFunctions('firebase-admin/firestore').getFirestore(app, databaseId)
}

export function initSeed(args) {
  const apply = args.includes('--apply')
  if (args.filter(x => x === '--project').length !== 1 || (apply && args.includes('--dry-run'))) throw new Error('Select one --project ID and mode.')
  const index = args.indexOf('--project')
  const projectId = checkTarget({ project: index < 0 ? undefined : args[index + 1], seed: true, apply })
  if (!apply) {
    console.log('Seed target validated; no records written.')
    process.exit(0)
  }
  const admin = requireFunctions('firebase-admin')
  const bucket = args.includes('--auto-submit') ? storageBucketFor(projectId) : undefined
  admin.initializeApp({ projectId, storageBucket: bucket })
  return { admin, db: namedDb(admin.app()) }
}

export function storageBucketFor(project, env = process.env) {
  const bucket = env.FIREBASE_STORAGE_BUCKET
  if (![`${project}.appspot.com`, `${project}.firebasestorage.app`].includes(bucket)) {
    throw new Error('Select the verified FIREBASE_STORAGE_BUCKET for this project.')
  }
  if (project.startsWith('demo-') && !/^(127\.0\.0\.1|localhost):\d+$/.test(env.FIREBASE_STORAGE_EMULATOR_HOST)) {
    throw new Error('Storage fixtures require a local Storage emulator.')
  }
  return bucket
}

// Maintenance scripts in functions/scripts are run from the full checkout.
// FIREBASE_PROJECT_ID selects the project; a service key never selects it.
export function initMaintenance({ apply, seed = false, storage = false }) {
  if (apply && process.argv.includes('--dry-run')) throw new Error('Conflicting modes.')
  const projectId = checkTarget({ project: process.env.FIREBASE_PROJECT_ID, apply, seed })
  const admin = requireFunctions('firebase-admin')
  const options = { projectId }
  if (storage) options.storageBucket = storageBucketFor(projectId)
  if (process.env.FIREBASE_CLIENT_EMAIL || process.env.FIREBASE_PRIVATE_KEY) {
    const clientEmail = process.env.FIREBASE_CLIENT_EMAIL || ''
    if (!clientEmail.endsWith(`@${projectId}.iam.gserviceaccount.com`)) {
      throw new Error('Service account and project differ.')
    }
    options.credential = admin.credential.cert({ projectId, clientEmail,
      privateKey: (process.env.FIREBASE_PRIVATE_KEY || '').replace(/\\n/g, '\n') })
  }
  return admin.initializeApp(options)
}
