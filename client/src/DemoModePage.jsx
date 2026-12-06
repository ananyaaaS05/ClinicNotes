import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeftRight, Check } from 'lucide-react'
import * as Y from 'yjs'
import ThemeCycleButton from './ThemeCycleButton.jsx'
import { createTranslator } from './translations.js'

const demoNoteId = 'shared-visit-note'
const startingNote = {
  patientName: 'Asha Nair (demo)',
  age: 38,
  visitDate: '2026-12-05',
  symptoms: 'Occasional headache',
  diagnosis: 'Tension headache',
  treatment: 'Rest and hydration',
  followUpDate: '2026-12-12',
  notes: 'Shared starting note for the offline merge demo.',
  createdBy: 'Clinic team (demo)',
}

const noteFields = [
  { key: 'patientName' },
  { key: 'age' },
  { key: 'visitDate' },
  { key: 'symptoms', multiline: true },
  { key: 'diagnosis', multiline: true },
  { key: 'treatment', multiline: true },
  { key: 'followUpDate' },
  { key: 'notes', multiline: true },
  { key: 'createdBy' },
]

const fieldTranslationKeys = {
  patientName: 'patientName',
  age: 'age',
  visitDate: 'visitDate',
  symptoms: 'symptoms',
  diagnosis: 'diagnosis',
  treatment: 'treatment',
  followUpDate: 'followUpDate',
  notes: 'notes',
  createdBy: 'createdBy',
}

const editableFields = {
  A: new Set(['symptoms', 'notes']),
  B: new Set(['diagnosis', 'treatment']),
}

function createDevices() {
  const seedDoc = new Y.Doc()
  const note = new Y.Map()
  Object.entries(startingNote).forEach(([key, value]) => note.set(key, value))
  seedDoc.getMap('visitNotes').set(demoNoteId, note)
  const initialUpdate = Y.encodeStateAsUpdate(seedDoc)

  const deviceA = new Y.Doc()
  const deviceB = new Y.Doc()
  Y.applyUpdate(deviceA, initialUpdate)
  Y.applyUpdate(deviceB, initialUpdate)
  seedDoc.destroy()

  return {
    A: { id: 'A', doc: deviceA },
    B: { id: 'B', doc: deviceB },
  }
}

function getNoteMap(device) {
  return device.doc.getMap('visitNotes').get(demoNoteId)
}

function getNoteValues(device) {
  return Object.fromEntries(getNoteMap(device).entries())
}

function DeviceCard({ device, note, isOnline, language, onToggle, onEdit }) {
  const t = useMemo(() => createTranslator(language), [language])
  const editable = editableFields[device.id]
  const deviceLabel = t(device.id === 'A' ? 'deviceA' : 'deviceB')

  return (
    <article className={`demo-device-card device-${device.id.toLowerCase()}`}>
      <header className="demo-device-header">
        <div>
          <p className="eyebrow">{t('independentLocalCopy')}</p>
          <h2>{deviceLabel}</h2>
        </div>
        <span className={`demo-device-status ${isOnline ? 'online' : 'offline'}`}>
          <span aria-hidden="true" />
          {isOnline ? t('online') : t('offline')}
        </span>
      </header>

      <button
        className={`button ${isOnline ? 'button-secondary' : 'button-primary'} demo-toggle`}
        onClick={() => onToggle(device.id)}
        type="button"
      >
        {isOnline
          ? t('takeDeviceOffline', { device: deviceLabel })
          : t('bringDeviceOnline', { device: deviceLabel })}
      </button>

      <p className={`device-local-hint ${isOnline ? '' : 'offline-hint'}`}>
        {isOnline ? t('connectedSharedNote') : t('offlineSavedLocalOnly')}
      </p>

      <div className="demo-note-fields">
        {noteFields.map(({ key, multiline }) => {
          const fieldId = `demo-${device.id}-${key}`
          const label = t(fieldTranslationKeys[key])
          return (
            <div className="demo-note-field" key={key}>
              {editable.has(key) ? (
                <>
                  <label className="demo-field-label" htmlFor={fieldId}>
                    {label}
                    <span className="editable-tag">{t('editableHere')}</span>
                  </label>
                  {multiline ? (
                    <textarea
                      id={fieldId}
                      onChange={(event) => onEdit(device.id, key, event.target.value)}
                      rows="2"
                      value={note[key] ?? ''}
                    />
                  ) : (
                    <input
                      id={fieldId}
                      onChange={(event) => onEdit(device.id, key, event.target.value)}
                      value={note[key] ?? ''}
                    />
                  )}
                </>
              ) : (
                <>
                  <span className="demo-field-label">{label}</span>
                  <span className="demo-readonly-value">{note[key] ?? 'Not recorded'}</span>
                </>
              )}
            </div>
          )
        })}
      </div>
    </article>
  )
}

