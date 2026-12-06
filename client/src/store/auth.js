const AUTH_STORAGE_KEY = 'clinicnotes-staff-pin-v1'
const PIN_ITERATIONS = 310000
const PIN_CHECK = 'clinicnotes-pin-check-v1'
const PIN_CHECK_AAD = new TextEncoder().encode('clinicnotes-pin-verifier-v1')

function getCrypto() {
  if (!globalThis.crypto?.subtle) {
    throw new Error('This page cannot use Web Crypto. Open ClinicNotes on localhost or over HTTPS, then reload.')
  }
  return globalThis.crypto
}

function bytesToBase64(bytes) {
  let binary = ''
  bytes.forEach((byte) => {
    binary += String.fromCharCode(byte)
  })
  return btoa(binary)
}

function base64ToBytes(value) {
  return Uint8Array.from(atob(value), (character) => character.charCodeAt(0))
}

function readAuthRecord() {
  const saved = localStorage.getItem(AUTH_STORAGE_KEY)
  if (!saved) return null

  let record
  try {
    record = JSON.parse(saved)
  } catch {
    throw new Error('The saved PIN setup is unreadable, so encrypted notes remain locked. Check the browser profile that holds these notes; do not clear site data.')
  }
  if (
    record?.version !== 1 ||
    typeof record.salt !== 'string' ||
    typeof record.iv !== 'string' ||
    typeof record.check !== 'string'
  ) {
    throw new Error('The saved PIN setup is incomplete, so encrypted notes remain locked. Check the browser profile that holds these notes; do not clear site data.')
  }
  return record
}

async function deriveEncryptionKey(pin, salt) {
  const webCrypto = getCrypto()
  const material = await webCrypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(pin),
    'PBKDF2',
    false,
    ['deriveKey'],
  )
  return webCrypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: PIN_ITERATIONS },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  )
}

function validatePin(pin) {
  if (!/^\d{6,12}$/.test(pin)) {
    throw new Error('Use a staff PIN with 6 to 12 digits.')
  }
}

export function hasStaffPin() {
  return readAuthRecord() !== null
}

export async function createStaffPin(pin) {
  validatePin(pin)
  const webCrypto = getCrypto()
  const salt = webCrypto.getRandomValues(new Uint8Array(16))
  const iv = webCrypto.getRandomValues(new Uint8Array(12))
  const key = await deriveEncryptionKey(pin, salt)
  const check = await webCrypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: PIN_CHECK_AAD },
    key,
    new TextEncoder().encode(PIN_CHECK),
  )

  localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify({
    version: 1,
    salt: bytesToBase64(salt),
    iv: bytesToBase64(iv),
    check: bytesToBase64(new Uint8Array(check)),
  }))
  return key
}

export async function unlockWithStaffPin(pin) {
  validatePin(pin)
  const record = readAuthRecord()
  if (!record) throw new Error('No staff PIN is set up on this device. Create a PIN before opening visit notes.')

  const webCrypto = getCrypto()
  const key = await deriveEncryptionKey(pin, base64ToBytes(record.salt))
  let check
  try {
    check = await webCrypto.subtle.decrypt(
      {
        name: 'AES-GCM',
        iv: base64ToBytes(record.iv),
        additionalData: PIN_CHECK_AAD,
      },
      key,
      base64ToBytes(record.check),
    )
  } catch (error) {
    if (error.name === 'OperationError' || error.name === 'DataError') {
      throw new Error('The PIN does not match this device. Check the digits and enter it again.')
    }
    throw error
  }

  if (new TextDecoder().decode(check) !== PIN_CHECK) {
    throw new Error('The PIN does not match this device. Check the digits and enter it again.')
  }
  return key
}
