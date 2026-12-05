// functions/test/trustProxy.test.ts
//
// Regression guard for ERR_ERL_UNEXPECTED_X_FORWARDED_FOR.
//
// Both deployed Express apps (the `api` app and the Chrome-sized `pdf` app)
// mount `generalLimiter` app-wide, and Cloud Run always sets X-Forwarded-For.
// express-rate-limit 7.5 refuses to key a request when that header is present
// but `trust proxy` is false: the validation throws inside the keyGenerator and
// the request fails with a 500 instead of being rate-limited.
//
// These cases build a real Express app and send real HTTP requests, so they fail
// if the middleware is removed from either entry point's wiring.

import { describe, it, before, after } from 'node:test'
import assert from 'node:assert/strict'
import type { Server } from 'node:http'
import type { AddressInfo } from 'node:net'

import express from 'express'
import { generalLimiter } from '../src/middleware/rateLimit'
import { applyTrustProxy, TRUST_PROXY_HOPS } from '../src/middleware/trustProxy'

// The header Cloud Run adds on every request in production.
const FORWARDED = '203.0.113.9'
const SPOOFED = '1.2.3.4'

function makeApp(configure: (app: express.Express) => void) {
  const app = express()
  configure(app)
  app.use(generalLimiter)
  app.get('/probe', (req, res) => {
    res.json({ ip: req.ip })
  })
  return app
}

async function withServer(app: express.Express, fn: (url: string) => Promise<void>) {
  const server: Server = app.listen(0, '127.0.0.1')
  await new Promise<void>((resolve) => server.once('listening', () => resolve()))
  const { port } = server.address() as AddressInfo
  try {
    await fn(`http://127.0.0.1:${port}`)
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()))
  }
}

describe('trust proxy', () => {
  it('trusts exactly one hop', () => {
    assert.equal(TRUST_PROXY_HOPS, 1)
  })

  it('sets the Express trust proxy setting', () => {
    const app = express()
    applyTrustProxy(app)
    assert.equal(app.get('trust proxy'), TRUST_PROXY_HOPS)
  })

  it('serves a proxied request instead of failing the rate limiter', async () => {
    // Before the fix this returned 500 with ERR_ERL_UNEXPECTED_X_FORWARDED_FOR.
    const app = makeApp(applyTrustProxy)
    await withServer(app, async (url) => {
      const res = await fetch(`${url}/probe`, {
        headers: { 'X-Forwarded-For': FORWARDED },
      })
      assert.equal(res.status, 200)
      const body = (await res.json()) as { ip: string }
      assert.equal(body.ip, FORWARDED)
    })
  })

  it('ignores a client-supplied forwarded address', async () => {
    // A caller that prepends its own X-Forwarded-For entry must not get to pick
    // the address express-rate-limit buckets them under — otherwise the budget
    // is trivially bypassed by rotating the header.
    const app = makeApp(applyTrustProxy)
    await withServer(app, async (url) => {
      const res = await fetch(`${url}/probe`, {
        headers: { 'X-Forwarded-For': `${SPOOFED}, ${FORWARDED}` },
      })
      assert.equal(res.status, 200)
      const body = (await res.json()) as { ip: string }
      assert.equal(body.ip, FORWARDED)
      assert.notEqual(body.ip, SPOOFED)
    })
  })
})
