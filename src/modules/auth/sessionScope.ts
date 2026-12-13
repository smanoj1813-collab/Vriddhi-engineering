import { QueryClient } from '@tanstack/react-query'
import type { AppUser } from './context/AuthContext'

type Principal = Pick<AppUser, 'uid' | 'role' | 'collegeId' | 'department'>

export const sessionScope = (user: Principal | null) => user
  ? JSON.stringify([user.uid, user.collegeId ?? null, user.role, user.department ?? null])
  : 'signed-out'

export function createSessionClient() {
  return new QueryClient({
    defaultOptions: { queries: { staleTime: 120_000, retry: 1, refetchOnWindowFocus: false } },
  })
}

/** Shared by the sign-in promise and the Firebase observer. Discard stale
 * resolutions even across logout → login with the same UID. */
export function sessionLoader<T, U>(resolve: (identity: T) => Promise<U>, current: () => T | null) {
  let active: { identity: T; promise: Promise<U> } | undefined
  return {
    reset() { active = undefined },
    load(identity: T, begin: () => void, publish: (user: U) => void, fail: () => void) {
      if (identity !== current()) return Promise.reject(new Error('Sign-in changed'))
      if (active?.identity === identity) return active.promise
      begin()
      const promise = resolve(identity).then((user) => {
        if (active?.promise !== promise || identity !== current()) throw new Error('Sign-in changed')
        publish(user)
        return user
      }).catch((err) => {
        if (active?.promise === promise && identity === current()) {
          active = undefined
          fail()
        }
        throw err
      })
      active = { identity, promise }
      return promise
    },
  }
}
