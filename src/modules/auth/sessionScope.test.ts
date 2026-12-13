import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { createSessionClient, sessionLoader, sessionScope } from './sessionScope'

const a = { uid: 'a', collegeId: 'one', role: 'employee' as const }
const b = { ...a, uid: 'b' }

test('a private query cannot reuse another account, grant, department or active college', async () => {
  const client = createSessionClient()
  const key = (user: Parameters<typeof sessionScope>[0]) => [sessionScope(user), 'studentsWithUUCMS']
  client.setQueryData(key(a), ['private'])
  for (const next of [null, b, { ...a, role: 'admin' as const }, { ...a, department: 'CSE' }, { ...a, collegeId: 'two' }]) {
    assert.equal(client.getQueryData(key(next)), undefined)
  }
  let complete!: (value: string) => void
  const late = client.fetchQuery({ queryKey: ['old'], queryFn: () => new Promise<string>((done) => { complete = done }) })
  client.clear()
  complete('old data')
  await assert.rejects(late)
  assert.equal(client.getQueryCache().getAll().length, 0)
  assert.equal(createSessionClient().getQueryData(key(a)), undefined)
})

test('login and the auth observer share one resolution, but logout invalidates late work', async () => {
  let current: typeof a | null = a
  let complete!: (user: typeof a) => void
  const published: string[] = []
  const sessions = sessionLoader((identity: typeof a) => identity === a
    ? new Promise<typeof a>((resolve) => { complete = resolve }) : Promise.resolve(identity), () => current)
  const load = (identity: typeof a) => sessions.load(identity, () => {}, (user) => published.push(user.uid), () => published.push('error'))
  const first = load(a)
  assert.equal(first, load(a))
  current = null
  sessions.reset()
  current = b
  await load(b)
  complete(a)
  await assert.rejects(first)
  await assert.rejects(load(a))
  assert.deepEqual(published, ['b'])
})
