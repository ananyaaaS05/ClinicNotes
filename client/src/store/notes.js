// Yjs holds notes in memory; every local update is encrypted before IndexedDB storage.

import * as Y from 'yjs'
import * as decoding from 'lib0/decoding'
import { IndexeddbPersistence } from 'y-indexeddb'
import { WebsocketProvider } from 'y-websocket'
import { sampleNotes } from './sampleNotes.js'
import {
  deleteDatabase,
  EncryptedDraftStorage,
  EncryptedIndexeddbPersistence,
} from './encryptedIndexeddb.js'

const databaseName = 'clinicnotes-visit-notes-encrypted'
const draftDatabaseName = 'clinicnotes-visit-note-draft-encrypted'
const legacyDatabaseName = 'clinicnotes-visit-notes'
const legacyMigrationKey = 'clinicnotes-legacy-notes-migrated-v1'
const syncAckMessage = 4
const ackSyncComplete = 0
const ackUpdateStored = 1

const syncStatusListeners = new Set()
let activeStore = null
let stoppingStore = Promise.resolve()

function getStore() {
  if (!activeStore) throw new Error('ClinicNotes is locked. Enter the staff PIN before accessing visit notes.')
  return activeStore
}

function getStatus(store = activeStore) {
  if (!store) {
    return {
      isOnline: false,
      isSynced: false,
      hasPendingChanges: false,
      pendingNoteIds: [],
      storageError: '',
    }
  }
  const hasPendingChanges = store.localPendingChanges + store.sentPendingChanges > 0
  return {
    isOnline: store.isConnected,
    isSynced: store.isConnected && store.isProtocolSynced && !hasPendingChanges,
    hasPendingChanges,
    pendingNoteIds: [...store.pendingNoteIds],
    storageError: store.storageError,
  }
}

function notifySyncStatus() {
  const status = getStatus()
  syncStatusListeners.forEach((listener) => listener(status))
}

function toAge(value) {
  if (value === '' || value == null) return null
  const age = Number(value)
  return Number.isFinite(age) ? age : null
}

// Copy into a plain object so callers cannot change Yjs state by accident.
function toNote(id, input) {
  return {
    id,
    patientName: String(input.patientName ?? ''),
    age: toAge(input.age),
    visitDate: String(input.visitDate ?? ''),
    symptoms: String(input.symptoms ?? ''),
    diagnosis: String(input.diagnosis ?? ''),
    treatment: String(input.treatment ?? ''),
    followUpDate: String(input.followUpDate ?? ''),
    notes: String(input.notes ?? ''),
    createdBy: String(input.createdBy ?? ''),
  }
}

function seedSamples(store) {
  if (store.meta.get('seeded')) return
  store.doc.transact(() => {
    for (const sample of sampleNotes) {
      store.notesMap.set(sample.id, toNote(sample.id, sample))
    }
    store.meta.set('seeded', true)
  })
}

async function importLegacyNotes(store) {
  if (localStorage.getItem(legacyMigrationKey) === 'complete') return

  const legacyDoc = new Y.Doc()
  const legacyPersistence = new IndexeddbPersistence(legacyDatabaseName, legacyDoc)

  try {
    await legacyPersistence.whenSynced
    const legacyNotes = legacyDoc.getMap('visitNotes')
    const legacyMeta = legacyDoc.getMap('meta')
    if (legacyNotes.size || legacyMeta.size) {
      Y.applyUpdate(store.doc, Y.encodeStateAsUpdate(legacyDoc), 'legacy-notes-migration')
      await store.persistence.flush()
    }
  } finally {
    await legacyPersistence.destroy()
    legacyDoc.destroy()
  }

  await deleteDatabase(legacyDatabaseName)
  localStorage.setItem(legacyMigrationKey, 'complete')
}

function createStore() {
  const doc = new Y.Doc()
  return {
    doc,
    notesMap: doc.getMap('visitNotes'),
    meta: doc.getMap('meta'),
    persistence: null,
    draftPersistence: null,
    provider: null,
    isConnected: false,
    isProtocolSynced: false,
    localPendingChanges: 0,
    sentPendingChanges: 0,
    pendingNoteIds: new Set(),
    localPendingNoteIds: new Set(),
    syncingNoteIds: new Set(),
    sentPendingNoteIds: [],
    sentPendingNoteCounts: new Map(),
    activeNoteMutationId: null,
    storageError: '',
    ready: null,
  }
}

