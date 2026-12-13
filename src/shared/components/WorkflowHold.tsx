// Release holds are intentional, not feature detection. Keep the routes and
// navigation usable, but never mount unfinished clients or query denied paths.
const holds = {
  parentPortal: ['Parent portal', 'A parent portal is not offered yet, so this account cannot show a student’s records. Ask the college office for verified information about your ward.'],
  exams: ['Exam management', 'Exam setup and hall-ticket generation are unavailable. Use the registrar’s approved examination process.'],
  hallTickets: ['Hall tickets', 'Online hall tickets are unavailable. Contact your college examination office for your official hall ticket. This is not an eligibility decision.'],
  billing: ['Subscription & billing', 'Subscription records, plan changes and renewal reminders are unavailable here. Contact the billing administrator for verified balances or renewals.'],
} as const

export function WorkflowHold({ workflow }: { workflow: keyof typeof holds }) {
  const [title, description] = holds[workflow]
  return <main className="mx-auto my-10 max-w-xl rounded-2xl border border-slate-300 bg-white p-7 text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white">
    <h1 className="text-xl font-bold">{title}</h1>
    <p className="mt-3 text-base leading-relaxed" role="status">{description}</p>
  </main>
}
