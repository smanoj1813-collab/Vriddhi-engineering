// Load the real browser CSV, duplicate and serialize with the same adapter
// as createCollegeTest. No browser SDK or cloud credentials are required.
import { CSE_PREASSESSMENT_TEMPLATE } from '../../../src/modules/admin/data/builtInPlatformTemplates.ts'
import { duplicateTemplate, toPaperDoc } from '../../../src/shared/utils/testTemplate.ts'
const author = { uid: 'faculty', name: 'Demo author', collegeId: 'demo-college' }
const copy = duplicateTemplate(CSE_PREASSESSMENT_TEMPLATE, {
  collegeId: author.collegeId, createdBy: author.uid, createdByName: author.name,
})
console.log(JSON.stringify({ ...toPaperDoc(copy, author), id: 'paper', status: 'draft', verificationStatus: 'draft' }))
