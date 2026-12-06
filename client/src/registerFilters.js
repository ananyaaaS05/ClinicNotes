function dateKey(date) {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function currentWeekRange(today) {
  const weekStart = new Date(today.getFullYear(), today.getMonth(), today.getDate())
  weekStart.setDate(weekStart.getDate() - ((weekStart.getDay() + 6) % 7))
  const weekEnd = new Date(weekStart)
  weekEnd.setDate(weekEnd.getDate() + 6)
  return [dateKey(weekStart), dateKey(weekEnd)]
}

export function filterRegisterNotes(notes, {
  filter = 'all',
  now = new Date(),
  pendingNoteIds = new Set(),
  pinnedNoteIds = new Set(),
  search = '',
}) {
  const todayKey = dateKey(now)
  const [weekStart, weekEnd] = currentWeekRange(now)
  const query = search.trim().toLocaleLowerCase()
  const originalOrder = new Map(notes.map((note, index) => [note.id, index]))

  return notes
    .filter((note) => {
      if (filter === 'today' && note.visitDate !== todayKey) return false
      if (filter === 'this-week' && (note.visitDate < weekStart || note.visitDate > weekEnd)) return false
      if (filter === 'needs-follow-up' && !note.followUpDate) return false
      if (filter === 'not-synced-yet' && !pendingNoteIds.has(note.id)) return false
      if (!query) return true
      return [
        note.patientName,
        note.symptoms,
        note.diagnosis,
        note.treatment,
        note.createdBy,
      ].join(' ').toLocaleLowerCase().includes(query)
    })
    .sort((left, right) => {
      const byPinned = Number(pinnedNoteIds.has(right.id)) - Number(pinnedNoteIds.has(left.id))
      return byPinned || originalOrder.get(left.id) - originalOrder.get(right.id)
    })
}
