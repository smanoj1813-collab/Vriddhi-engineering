import assert from 'node:assert/strict'
import { test } from 'node:test'
import { validateTarget } from './firebase-target.mjs'
import { demoStudents } from './demo-students.mjs'

const env = { VRIDDHI_DATABASE_ID: 'default' }
const project = 'example-review'
test('maintenance and deployment refuse implicit, mixed or aliased targets', () => {
  for (const name of [undefined, 'default', 'staging', 'production', 'vriddhi-engineering', 'bad/id']) {
    assert.throws(() => validateTarget({ project: name }, env))
  }
  assert.throws(() => validateTarget({ project }, { VRIDDHI_DATABASE_ID: '(default)' }))
  assert.throws(() => validateTarget({ project }, { ...env, GCLOUD_PROJECT: 'other-project' }))
  assert.equal(validateTarget({ project }, env).mode, 'DRY RUN')
  assert.throws(() => validateTarget({ project, apply: true }, env))
  assert.throws(() => validateTarget({ project: 'vriddhi-engineering', seed: true }, { ...env, VRIDDHI_ENVIRONMENT: 'production' }))
  assert.throws(() => validateTarget({ project: 'demo-example' }, env))
  assert.equal(validateTarget({ project, apply: true }, {
    ...env, VRIDDHI_CONFIRM_TARGET: `${project}/default`, VRIDDHI_DRY_RUN_REF: 'review',
    VRIDDHI_BACKUP_REF: 'backup', VRIDDHI_ROLLBACK_REF: 'rollback',
  }).mode, 'APPLY')
})

test('offline roster contains unique fictional addresses, not imported contacts', () => {
  const rows = demoStudents()
  assert.equal(new Set(rows.map(row => row.regNo)).size, 500)
  assert.ok(rows.every(row => row.email.endsWith('@example.invalid') && !row.phone))
})
