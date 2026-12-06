import * as Y from 'yjs'

const OBJECT_STORE = 'updates'
const UPDATE_AAD = new TextEncoder().encode('clinicnotes-yjs-update-v1')
const DRAFT_OBJECT_STORE = 'drafts'
const DRAFT_RECORD_ID = 'active'
const DRAFT_AAD = new TextEncoder().encode('clinicnotes-visit-note-draft-v1')
const LOAD_ORIGIN = 'encrypted-indexeddb-load'

function openDatabase(name) {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(name, 1)
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(OBJECT_STORE)) {
        request.result.createObjectStore(OBJECT_STORE, { autoIncrement: true })
      }
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error || new Error('Encrypted note storage did not open. Allow site storage and reload ClinicNotes.'))
    request.onblocked = () => reject(new Error('Encrypted note storage is blocked by another open tab. Close other ClinicNotes tabs, then reload.'))
  })
}

function readRecords(db) {
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(OBJECT_STORE, 'readonly')
    const request = transaction.objectStore(OBJECT_STORE).getAll()
    let records
    request.onsuccess = () => {
      records = request.result
    }
    request.onerror = () => reject(request.error || new Error('Saved encrypted notes could not be read. Check browser site-storage permissions; do not clear site data.'))
    transaction.oncomplete = () => resolve(records)
    transaction.onabort = () => reject(transaction.error || new Error('Reading encrypted notes stopped before completion. Check browser site-storage permissions, then reload.'))
  })
}

function writeRecord(db, record) {
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(OBJECT_STORE, 'readwrite')
    transaction.objectStore(OBJECT_STORE).add(record)
    transaction.oncomplete = resolve
    transaction.onerror = () => reject(transaction.error || new Error('Encrypted notes were not written. Check free device storage and close other ClinicNotes tabs, then retry.'))
    transaction.onabort = () => reject(transaction.error || new Error('Saving encrypted notes stopped before completion. Check free device storage, then retry.'))
  })
}

function openDraftDatabase(name) {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(name, 1)
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(DRAFT_OBJECT_STORE)) {
        request.result.createObjectStore(DRAFT_OBJECT_STORE, { keyPath: 'id' })
      }
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error || new Error('Encrypted draft storage did not open. Allow site storage and reload ClinicNotes.'))
    request.onblocked = () => reject(new Error('Encrypted draft storage is blocked by another open tab. Close other ClinicNotes tabs, then reload.'))
  })
}

function readDraftRecord(db) {
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(DRAFT_OBJECT_STORE, 'readonly')
    const request = transaction.objectStore(DRAFT_OBJECT_STORE).get(DRAFT_RECORD_ID)
    let record
    request.onsuccess = () => {
      record = request.result
    }
    request.onerror = () => reject(request.error || new Error('The saved draft could not be read. Check browser site-storage permissions, then reload.'))
    transaction.oncomplete = () => resolve(record || null)
    transaction.onabort = () => reject(transaction.error || new Error('Reading the saved draft stopped before completion. Check browser site-storage permissions, then reload.'))
  })
}

function writeDraftRecord(db, record) {
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(DRAFT_OBJECT_STORE, 'readwrite')
    transaction.objectStore(DRAFT_OBJECT_STORE).put(record)
    transaction.oncomplete = resolve
    transaction.onerror = () => reject(transaction.error || new Error('The draft was not saved. Check free device storage and keep the form open, then retry.'))
    transaction.onabort = () => reject(transaction.error || new Error('Saving the draft stopped before completion. Check free device storage and keep the form open, then retry.'))
  })
}

function deleteDraftRecord(db) {
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(DRAFT_OBJECT_STORE, 'readwrite')
    transaction.objectStore(DRAFT_OBJECT_STORE).delete(DRAFT_RECORD_ID)
    transaction.oncomplete = resolve
    transaction.onerror = () => reject(transaction.error || new Error('The saved draft was not removed. Check device storage, then select Clear saved draft again.'))
    transaction.onabort = () => reject(transaction.error || new Error('Removing the saved draft stopped before completion. Check device storage, then retry.'))
  })
}

export class EncryptedDraftStorage {
  constructor(name, key, onError) {
    this.name = name
    this.key = key
    this.onError = onError
    this.db = null
    this.writeQueue = Promise.resolve()
    this.failure = null
    this.ready = this.open()
  }

  async open() {
    this.db = await openDraftDatabase(this.name)
  }

