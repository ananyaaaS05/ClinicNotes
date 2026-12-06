import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { mkdtemp, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { setTimeout as delay } from 'node:timers/promises'
import * as decoding from 'lib0/decoding'
import WebSocket from 'ws'
import * as Y from 'yjs'
import { WebsocketProvider } from 'y-websocket'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

const scenarioCount = 500
const syncOrigin = 'test-sync'
const noteFields = [
  'patientName',
  'age',
  'visitDate',
  'symptoms',
  'diagnosis',
  'treatment',
  'followUpDate',
  'notes',
  'createdBy',
]
const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const serverEntry = join(repositoryRoot, 'server', 'index.js')

function createRandom(seed) {
  let state = seed >>> 0
  return {
    next() {
      state = (state + 0x6D2B79F5) >>> 0
      let value = state
      value = Math.imul(value ^ (value >>> 15), value | 1)
      value ^= value + Math.imul(value ^ (value >>> 7), value | 61)
      return ((value ^ (value >>> 14)) >>> 0) / 4294967296
    },
    integer(maxExclusive) {
      return Math.floor(this.next() * maxExclusive)
    },
  }
}

function makeInitialUpdate(scenario) {
  const doc = new Y.Doc()
  doc.clientID = 0x10000000 + scenario
  const note = new Y.Map()
  const initialValues = {
    patientName: `Synthetic patient ${scenario}`,
    age: 38,
    visitDate: '2026-12-05',
    symptoms: 'Initial symptoms',
    diagnosis: 'Initial diagnosis',
    treatment: 'Initial treatment',
    followUpDate: '2026-12-12',
    notes: 'Initial note',
    createdBy: 'Synthetic test',
    offlineMarker: `pending-${scenario}`,
  }
  Object.entries(initialValues).forEach(([key, value]) => note.set(key, value))
  doc.getMap('visitNotes').set(`visit-${scenario}`, note)
  const update = Y.encodeStateAsUpdate(doc)
  doc.destroy()
  return update
}

function createReplica(initialUpdate, scenario, clientIndex) {
  const doc = new Y.Doc()
  doc.clientID = 0x40000000 + scenario * 4 + clientIndex
  Y.applyUpdate(doc, initialUpdate)
  return {
    doc,
    note: doc.getMap('visitNotes').get(`visit-${scenario}`),
    online: true,
  }
}

function syncPair(left, right) {
  const leftVector = Y.encodeStateVector(left.doc)
  const rightVector = Y.encodeStateVector(right.doc)
  const updateForLeft = Y.encodeStateAsUpdate(left.doc, rightVector)
  const updateForRight = Y.encodeStateAsUpdate(right.doc, leftVector)
  Y.applyUpdate(left.doc, updateForRight, syncOrigin)
  Y.applyUpdate(right.doc, updateForLeft, syncOrigin)
}

function syncOnlineReplicas(replicas) {
  const online = replicas.filter((replica) => replica.online)
  for (let pass = 0; pass < online.length; pass += 1) {
    for (let left = 0; left < online.length; left += 1) {
      for (let right = left + 1; right < online.length; right += 1) {
        syncPair(online[left], online[right])
      }
    }
  }
}

function canonicalState(doc) {
  const notes = [...doc.getMap('visitNotes').entries()]
    .map(([id, note]) => [id, Object.fromEntries([...note.entries()].sort(([a], [b]) => a.localeCompare(b)))])
    .sort(([left], [right]) => left.localeCompare(right))
  return JSON.stringify(notes)
}

function stateVector(doc) {
  return Buffer.from(Y.encodeStateVector(doc)).toString('hex')
}

function assertReplicasConverged(replicas, scenario) {
  const states = replicas.map(({ doc }) => canonicalState(doc))
  const vectors = replicas.map(({ doc }) => stateVector(doc))
  expect(new Set(states).size, `Visible note state diverged in scenario ${scenario}`).toBe(1)
  expect(new Set(vectors).size, `Yjs state vectors diverged in scenario ${scenario}`).toBe(1)
}

function edit(replica, field, value) {
  replica.doc.transact(() => replica.note.set(field, value), 'local-edit')
}

function randomValue(rng, scenario, clientIndex, operation) {
  return `s${scenario}-c${clientIndex}-e${operation}-${rng.integer(1_000_000)}`
}

function simulateScenario(rng, scenario) {
  const clientCount = 2 + rng.integer(2)
  const initialUpdate = makeInitialUpdate(scenario)
  const replicas = Array.from({ length: clientCount }, (_, index) =>
    createReplica(initialUpdate, scenario, index),
  )
  let offlineEdits = 0
  let operations = 0

  try {
    const offlineIndex = rng.integer(clientCount)
    const offlineReplica = replicas[offlineIndex]
    offlineReplica.online = false
    edit(offlineReplica, 'offlineMarker', `offline-edit-${scenario}`)
    offlineEdits += 1
    operations += 1

    for (let clientIndex = 0; clientIndex < clientCount; clientIndex += 1) {
      if (clientIndex === offlineIndex) continue
      const replica = replicas[clientIndex]
      const editCount = 1 + rng.integer(4)
      for (let operation = 0; operation < editCount; operation += 1) {
        const field = noteFields[rng.integer(noteFields.length)]
        edit(replica, field, randomValue(rng, scenario, clientIndex, operation))
        operations += 1
      }
    }
    syncOnlineReplicas(replicas)

    const onlinePeer = replicas.find((replica) => replica.online)
    expect(onlinePeer.note.get('offlineMarker')).toBe(`pending-${scenario}`)

    offlineReplica.online = true
    syncOnlineReplicas(replicas)
    expect(replicas.every((replica) => replica.note.get('offlineMarker') === `offline-edit-${scenario}`)).toBe(true)

    const randomOperations = 5 + rng.integer(10)
    for (let operation = 0; operation < randomOperations; operation += 1) {
      const clientIndex = rng.integer(clientCount)
      const replica = replicas[clientIndex]
      if (rng.next() < 0.25) {
        replica.online = !replica.online
        if (replica.online) syncOnlineReplicas(replicas)
        continue
      }

      const field = noteFields[rng.integer(noteFields.length)]
      edit(replica, field, randomValue(rng, scenario, clientIndex, operation + 10))
      operations += 1
      if (replica.online) syncOnlineReplicas(replicas)
      else offlineEdits += 1
    }

    replicas.forEach((replica) => {
      replica.online = true
    })
    syncOnlineReplicas(replicas)
    assertReplicasConverged(replicas, scenario)
    return { clientCount, offlineEdits, operations }
  } finally {
    replicas.forEach(({ doc }) => doc.destroy())
  }
}

async function findAvailablePort() {
  const probe = createServer()
  await new Promise((resolveListen, reject) => {
    probe.once('error', reject)
    probe.listen(0, '127.0.0.1', resolveListen)
  })
  const { port } = probe.address()
  await new Promise((resolveClose, reject) => {
    probe.close((error) => (error ? reject(error) : resolveClose()))
  })
  return port
}

async function waitForHealth(port, child, timeoutMs = 10000) {
  const deadline = Date.now() + timeoutMs
  let lastError
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`Sync server exited before becoming ready (code ${child.exitCode}).`)
    }
    try {
      const response = await fetch(`http://127.0.0.1:${port}/health`)
      if (response.ok) return
      lastError = new Error(`Sync health endpoint returned HTTP ${response.status}.`)
    } catch (error) {
      lastError = error
    }
    await delay(50)
  }
  throw new Error(`Sync server did not become ready: ${lastError?.message || 'timeout'}`)
}

