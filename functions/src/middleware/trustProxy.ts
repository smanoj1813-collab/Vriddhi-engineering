// functions/src/middleware/trustProxy.ts
//
// Cloud Run terminates TLS and forwards the caller's address in
// X-Forwarded-For. Express leaves `trust proxy` off by default, so without this
// `req.ip` is the proxy hop, not the caller.
//
// That is not cosmetic here: express-rate-limit 7.5 validates this on every
// request and throws ERR_ERL_UNEXPECTED_X_FORWARDED_FOR from inside its
// keyGenerator when the header is present but the setting is false. Both the
// api app and the Chrome-sized pdf app mount `generalLimiter`, so both have to
// opt in or their throttling breaks.
//
// One hop, not `true`: exactly one proxy (the Google front end) sits in front
// of the container. `true` trusts the whole X-Forwarded-For chain, which lets a
// caller prepend an address and pick their own rate-limit bucket.
import type { Express } from 'express'

export const TRUST_PROXY_HOPS = 1

export function applyTrustProxy(app: Express): Express {
  app.set('trust proxy', TRUST_PROXY_HOPS)
  return app
}