export default function DemoModePage({ language, onLock, theme, themeError, onThemeChange }) {
  const t = useMemo(() => createTranslator(language), [language])
  const [devices] = useState(createDevices)
  const [online, setOnline] = useState({ A: true, B: true })
  const [revision, setRevision] = useState(0)
  const [merged, setMerged] = useState(false)
  const [events, setEvents] = useState([
    {
      id: 'starting-state',
      time: t('ready'),
      messageKey: 'copiedStartingSnapshot',
      tone: 'neutral',
    },
    {
      id: 'demo-instructions',
      time: t('tryIt'),
      messageKey: 'demoInstructions',
      tone: 'neutral',
    },
  ])
  const loggedEdits = useRef(new Set())

  useEffect(() => {
    const refresh = () => setRevision((value) => value + 1)
    Object.values(devices).forEach(({ doc }) => doc.on('update', refresh))
    return () => {
      Object.values(devices).forEach(({ doc }) => doc.off('update', refresh))
    }
  }, [devices])

  const noteA = useMemo(() => getNoteValues(devices.A), [devices, revision])
  const noteB = useMemo(() => getNoteValues(devices.B), [devices, revision])

  function addEvent(messageKey, values = {}, tone = 'neutral') {
    setEvents((current) => [
      {
        id: crypto.randomUUID(),
        time: new Intl.DateTimeFormat(language === 'hi' ? 'hi-IN' : 'en', { hour: 'numeric', minute: '2-digit' }).format(new Date()),
        messageKey,
        values,
        tone,
      },
      ...current,
    ].slice(0, 8))
  }

  function exchangeUpdates(logMerge) {
    const beforeA = getNoteValues(devices.A)
    const beforeB = getNoteValues(devices.B)
    const changedA = noteFields.filter(({ key }) => beforeA[key] !== startingNote[key])
    const changedB = noteFields.filter(({ key }) => beforeB[key] !== startingNote[key])
    const stateVectorA = Y.encodeStateVector(devices.A.doc)
    const stateVectorB = Y.encodeStateVector(devices.B.doc)
    const updateForA = Y.encodeStateAsUpdate(devices.A.doc, stateVectorB)
    const updateForB = Y.encodeStateAsUpdate(devices.B.doc, stateVectorA)

    Y.applyUpdate(devices.A.doc, updateForB, 'demo-sync')
    Y.applyUpdate(devices.B.doc, updateForA, 'demo-sync')
    setMerged(true)

    if (!logMerge) return
    const changedByA = changedA.map(({ key }) => t(fieldTranslationKeys[key]).toLocaleLowerCase(language === 'hi' ? 'hi-IN' : 'en'))
    const changedByB = changedB.map(({ key }) => t(fieldTranslationKeys[key]).toLocaleLowerCase(language === 'hi' ? 'hi-IN' : 'en'))
    const combinedFields = [...new Set([...changedByA, ...changedByB])]
    if (combinedFields.length === 0) {
      addEvent('yjsAlreadyInSync')
    } else {
      const overlap = changedByA.filter((field) => changedByB.includes(field))
      const fieldJoiner = t('fieldJoiner')
      const explanation = overlap.length
        ? t('mergeOverlappingField', { fields: overlap.join(fieldJoiner) })
        : t('mergeSeparateFields')
      addEvent('mergeSummary', {
        deviceA: t('deviceA'),
        deviceB: t('deviceB'),
        changedA: changedByA.length ? changedByA.join(fieldJoiner) : t('noFieldsChanged'),
        changedB: changedByB.length ? changedByB.join(fieldJoiner) : t('noFieldsChanged'),
        explanation,
      }, 'merged')
    }
    loggedEdits.current.clear()
  }

  function toggleDevice(deviceId) {
    const nextOnline = { ...online, [deviceId]: !online[deviceId] }
    setOnline(nextOnline)
    setMerged(false)

    if (!nextOnline[deviceId]) {
      addEvent('deviceWentOffline', {
        device: t(deviceId === 'A' ? 'deviceA' : 'deviceB'),
      }, 'offline')
      return
    }

    if (nextOnline.A && nextOnline.B) {
      addEvent('devicesOnlineAgain', {}, 'syncing')
      exchangeUpdates(true)
    } else {
      addEvent('deviceOnlineWaiting', {
        device: t(deviceId === 'A' ? 'deviceA' : 'deviceB'),
      }, 'syncing')
    }
  }

  function editField(deviceId, field, value) {
    const noteMap = getNoteMap(devices[deviceId])
    if (noteMap.get(field) === value) return
    noteMap.set(field, value)
    setMerged(false)

    const editKey = `${deviceId}:${field}`
    if (!loggedEdits.current.has(editKey)) {
      loggedEdits.current.add(editKey)
      const fieldLabel = t(fieldTranslationKeys[field]).toLocaleLowerCase(language === 'hi' ? 'hi-IN' : 'en')
      const delivery = online.A && online.B ? t('syncLiveToOtherDevice') : t('savedToLocalYjs')
      addEvent('deviceChangedField', {
        device: t(deviceId === 'A' ? 'deviceA' : 'deviceB'),
        field: fieldLabel,
        delivery,
      })
    }

    if (online.A && online.B) exchangeUpdates(false)
  }

  const bothOnline = online.A && online.B

  return (
    <div className="app-shell demo-shell">
      <header className="app-header demo-header">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true">CN</span>
          <div>
            <p className="eyebrow">{t('demoPresentation')}</p>
            <h1>{t('offlineMergeDemo')}</h1>
          </div>
        </div>
        <div className="demo-header-actions">
          <ThemeCycleButton error={themeError} language={language} onChange={onThemeChange} theme={theme} />
          <a className="button button-secondary demo-back" href="/">{t('backToRegister')}</a>
          <button className="button button-secondary lock-button" onClick={onLock} type="button">{t('lock')}</button>
        </div>
      </header>

      <main className="demo-content">
        <section className="demo-intro">
          <p className="eyebrow">{t('twoDevicesOneNote')}</p>
          <h2>{t('demoHeadline')}</h2>
          <p>{t('demoIntroduction')}</p>
        </section>

        <ol className="demo-steps" aria-label={t('demoSteps')}>
          <li><span>1</span><strong>{t('takeBothOffline')}</strong></li>
          <li><span>2</span><strong>{t('editSameNote')}</strong></li>
          <li><span>3</span><strong>{t('reconnectToMerge')}</strong></li>
        </ol>

        <div className={`demo-merge-status ${bothOnline && merged ? 'complete' : ''}`} role="status">
          <span className="merge-status-icon" aria-hidden="true">
            {bothOnline && merged
              ? <Check size={18} strokeWidth={1.75} />
              : <ArrowLeftRight size={18} strokeWidth={1.75} />}
          </span>
          <div>
            <strong>
              {bothOnline && merged
                ? t('bothDevicesMerged')
                : bothOnline
                  ? t('devicesConnected')
                  : t('offlineChangesLocal')}
            </strong>
            <span>
              {bothOnline && merged
                ? t('independentEditsCombined')
                : t('controlConnections')}
            </span>
          </div>
        </div>

        <section className="demo-devices" aria-label={t('simulatedDevices')}>
          {['A', 'B'].map((deviceId) => (
            <DeviceCard
              device={devices[deviceId]}
              isOnline={online[deviceId]}
              key={deviceId}
              language={language}
              note={deviceId === 'A' ? noteA : noteB}
              onEdit={editField}
              onToggle={toggleDevice}
            />
          ))}
        </section>

        <section className="demo-log-panel" aria-labelledby="demo-log-title">
          <div className="demo-log-header">
            <div>
              <p className="eyebrow">{t('yjsActivity')}</p>
              <h2 id="demo-log-title">{t('mergeLog')}</h2>
            </div>
            <span className="demo-log-count">{t('eventCount', { count: new Intl.NumberFormat(language === 'hi' ? 'hi-IN' : 'en').format(events.length) })}</span>
          </div>
          <ol className="demo-log">
            {events.map((event) => (
              <li className={`demo-log-entry ${event.tone}`} key={event.id}>
                <span className="demo-log-marker" aria-hidden="true" />
                <span className="demo-log-time">{event.time}</span>
                <p>{t(event.messageKey, event.values)}</p>
              </li>
            ))}
          </ol>
          <p className="demo-merge-note">
            {t('mergeBehavior')}
          </p>
        </section>

        <p className="demo-reset-note">{t('demoReset')}</p>
      </main>
    </div>
  )
}
