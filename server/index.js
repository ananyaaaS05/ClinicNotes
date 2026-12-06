import { createServer } from 'node:http'
import { appendFile, mkdir, readFile, truncate } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as decoding from 'lib0/decoding'
import * as encoding from 'lib0/encoding'
import express from 'express'
import * as syncProtocol from 'y-protocols/sync'
import * as Y from 'yjs'
import { WebSocket, WebSocketServer } from 'ws'

const PORT = Number(process.env.PORT || 3001)
const HOST = process.env.HOST || '0.0.0.0'
const MAX_UPDATE_BYTES = 16 * 1024 * 1024
const DATA_FILE = process.env.YJS_DATA_FILE
  ? resolve(process.env.YJS_DATA_FILE)
  : fileURLToPath(new URL('./data/updates.bin', import.meta.url))
const MESSAGE_SYNC = 0
// Private y-websocket extension for durable-write acknowledgements.
const MESSAGE_SYNC_ACK = 4
const ACK_SYNC_COMPLETE = 0
const ACK_UPDATE_STORED = 1
const SYNC_STEP2 = 1
const SYNC_UPDATE = 2

const storedUpdates = []
let persistenceQueue = Promise.resolve()
const emptyDoc = new Y.Doc()
const emptyUpdate = Buffer.from(Y.encodeStateAsUpdate(emptyDoc))

const app = express()
app.get('/health', (_req, res) => {
  res.json({ ok: true })
})

const server = createServer(app)
const wss = new WebSocketServer({
  server,
  path: '/sync',
  maxPayload: MAX_UPDATE_BYTES + 1024,
})

function createSyncMessage(writeSyncMessage) {
  const encoder = encoding.createEncoder()
  encoding.writeVarUint(encoder, MESSAGE_SYNC)
  writeSyncMessage(encoder)
  return encoding.toUint8Array(encoder)
}

function encodeSyncStep1() {
  return createSyncMessage((encoder) => syncProtocol.writeSyncStep1(encoder, emptyDoc))
}

function encodeEmptySyncStep2() {
  return createSyncMessage((encoder) => syncProtocol.writeSyncStep2(encoder, emptyDoc))
}

function encodeUpdate(update) {
  return createSyncMessage((encoder) => syncProtocol.writeUpdate(encoder, update))
}

function encodeAck(ackType) {
  const encoder = encoding.createEncoder()
  encoding.writeVarUint(encoder, MESSAGE_SYNC_ACK)
  encoding.writeVarUint(encoder, ackType)
  return encoding.toUint8Array(encoder)
}

function send(socket, message) {
  if (socket.readyState === WebSocket.OPEN) {
    socket.send(message)
  }
}

function appendStoredUpdate(update) {
  const updateCopy = Buffer.from(update)
  const record = Buffer.allocUnsafe(4 + updateCopy.length)
  record.writeUInt32BE(updateCopy.length, 0)
  updateCopy.copy(record, 4)

  const operation = persistenceQueue.then(async () => {
    await appendFile(DATA_FILE, record)
    storedUpdates.push(updateCopy)
  })
  persistenceQueue = operation.catch((error) => {
    console.error('Failed to persist Yjs update', error)
  })
  return operation
}

async function loadStoredUpdates() {
  await mkdir(dirname(DATA_FILE), { recursive: true })

  let contents
  try {
    contents = await readFile(DATA_FILE)
  } catch (error) {
    if (error.code === 'ENOENT') return
    throw error
  }

  let offset = 0
  while (offset < contents.length) {
    if (contents.length - offset < 4) {
      await truncate(DATA_FILE, offset)
      return
    }

    const length = contents.readUInt32BE(offset)
    offset += 4
    if (length === 0 || length > MAX_UPDATE_BYTES) {
      throw new Error(`Invalid Yjs update log: invalid record at byte ${offset - 4}`)
    }
    if (offset + length > contents.length) {
      await truncate(DATA_FILE, offset - 4)
      return
    }

    storedUpdates.push(Buffer.from(contents.subarray(offset, offset + length)))
    offset += length
  }
}

async function sendStoredUpdates(socket) {
  await persistenceQueue
  if (socket.readyState !== WebSocket.OPEN) return

  for (const update of storedUpdates) {
    send(socket, encodeUpdate(update))
  }
  send(socket, encodeEmptySyncStep2())
}

async function handleMessage(socket, data, isBinary) {
  if (!isBinary) {
    socket.close(1003, 'Binary Yjs sync messages are required')
    return
  }

  const decoder = decoding.createDecoder(data)
  if (decoding.readVarUint(decoder) !== MESSAGE_SYNC) return

  const syncType = decoding.readVarUint(decoder)
  if (syncType === syncProtocol.messageYjsSyncStep1) {
    decoding.readVarUint8Array(decoder)
    await sendStoredUpdates(socket)
    return
  }

  if (syncType !== SYNC_STEP2 && syncType !== SYNC_UPDATE) {
    throw new Error(`Unsupported Yjs sync message type: ${syncType}`)
  }

  const update = decoding.readVarUint8Array(decoder)
  if (update.byteLength === 0 || Buffer.from(update).equals(emptyUpdate)) {
    if (syncType === SYNC_STEP2) send(socket, encodeAck(ACK_SYNC_COMPLETE))
    return
  }
  if (update.byteLength > MAX_UPDATE_BYTES) {
    socket.close(1009, 'Yjs update is too large')
    return
  }

  await appendStoredUpdate(update)
  const message = encodeUpdate(update)
  for (const client of wss.clients) {
    if (client !== socket) send(client, message)
  }
  send(socket, encodeAck(syncType === SYNC_STEP2 ? ACK_SYNC_COMPLETE : ACK_UPDATE_STORED))
}

wss.on('connection', (socket) => {
  socket.on('error', (error) => {
    console.error('WebSocket error', error)
  })

  socket.on('message', (data, isBinary) => {
    handleMessage(socket, data, isBinary).catch((error) => {
      console.error('Failed to process Yjs sync message', error)
      if (socket.readyState === WebSocket.OPEN) {
        socket.close(1011, 'Yjs sync failed')
      }
    })
  })

  persistenceQueue
    .then(() => {
      if (socket.readyState !== WebSocket.OPEN) return
      send(socket, encodeSyncStep1())
      for (const update of storedUpdates) {
        send(socket, encodeUpdate(update))
      }
    })
    .catch((error) => {
      console.error('Failed to send stored Yjs updates', error)
      if (socket.readyState === WebSocket.OPEN) {
        socket.close(1011, 'Could not load stored updates')
      }
    })
})

loadStoredUpdates()
  .then(() => {
    server.listen(PORT, HOST, () => {
      console.log(`Sync server listening on http://${HOST}:${PORT}`)
    })
  })
  .catch((error) => {
    console.error('Failed to load Yjs update log', error)
    process.exitCode = 1
  })