export async function startNotesStore(key) {
  if (activeStore) await stopNotesStore()
  await stoppingStore
  const store = createStore()
  activeStore = store

  try {
    store.persistence = new EncryptedIndexeddbPersistence(
      databaseName,
      store.doc,
      key,
      (error) => {
        store.storageError = error.message
        console.error('Encrypted note storage failed', error)
        notifySyncStatus()
      },
    )
    store.draftPersistence = new EncryptedDraftStorage(
      draftDatabaseName,
      key,
      (error) => {
        store.storageError = error.message
        console.error('Encrypted draft storage failed', error)
        notifySyncStatus()
      },
    )
    store.ready = (async () => {
      await Promise.all([store.persistence.ready, store.draftPersistence.ready])
      await importLegacyNotes(store)
      seedSamples(store)
      await store.persistence.flush()
      store.pendingNoteIds = new Set(store.notesMap.keys())
      store.localPendingNoteIds = new Set(store.pendingNoteIds)
      store.localPendingChanges = store.pendingNoteIds.size ? 1 : 0
    })()
    await store.ready

    const syncUrl =
      import.meta.env.VITE_SYNC_URL ||
      `${window.location.protocol === 'https:' ? 'wss:' : 'ws:'}//${window.location.hostname}:3001`
    store.provider = new WebsocketProvider(syncUrl, 'sync', store.doc, { maxBackoffTime: 5000 })

    store.provider.on('status', ({ status }) => {
      store.isConnected = status === 'connected'
      if (!store.isConnected) {
        store.localPendingChanges += store.sentPendingChanges
        store.sentPendingChanges = 0
        for (const id of store.syncingNoteIds) store.localPendingNoteIds.add(id)
        store.syncingNoteIds.clear()
        for (const id of store.sentPendingNoteIds) {
          if (id) store.localPendingNoteIds.add(id)
        }
        store.sentPendingNoteIds = []
        store.sentPendingNoteCounts.clear()
        store.isProtocolSynced = false
      } else {
        store.syncingNoteIds = new Set(store.localPendingNoteIds)
        store.localPendingNoteIds.clear()
      }
      notifySyncStatus()
    })

    store.provider.on('sync', (synced) => {
      store.isProtocolSynced = synced
      notifySyncStatus()
    })

    // y-websocket signals the initial exchange; server acknowledgements track durable edits.
    store.provider.messageHandlers[syncAckMessage] = (_encoder, decoder) => {
      const ackType = decoding.readVarUint(decoder)
      if (ackType === ackSyncComplete) {
        store.localPendingChanges = 0
        for (const id of store.syncingNoteIds) {
          if (!store.sentPendingNoteCounts.has(id) && !store.localPendingNoteIds.has(id)) {
            store.pendingNoteIds.delete(id)
          }
        }
        store.syncingNoteIds.clear()
      } else if (ackType === ackUpdateStored) {
        store.sentPendingChanges = Math.max(0, store.sentPendingChanges - 1)
        const noteId = store.sentPendingNoteIds.shift()
        if (noteId) {
          const pendingCount = store.sentPendingNoteCounts.get(noteId) || 0
          if (pendingCount <= 1) {
            store.sentPendingNoteCounts.delete(noteId)
            if (!store.localPendingNoteIds.has(noteId) && !store.syncingNoteIds.has(noteId)) {
              store.pendingNoteIds.delete(noteId)
            }
          } else {
            store.sentPendingNoteCounts.set(noteId, pendingCount - 1)
          }
        }
      } else {
        console.error(`Unknown Yjs sync acknowledgement: ${ackType}`)
      }
      notifySyncStatus()
    }

    store.doc.on('update', (_update, origin) => {
      if (origin === store.provider) return
      const noteId = store.activeNoteMutationId
      if (noteId) store.pendingNoteIds.add(noteId)
      if (store.provider.wsconnected) {
        store.sentPendingChanges += 1
        store.sentPendingNoteIds.push(noteId)
        if (noteId) {
          store.sentPendingNoteCounts.set(
            noteId,
            (store.sentPendingNoteCounts.get(noteId) || 0) + 1,
          )
        }
      } else {
        store.localPendingChanges += 1
        if (noteId) store.localPendingNoteIds.add(noteId)
      }
      notifySyncStatus()
    })
    notifySyncStatus()
  } catch (error) {
    try {
      await stopNotesStore()
    } catch (cleanupError) {
      console.error('Failed to close note storage after startup failed', cleanupError)
    }
    throw error
  }
}

