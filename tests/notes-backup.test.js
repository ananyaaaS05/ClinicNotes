import { describe, expect, it } from 'vitest'
import { createNotesBackup } from '../client/src/notesBackup.js'

describe('notes backup', () => {
  it('exports saved notes as a versioned JSON backup without device settings', () => {
    const notes = [{ id: 'note-1', patientName: 'Sample patient', symptoms: 'Sample symptom' }]
    const exportedAt = new Date('2026-12-05T12:00:00.000Z')

    const backup = JSON.parse(createNotesBackup(notes, exportedAt))

    expect(backup).toEqual({
      format: 'clinicnotes-notes-backup',
      version: 1,
      exportedAt: '2026-12-05T12:00:00.000Z',
      notes,
    })
  })

  it('rejects invalid backup input', () => {
    expect(() => createNotesBackup(null)).toThrow('Notes backup data must be an array.')
  })
})
