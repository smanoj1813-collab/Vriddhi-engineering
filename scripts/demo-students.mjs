// Fictional fixtures only. This file deliberately has no Firebase client.
export function demoStudents(count = 500) {
  if (!Number.isInteger(count) || count < 0 || count > 5000) throw new Error('Use 0–5,000 examples.')
  return Array.from({ length: count }, (_, index) => ({
    name: `Demo Student ${index + 1}`,
    regNo: `DEMO-${String(index + 1).padStart(4, '0')}`,
    email: `student-${index + 1}@example.invalid`,
    department: 'CSE', batch: '2026', division: index % 2 ? 'B' : 'A', semester: 1,
  }))
}