async function waitUntil(check, description, timeoutMs = 10000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (check()) return
    await delay(20)
  }
  throw new Error(`Timed out waiting for ${description}.`)
}

function waitForSync(provider, timeoutMs = 10000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      provider.off('sync', onSync)
      reject(new Error('Timed out waiting for a y-websocket client to sync.'))
    }, timeoutMs)
    const onSync = (synced) => {
      if (!synced) return
      clearTimeout(timer)
      provider.off('sync', onSync)
      resolve()
    }
    provider.on('sync', onSync)
    if (provider.synced) onSync(true)
  })
}

function createLiveClient(initialUpdate, id, url) {
  const doc = new Y.Doc()
  doc.clientID = 0x60000000 + id
  Y.applyUpdate(doc, initialUpdate)
  const provider = new WebsocketProvider(url, 'sync', doc, {
    WebSocketPolyfill: WebSocket,
    maxBackoffTime: 1000,
  })
  provider.messageHandlers[4] = (_encoder, decoder) => {
    decoding.readVarUint(decoder)
  }
  return {
    doc,
    note: doc.getMap('visitNotes').get('live-integration-note'),
    provider,
  }
}

describe('Yjs client convergence', () => {
  it('converges 2-3 offline and online replicas in 500 randomized scenarios', () => {
    const seed = Number.parseInt(process.env.SYNC_TEST_SEED || '20261205', 10) >>> 0
    const rng = createRandom(seed)
    const totals = { clients: 0, offlineEdits: 0, operations: 0 }

    for (let scenario = 0; scenario < scenarioCount; scenario += 1) {
      const result = simulateScenario(rng, scenario)
      totals.clients += result.clientCount
      totals.offlineEdits += result.offlineEdits
      totals.operations += result.operations
    }

    console.log(
      `[sync simulation] ${scenarioCount} scenarios passed; ` +
      `${totals.clients} clients, ${totals.operations} local edits, ` +
      `${totals.offlineEdits} offline edits later synchronized; seed=${seed}.`,
    )
  }, 20000)
})

