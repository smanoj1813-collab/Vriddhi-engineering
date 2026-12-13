/** Query selector only. Rules still validate the caller's signed college claim.
 * A missing session must never turn a college query into a platform-wide one. */
export function requireCollegeId(explicit?: string | null): string {
  const id = (explicit ?? localStorage.getItem('vriddhi_college_id'))?.trim()
  if (!id) throw new Error('No college linked to this sign-in. Sign in again or ask an administrator to repair the account.')
  return id
}