  async load() {
    await this.ready
    const record = await readDraftRecord(this.db)
    if (!record) return null

    let plaintext
    try {
      plaintext = await globalThis.crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: record.iv, additionalData: DRAFT_AAD },
        this.key,
        record.ciphertext,
      )
    } catch (error) {
      if (error.name === 'OperationError' || error.name === 'DataError') {
        throw new Error('The saved draft did not pass its encryption check. Clear the saved draft and start a new note.')
      }
      throw error
    }

    try {
      return JSON.parse(new TextDecoder().decode(plaintext))
    } catch {
      throw new Error('The saved draft format is unreadable. Clear the saved draft and start a new note.')
    }
  }

  save(draft) {
    const operation = this.writeQueue.then(async () => {
      await this.ready
      const iv = globalThis.crypto.getRandomValues(new Uint8Array(12))
      const ciphertext = await globalThis.crypto.subtle.encrypt(
        { name: 'AES-GCM', iv, additionalData: DRAFT_AAD },
        this.key,
        new TextEncoder().encode(JSON.stringify(draft)),
      )
      await writeDraftRecord(this.db, { id: DRAFT_RECORD_ID, iv, ciphertext })
      this.failure = null
    })
    this.writeQueue = operation.catch((error) => {
      this.failure = error
      this.onError(error)
    })
    return operation
  }

  remove() {
    const operation = this.writeQueue.then(async () => {
      await this.ready
      await deleteDraftRecord(this.db)
      this.failure = null
    })
    this.writeQueue = operation.catch((error) => {
      this.failure = error
      this.onError(error)
    })
    return operation
  }

  async flush() {
    await this.writeQueue
    if (this.failure) throw this.failure
  }

  async destroy() {
    try {
      await this.flush()
    } finally {
      this.db?.close()
      this.db = null
    }
  }
}

export class EncryptedIndexeddbPersistence {
  constructor(name, doc, key, onError) {
    this.name = name
    this.doc = doc
    this.key = key
    this.onError = onError
    this.db = null
    this.writeQueue = Promise.resolve()
    this.handleUpdate = this.handleUpdate.bind(this)
    this.failure = null
    this.ready = this.load()
  }

  async load() {
    this.db = await openDatabase(this.name)
    const records = await readRecords(this.db)
    for (const record of records) {
      let plaintext
      try {
        plaintext = await globalThis.crypto.subtle.decrypt(
          { name: 'AES-GCM', iv: record.iv, additionalData: UPDATE_AAD },
          this.key,
          record.ciphertext,
        )
      } catch (error) {
        if (error.name === 'OperationError' || error.name === 'DataError') {
          throw new Error('Saved notes failed their encryption check. Confirm this is the original browser profile and PIN; keep site data intact and restore from backup if available.')
        }
        throw error
      }
      Y.applyUpdate(this.doc, new Uint8Array(plaintext), LOAD_ORIGIN)
    }
    this.doc.on('update', this.handleUpdate)
    return records.length
  }

  handleUpdate(update) {
    this.writeQueue = this.writeQueue
      .then(async () => {
        const iv = globalThis.crypto.getRandomValues(new Uint8Array(12))
        const ciphertext = await globalThis.crypto.subtle.encrypt(
          { name: 'AES-GCM', iv, additionalData: UPDATE_AAD },
          this.key,
          update,
        )
        await writeRecord(this.db, { iv, ciphertext })
      })
      .catch((error) => {
        this.failure = error
        this.onError(error)
      })
  }

  async flush() {
    await this.writeQueue
    if (this.failure) throw this.failure
  }

  async destroy() {
    this.doc.off('update', this.handleUpdate)
    try {
      await this.flush()
    } finally {
      this.db?.close()
      this.db = null
    }
  }
}

export async function deleteDatabase(name) {
  await new Promise((resolve, reject) => {
    const request = indexedDB.deleteDatabase(name)
    let blockedTimer
    request.onsuccess = () => {
      clearTimeout(blockedTimer)
      resolve()
    }
    request.onerror = () => {
      clearTimeout(blockedTimer)
      reject(request.error || new Error('The old unencrypted note database was not removed. Close other ClinicNotes tabs, then reload to retry the import.'))
    }
    request.onblocked = () => {
      if (blockedTimer) return
      blockedTimer = setTimeout(() => {
        reject(new Error('Close other ClinicNotes tabs before encrypting existing notes.'))
      }, 3000)
    }
  })
}