describe('y-websocket relay', () => {
  let serverProcess
  let serverPort
  let serverDataFile
  let serverTempDir

  beforeAll(async () => {
    serverPort = await findAvailablePort()
    serverTempDir = await mkdtemp(join(tmpdir(), 'clinicnotes-yjs-test-'))
    serverDataFile = join(serverTempDir, 'updates.bin')
    serverProcess = spawn(process.execPath, [serverEntry], {
      cwd: repositoryRoot,
      env: {
        ...process.env,
        HOST: '127.0.0.1',
        PORT: String(serverPort),
        YJS_DATA_FILE: serverDataFile,
      },
      stdio: 'ignore',
    })
    await waitForHealth(serverPort, serverProcess)
  }, 15000)

  afterAll(async () => {
    if (serverProcess && serverProcess.exitCode === null && serverProcess.signalCode === null) {
      const exited = new Promise((resolveExit) => serverProcess.once('exit', resolveExit))
      serverProcess.kill()
      await exited
    }
    if (serverTempDir) await rm(serverTempDir, { recursive: true, force: true })
  }, 10000)

  it('holds offline edits locally, relays them after reconnect, and converges three clients', async () => {
    const seedDoc = new Y.Doc()
    seedDoc.clientID = 0x20000001
    const note = new Y.Map()
    note.set('patientName', 'Synthetic WebSocket test')
    note.set('symptoms', 'Initial symptoms')
    note.set('diagnosis', 'Initial diagnosis')
    note.set('treatment', 'Initial treatment')
    seedDoc.getMap('visitNotes').set('live-integration-note', note)
    const initialUpdate = Y.encodeStateAsUpdate(seedDoc)
    seedDoc.destroy()

    const url = `ws://127.0.0.1:${serverPort}`
    const clients = [
      createLiveClient(initialUpdate, 1, url),
      createLiveClient(initialUpdate, 2, url),
      createLiveClient(initialUpdate, 3, url),
    ]

    try {
      await Promise.all(clients.map(({ provider }) => waitForSync(provider)))
      const [offlineClient, clientB, clientC] = clients
      const initialSymptoms = offlineClient.note.get('symptoms')
      offlineClient.provider.disconnect()
      await waitUntil(() => !offlineClient.provider.wsconnected, 'the first client to disconnect')

      offlineClient.note.set('symptoms', 'Offline-only symptoms from client A')
      clientB.note.set('diagnosis', 'Concurrent diagnosis from client B')
      clientC.note.set('treatment', 'Concurrent treatment from client C')

      await waitUntil(
        () =>
          clientB.note.get('treatment') === 'Concurrent treatment from client C' &&
          clientC.note.get('diagnosis') === 'Concurrent diagnosis from client B',
        'online clients to exchange their edits',
      )
      expect(clientB.note.get('symptoms')).toBe(initialSymptoms)
      expect(clientC.note.get('symptoms')).toBe(initialSymptoms)

      offlineClient.provider.connect()
      await waitUntil(
        () => new Set(clients.map(({ doc }) => canonicalState(doc))).size === 1,
        'all three clients to converge after reconnect',
      )
      await Promise.all(clients.map(({ provider }) => waitForSync(provider)))

      expect(offlineClient.note.get('symptoms')).toBe('Offline-only symptoms from client A')
      expect(offlineClient.note.get('diagnosis')).toBe('Concurrent diagnosis from client B')
      expect(offlineClient.note.get('treatment')).toBe('Concurrent treatment from client C')
      expect(new Set(clients.map(({ doc }) => stateVector(doc))).size).toBe(1)
      expect((await stat(serverDataFile)).size).toBeGreaterThan(0)
      console.log('[websocket relay] 3 clients converged after one client reconnected with offline edits.')
    } finally {
      clients.forEach(({ provider, doc }) => {
        provider.destroy()
        doc.destroy()
      })
    }
  }, 25000)
})
