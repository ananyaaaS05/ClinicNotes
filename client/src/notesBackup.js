export function createNotesBackup(notes, exportedAt = new Date()) {
  if (!Array.isArray(notes)) {
    throw new TypeError('Notes backup data must be an array.')
  }

  return JSON.stringify({
    format: 'clinicnotes-notes-backup',
    version: 1,
    exportedAt: exportedAt.toISOString(),
    notes,
  }, null, 2)
}
