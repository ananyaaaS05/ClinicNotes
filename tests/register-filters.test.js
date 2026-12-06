import { describe, expect, it } from 'vitest'
import { filterRegisterNotes } from '../client/src/registerFilters.js'

const now = new Date(2026, 11, 6, 12)
const notes = [
  { id: 'today', patientName: 'Asha', visitDate: '2026-12-06', followUpDate: '', symptoms: 'Cough' },
  { id: 'week', patientName: 'Bala', visitDate: '2026-12-01', followUpDate: '2026-12-08', symptoms: 'Fever' },
  { id: 'previous-week', patientName: 'Chitra', visitDate: '2026-11-29', followUpDate: '2026-12-02', symptoms: 'Pain' },
]

describe('register filters', () => {
  it('filters today, the current Monday-to-Sunday week, and follow-up notes', () => {
    expect(filterRegisterNotes(notes, { filter: 'today', now }).map(({ id }) => id)).toEqual(['today'])
    expect(filterRegisterNotes(notes, { filter: 'this-week', now }).map(({ id }) => id)).toEqual(['today', 'week'])
    expect(filterRegisterNotes(notes, { filter: 'needs-follow-up', now }).map(({ id }) => id))
      .toEqual(['week', 'previous-week'])
  })

  it('filters pending sync notes and combines the filter with search', () => {
    expect(filterRegisterNotes(notes, {
      filter: 'not-synced-yet',
      now,
      pendingNoteIds: new Set(['today', 'previous-week']),
      search: 'pain',
    }).map(({ id }) => id)).toEqual(['previous-week'])
  })

  it('keeps register order except for pinned notes, which appear first', () => {
    expect(filterRegisterNotes(notes, {
      now,
      pinnedNoteIds: new Set(['previous-week']),
    }).map(({ id }) => id)).toEqual(['previous-week', 'today', 'week'])
  })
})