export async function stopNotesStore() {
  if (!activeStore) {
    await stoppingStore
    return
  }
  const store = activeStore
  activeStore = null
  store.provider?.destroy()
  const stopPromise = (async () => {
    try {
      await store.persistence?.destroy()
    } finally {
      try {
        await store.draftPersistence?.destroy()
      } finally {
        store.doc.destroy()
        notifySyncStatus()
      }
    }
  })()
  stoppingStore = stopPromise
  try {
    await stopPromise
  } finally {
    if (stoppingStore === stopPromise) {
      stoppingStore = Promise.resolve()
    }
  }
}

export function getSyncStatus() {
  return getStatus()
}

export function requestSync() {
  const provider = getStore().provider
  if (!provider) throw new Error('Sync is not ready yet. Wait for the notes store to finish loading.')
  provider.disconnect()
  provider.connect()
}

export function whenReady() {
  return getStore().ready
}

export function subscribeToNotes(listener) {
  const store = getStore()
  const observer = () => listener(listNotes())
  store.notesMap.observe(observer)
  return () => store.notesMap.unobserve(observer)
}

export async function getDraft() {
  return getStore().draftPersistence.load()
}

export function saveDraft(draft) {
  if (!draft || !['add', 'edit'].includes(draft.formMode) || !draft.values) {
    throw new Error('The visit-note draft is incomplete. Check its fields and save the draft again.')
  }
  const store = getStore()
  return store.draftPersistence.save({
    formMode: draft.formMode,
    editingId: draft.editingId || null,
    values: { ...draft.values },
  })
}

export function clearDraft() {
  return getStore().draftPersistence.remove()
}

export async function flushNotes() {
  const store = getStore()
  await Promise.all([store.persistence.flush(), store.draftPersistence.flush()])
  if (store.storageError) {
    store.storageError = ''
    notifySyncStatus()
  }
}

export function subscribeToSyncStatus(listener) {
  syncStatusListeners.add(listener)
  listener(getStatus())
  return () => syncStatusListeners.delete(listener)
}

export function addNote(input = {}, id = crypto.randomUUID()) {
  const store = getStore()
  const note = toNote(id, input)
  store.pendingNoteIds.add(note.id)
  store.activeNoteMutationId = note.id
  try {
    store.notesMap.set(note.id, note)
  } finally {
    store.activeNoteMutationId = null
  }
  notifySyncStatus()
  return { ...note }
}

export function updateNote(id, patch = {}) {
  const store = getStore()
  const current = store.notesMap.get(id)
  if (!current) return null
  const note = toNote(id, { ...current, ...patch })
  store.pendingNoteIds.add(id)
  store.activeNoteMutationId = id
  try {
    store.notesMap.set(id, note)
  } finally {
    store.activeNoteMutationId = null
  }
  notifySyncStatus()
  return { ...note }
}

export function deleteNote(id) {
  const store = getStore()
  if (!store.notesMap.has(id)) return false
  store.pendingNoteIds.delete(id)
  store.localPendingNoteIds.delete(id)
  store.syncingNoteIds.delete(id)
  store.notesMap.delete(id)
  notifySyncStatus()
  return true
}

// Newest visit date first. Notes on the same day stay in name order.
export function listNotes() {
  const store = getStore()
  const notes = []
  store.notesMap.forEach((note, id) => {
    notes.push(toNote(id, note))
  })
  notes.sort((a, b) => {
    const byDate = String(b.visitDate).localeCompare(String(a.visitDate))
    if (byDate !== 0) return byDate
    return String(a.patientName).localeCompare(String(b.patientName))
  })
  return notes
}
