import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import {
  ArrowLeft,
  BookOpen,
  Filter,
  LockKeyhole,
  Pencil,
  Pin,
  PinOff,
  Plus,
  Search,
  Settings,
  Trash2,
  X,
} from 'lucide-react'
import {
  addNote,
  clearDraft,
  deleteNote,
  flushNotes,
  getDraft,
  getSyncStatus,
  listNotes,
  requestSync,
  saveDraft,
  subscribeToNotes,
  subscribeToSyncStatus,
  startNotesStore,
  stopNotesStore,
  updateNote,
  whenReady,
} from './store/notes.js'
import { createStaffPin, hasStaffPin, unlockWithStaffPin } from './store/auth.js'
import DemoModePage from './DemoModePage.jsx'
import SettingsPage from './SettingsPage.jsx'
import ThemeCycleButton from './ThemeCycleButton.jsx'
import { readSavedTheme, saveTheme, themeOptions } from './theme.js'
import { readDeviceSettings, saveDeviceSettings } from './deviceSettings.js'
import { completeFirstRunGuide, hasCompletedFirstRunGuide } from './firstRunGuide.js'
import { startInactivityLock } from './inactivityLock.js'
import { filterRegisterNotes } from './registerFilters.js'
import { createTranslator } from './translations.js'

const blankNote = {
  patientName: '',
  age: '',
  visitDate: '',
  symptoms: '',
  diagnosis: '',
  treatment: '',
  followUpDate: '',
  notes: '',
  createdBy: '',
}

const pinnedNotesStorageKey = 'clinicnotes-pinned-note-ids-v1'
const iconStrokeWidth = 1.75
const registerFilters = [
  ['all', 'allNotes'],
  ['today', 'today'],
  ['this-week', 'thisWeek'],
  ['needs-follow-up', 'needsFollowUp'],
  ['not-synced-yet', 'notSyncedYet'],
]

function prefersReducedMotion() {
  const motionSetting = document.documentElement.dataset.motion
  return motionSetting === 'on' || (
    motionSetting === 'system' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  )
}

function triggerHaptic(duration = 10) {
  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    navigator.vibrate(duration)
  }
}

function DraggableBottomSheet({ animateOnOpen = true, children, closeLabel, onDismiss, title }) {
  const sheetRef = useRef(null)
  const dragRef = useRef(null)
  const closeTimer = useRef(null)
  const onDismissRef = useRef(onDismiss)
  const previousFocusRef = useRef(null)
  const headingId = useId()
  const [isOpen, setIsOpen] = useState(!animateOnOpen)

  onDismissRef.current = onDismiss

  useEffect(() => {
    previousFocusRef.current = document.activeElement
    const frame = animateOnOpen ? window.requestAnimationFrame(() => setIsOpen(true)) : null
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      if (frame !== null) window.cancelAnimationFrame(frame)
      window.clearTimeout(closeTimer.current)
      document.body.style.overflow = previousOverflow
      if (previousFocusRef.current?.isConnected) previousFocusRef.current.focus()
    }
  }, [animateOnOpen])

  useEffect(() => {
    if (!isOpen || !animateOnOpen) return undefined
    const firstControl = sheetRef.current?.querySelector('input:not([disabled])')
      || sheetRef.current?.querySelector('button:not([disabled])')
    firstControl?.focus({ preventScroll: true })
    function handleKeyDown(event) {
      if (event.key === 'Escape') {
        event.preventDefault()
        requestClose()
      }
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [animateOnOpen, isOpen])

  function requestClose() {
    if (closeTimer.current) return
    const sheet = sheetRef.current
    sheet?.style.removeProperty('transform')
    sheet?.style.removeProperty('transition')
    setIsOpen(false)
    closeTimer.current = window.setTimeout(async () => {
      const dismissed = await onDismissRef.current()
      closeTimer.current = null
      if (dismissed === false) {
        setIsOpen(true)
        if (sheetRef.current) {
          sheetRef.current.style.removeProperty('transform')
          sheetRef.current.style.removeProperty('transition')
        }
      }
    }, prefersReducedMotion() ? 0 : 320)
  }

  function handleDragStart(event) {
    if (event.button !== 0 || closeTimer.current || event.target.closest('button')) return
    dragRef.current = {
      pointerId: event.pointerId,
      startY: event.clientY,
      startTime: event.timeStamp,
      lastY: event.clientY,
      lastTime: event.timeStamp,
      velocity: 0,
    }
    event.currentTarget.setPointerCapture(event.pointerId)
    if (sheetRef.current) sheetRef.current.style.transition = 'none'
  }

  function handleDragMove(event) {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== event.pointerId || !sheetRef.current) return
    const elapsed = Math.max(1, event.timeStamp - drag.lastTime)
    drag.velocity = (event.clientY - drag.lastY) / elapsed
    drag.lastY = event.clientY
    drag.lastTime = event.timeStamp
    const distance = Math.max(0, event.clientY - drag.startY)
    sheetRef.current.style.transform = `translateY(${distance}px)`
  }

  function handleDragEnd(event) {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    const distance = Math.max(0, event.clientY - drag.startY)
    const velocity = (event.clientY - drag.lastY) / Math.max(1, event.timeStamp - drag.lastTime)
    const averageVelocity = distance / Math.max(1, event.timeStamp - drag.startTime)
    const shouldDismiss =
      distance > Math.min((sheetRef.current?.clientHeight || 0) * 0.25, 112) ||
      (distance > 16 && (velocity > 0.4 || drag.velocity > 0.4 || averageVelocity > 0.4))
    dragRef.current = null
    sheetRef.current?.style.removeProperty('transform')
    sheetRef.current?.style.removeProperty('transition')
    if (shouldDismiss) requestClose()
  }

  function handleDragCancel() {
    dragRef.current = null
    sheetRef.current?.style.removeProperty('transform')
    sheetRef.current?.style.removeProperty('transition')
  }

  return (
    <div
      aria-hidden={!isOpen}
      className={`bottom-sheet-backdrop${isOpen ? ' is-open' : ''}`}
      onClick={(event) => {
        if (event.target === event.currentTarget) requestClose()
      }}
    >
      <section
        aria-labelledby={headingId}
        aria-modal="true"
        className={`bottom-sheet${isOpen ? ' is-open' : ''}`}
        ref={sheetRef}
        role="dialog"
      >
        <div
          className="bottom-sheet-header"
          onPointerCancel={handleDragCancel}
          onPointerDown={handleDragStart}
          onPointerMove={handleDragMove}
          onPointerUp={handleDragEnd}
        >
          <span className="sheet-grabber" aria-hidden="true" />
          <h2 id={headingId}>{title}</h2>
          <button
            aria-label={closeLabel}
            className="sheet-close-button"
            onClick={requestClose}
            type="button"
          >
            <X aria-hidden="true" size={20} strokeWidth={iconStrokeWidth} />
          </button>
        </div>
        <div className="bottom-sheet-content">
          {typeof children === 'function' ? children(requestClose) : children}
        </div>
      </section>
    </div>
  )
}

function readPinnedNoteIds() {
  try {
    const saved = window.localStorage.getItem(pinnedNotesStorageKey)
    if (!saved) return { ids: [], error: '' }
    const ids = JSON.parse(saved)
    if (!Array.isArray(ids) || !ids.every((id) => typeof id === 'string')) {
      throw new Error('Saved pinned note IDs are invalid.')
    }
    return { ids: [...new Set(ids)], error: '' }
  } catch (error) {
    return {
      ids: [],
      error: `Could not read pinned notes on this device: ${error.message}`,
    }
  }
}

function formValues(note) {
  return {
    patientName: note.patientName,
    age: note.age ?? '',
    visitDate: note.visitDate,
    symptoms: note.symptoms,
    diagnosis: note.diagnosis,
    treatment: note.treatment,
    followUpDate: note.followUpDate,
    notes: note.notes,
    createdBy: note.createdBy,
  }
}

function formatDate(value, language) {
  if (!value) return createTranslator(language)('notRecorded')
  const date = new Date(`${value}T00:00:00`)
  return Number.isNaN(date.getTime())
    ? value
    : new Intl.DateTimeFormat(language === 'hi' ? 'hi-IN' : 'en', { dateStyle: 'medium' }).format(date)
}

function PinScreen({ isSetup, isBusy, isUnavailable = false, error, language, onSubmit, theme, themeError, onThemeChange }) {
  const [pin, setPin] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [pinInputReady, setPinInputReady] = useState(false)
  const t = useMemo(() => createTranslator(language), [language])

  function handleSubmit(event) {
    event.preventDefault()
    onSubmit(pin, confirmation)
  }

  return (
    <div className="app-shell pin-shell">
      <header className="app-header pin-header">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true">CN</span>
          <div>
            <p className="eyebrow">{t('appTagline')}</p>
            <h1>ClinicNotes</h1>
          </div>
        </div>
        <ThemeCycleButton error={themeError} language={language} onChange={onThemeChange} theme={theme} />
      </header>
      <main className="pin-content">
        <section className="pin-card" aria-labelledby="pin-title">
          <div className="pin-lock-icon" aria-hidden="true">PIN</div>
          <p className="eyebrow">{isSetup ? t('firstSetup') : t('staffAccess')}</p>
          <h2 id="pin-title">{isSetup ? t('createPin') : t('unlockVisitNotes')}</h2>
          <p className="pin-description">
            {isSetup
              ? t('pinSetupDescription')
              : t('pinUnlockDescription')}
          </p>
          {error && <p className="error-message" role="alert">{error}</p>}
          {!isUnavailable && (
            <form className="pin-form" onSubmit={handleSubmit}>
              <label className="field" htmlFor="staff-pin">
                {t('staffPin')}
                <input
                  autoComplete="off"
                  disabled={isBusy}
                  id="staff-pin"
                  inputMode="numeric"
                  maxLength="12"
                  minLength="6"
                  name="staffPin"
                  onChange={(event) => setPin(event.target.value)}
                  onFocus={() => setPinInputReady(true)}
                  pattern="[0-9]{6,12}"
                  readOnly={!pinInputReady}
                  required
                  type="password"
                  value={pin}
                />
              </label>
              {isSetup && (
                <label className="field" htmlFor="staff-pin-confirm">
                  {t('confirmPin')}
                  <input
                    autoComplete="off"
                    disabled={isBusy}
                    id="staff-pin-confirm"
                    inputMode="numeric"
                    maxLength="12"
                    minLength="6"
                    name="staffPinConfirm"
                    onChange={(event) => setConfirmation(event.target.value)}
                    onFocus={() => setPinInputReady(true)}
                    pattern="[0-9]{6,12}"
                    readOnly={!pinInputReady}
                    required
                    type="password"
                    value={confirmation}
                  />
                </label>
              )}
              <button className="button button-primary pin-submit" disabled={isBusy} type="submit">
                {isBusy ? t('unlocking') : isSetup ? t('setPinContinue') : t('unlockNotes')}
              </button>
            </form>
          )}
          {!isUnavailable && (
            <p className="pin-warning">
              {t('pinWarning')}
            </p>
          )}
        </section>
      </main>
    </div>
  )
}

function FirstRunGuide({ error, language, onComplete, onThemeChange, theme, themeError }) {
  const [step, setStep] = useState(0)
  const t = useMemo(() => createTranslator(language), [language])
  const steps = [
    { title: 'offlineGuideStepOneTitle', body: 'offlineGuideStepOneBody' },
    { title: 'offlineGuideStepTwoTitle', body: 'offlineGuideStepTwoBody' },
    { title: 'offlineGuideStepThreeTitle', body: 'offlineGuideStepThreeBody' },
  ]
  const currentStep = steps[step]

  return (
    <div className="app-shell pin-shell">
      <header className="app-header pin-header">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true">CN</span>
          <div>
            <p className="eyebrow">{t('appTagline')}</p>
            <h1>ClinicNotes</h1>
          </div>
        </div>
        <ThemeCycleButton error={themeError} language={language} onChange={onThemeChange} theme={theme} />
      </header>
      <main className="pin-content guide-content">
        <section className="offline-guide" aria-labelledby="offline-guide-title" aria-live="polite">
          <p className="offline-guide-count">{t('offlineGuideProgress', { current: step + 1 })}</p>
          <div className="offline-guide-progress" aria-hidden="true">
            {steps.map((guideStep, index) => (
              <span className={index <= step ? 'active' : ''} key={guideStep.title} />
            ))}
          </div>
          <h2 id="offline-guide-title">{t(currentStep.title)}</h2>
          <p className="offline-guide-copy">{t(currentStep.body)}</p>
          {error && <p className="error-message" role="alert">{error}</p>}
          <div className="offline-guide-actions">
            {step > 0 && (
              <button
                className="button secondary-button"
                onClick={() => setStep((current) => current - 1)}
                type="button"
              >
                {t('guideBack')}
              </button>
            )}
            <button
              className="button button-primary"
              onClick={() => {
                if (step === steps.length - 1) onComplete()
                else setStep((current) => current + 1)
              }}
              type="button"
            >
              {step === steps.length - 1 ? t('guideFinish') : t('guideNext')}
            </button>
          </div>
          {step < steps.length - 1 && (
            <button className="offline-guide-skip" onClick={onComplete} type="button">
              {t('guideSkip')}
            </button>
          )}
        </section>
      </main>
    </div>
  )
}

function NotesPage({
  language,
  onLock,
  onPreferenceChange,
  onThemeChange,
  settings,
  settingsError,
  theme,
  themeError,
}) {
  const t = useMemo(() => createTranslator(language), [language])
  const translatorRef = useRef(t)
  translatorRef.current = t
  const [notes, setNotes] = useState([])
  const [search, setSearch] = useState('')
  const [activeTab, setActiveTab] = useState('notes')
  const [activeFilter, setActiveFilter] = useState('all')
  const [formMode, setFormMode] = useState(null)
  const [formOpenedByUser, setFormOpenedByUser] = useState(false)
  const [editingId, setEditingId] = useState(null)
  const [values, setValues] = useState(blankNote)
  const [syncStatus, setSyncStatus] = useState(getSyncStatus)
  const [isLoading, setIsLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [error, setError] = useState('')
  const [draftError, setDraftError] = useState('')
  const [savedPinnedNoteIds] = useState(readPinnedNoteIds)
  const [pinError, setPinError] = useState(
    savedPinnedNoteIds.error ? t('pinLoadError', { message: savedPinnedNoteIds.error }) : '',
  )
  const [draftSaveStatus, setDraftSaveStatus] = useState('saved')
  const [recentlySyncedIds, setRecentlySyncedIds] = useState([])
  const [pinnedNoteIds, setPinnedNoteIds] = useState(() => new Set(savedPinnedNoteIds.ids))
  const [deleteToasts, setDeleteToasts] = useState([])
  const searchInput = useRef(null)
  const swipeStart = useRef(null)
  const [isTitleCollapsed, setIsTitleCollapsed] = useState(() => window.scrollY > 64)
  const [selectedNoteId, setSelectedNoteId] = useState(null)
  const [transitionNoteId, setTransitionNoteId] = useState(null)
  const [isFilterSheetOpen, setIsFilterSheetOpen] = useState(false)
  const [isRefreshing, setIsRefreshing] = useState(false)
  const refreshLineRef = useRef(null)
  const pullStart = useRef(null)
  const refreshTimer = useRef(null)
  const longPressTimer = useRef(null)
  const longPressStart = useRef(null)
  const longPressTriggered = useRef(false)
  const viewTransitionRef = useRef(null)
  const deleteToastTimers = useRef(new Map())
  const latestDraftSave = useRef(0)
  const previousPendingIds = useRef(new Set(syncStatus.pendingNoteIds || []))
  const previousSyncComplete = useRef(Boolean(syncStatus.isSynced))
  const selectedNote = notes.find((note) => note.id === selectedNoteId) || null

  const pendingNoteKey = [...(syncStatus.pendingNoteIds || [])].sort().join('\u001f')
  const pendingNoteIds = useMemo(
    () => new Set(syncStatus.pendingNoteIds || []),
    [pendingNoteKey],
  )

  useEffect(() => {
    let active = true
    let notesLoaded = false
    const unsubscribe = subscribeToNotes(setNotes)
    whenReady()
      .then(() => {
        if (!active) return null
        const currentNotes = listNotes()
        setNotes(currentNotes)
        setIsLoading(false)
        notesLoaded = true
        return getDraft()
      })
      .then((draft) => {
        if (!active || !draft) return
        const restoredValues = { ...blankNote, ...draft.values }
        let restoredMode = draft.formMode
        let restoredId = draft.editingId
        if (!['add', 'edit'].includes(restoredMode)) {
          throw new Error(translatorRef.current('savedDraftTypeError'))
        }
        if (restoredMode === 'edit' && !listNotes().some((note) => note.id === restoredId)) {
          restoredMode = 'add'
          restoredId = crypto.randomUUID()
          setError(translatorRef.current('recoveredDraftWarning'))
          saveDraft({ formMode: restoredMode, editingId: restoredId, values: restoredValues })
            .then(flushNotes)
            .catch((saveError) => {
              if (active) setDraftError(translatorRef.current('recoverDraftError', { message: saveError.message }))
            })
        }
        if (restoredMode === 'add' && !restoredId) restoredId = crypto.randomUUID()
        setFormOpenedByUser(false)
        setFormMode(restoredMode)
        setEditingId(restoredId)
        setValues(restoredValues)
        setDraftSaveStatus('saved')
      })
      .catch((loadError) => {
        if (!active) return
        if (notesLoaded) {
          setDraftError(translatorRef.current('openDraftError', { message: loadError.message }))
        } else {
          setLoadError(translatorRef.current('loadingSavedNotesError', { message: loadError.message }))
          setIsLoading(false)
        }
      })
    return () => {
      active = false
      unsubscribe()
    }
  }, [])

  useEffect(() => {
    return subscribeToSyncStatus(setSyncStatus)
  }, [])

  useEffect(() => {
    if (activeTab === 'search') searchInput.current?.focus()
  }, [activeTab])

  useEffect(() => {
    const updateTitle = () => {
      const shouldCollapse = window.scrollY > 64
      setIsTitleCollapsed((current) => current === shouldCollapse ? current : shouldCollapse)
    }
    updateTitle()
    window.addEventListener('scroll', updateTitle, { passive: true })
    return () => window.removeEventListener('scroll', updateTitle)
  }, [])

  useEffect(() => () => {
    deleteToastTimers.current.forEach((timer) => window.clearTimeout(timer))
    window.clearTimeout(refreshTimer.current)
    window.clearTimeout(longPressTimer.current)
  }, [])

  useEffect(() => {
    const currentPendingIds = new Set(syncStatus.pendingNoteIds || [])
    const completedIds = [...previousPendingIds.current]
      .filter((id) => !currentPendingIds.has(id))
    previousPendingIds.current = currentPendingIds
    if (!completedIds.length) return undefined

    setRecentlySyncedIds((current) => [...new Set([...current, ...completedIds])])
    const timeout = window.setTimeout(() => {
      setRecentlySyncedIds((current) => current.filter((id) => !completedIds.includes(id)))
    }, 650)
    return () => window.clearTimeout(timeout)
  }, [pendingNoteKey])

  useEffect(() => {
    if (!previousSyncComplete.current && syncStatus.isSynced) triggerHaptic()
    previousSyncComplete.current = Boolean(syncStatus.isSynced)
  }, [syncStatus.isSynced])

  useEffect(() => {
    if (!isRefreshing || !syncStatus.isSynced) return undefined
    const timeout = window.setTimeout(() => {
      setIsRefreshing(false)
      if (refreshLineRef.current) refreshLineRef.current.style.transform = 'scaleX(0)'
    }, 240)
    return () => window.clearTimeout(timeout)
  }, [isRefreshing, syncStatus.isSynced])

  useEffect(() => {
    if (selectedNoteId && !notes.some((note) => note.id === selectedNoteId)) {
      setSelectedNoteId(null)
      setTransitionNoteId(null)
    }
  }, [notes, selectedNoteId])

  function autosaveDraft(draft) {
    const version = ++latestDraftSave.current
    setDraftSaveStatus('saving')
    setDraftError('')
    try {
      saveDraft(draft)
        .then(() => flushNotes())
        .then(() => {
          if (version === latestDraftSave.current) setDraftSaveStatus('saved')
        })
        .catch((saveError) => {
          if (version !== latestDraftSave.current) return
          setDraftSaveStatus('error')
          setDraftError(t('saveDraftError', { message: saveError.message }))
        })
    } catch (saveError) {
      setDraftSaveStatus('error')
      setDraftError(t('saveDraftError', { message: saveError.message }))
    }
  }

  const filteredNotes = useMemo(() => filterRegisterNotes(notes, {
    filter: activeFilter,
    pendingNoteIds,
    pinnedNoteIds,
    search,
  }), [activeFilter, notes, pendingNoteKey, pinnedNoteIds, search])

  function setPinned(noteId, shouldBePinned) {
    const nextPinnedIds = new Set(pinnedNoteIds)
    if (shouldBePinned) nextPinnedIds.add(noteId)
    else nextPinnedIds.delete(noteId)
    setPinnedNoteIds(nextPinnedIds)
    try {
      window.localStorage.setItem(pinnedNotesStorageKey, JSON.stringify([...nextPinnedIds]))
      setPinError('')
    } catch (saveError) {
      setPinError(t('pinSaveError', { message: saveError.message }))
    }
  }

  function togglePinned(note) {
    setPinned(note.id, !pinnedNoteIds.has(note.id))
  }

  function showNote(noteId) {
    setActiveTab('notes')
    if (prefersReducedMotion() || typeof document.startViewTransition !== 'function') {
      setTransitionNoteId(null)
      setSelectedNoteId(noteId)
      return
    }

    const registerTitle = document.getElementById(`register-title-${noteId}`)
    if (!registerTitle) {
      setSelectedNoteId(noteId)
      return
    }
    registerTitle.style.viewTransitionName = 'note-shared'
    const transition = document.startViewTransition(() => {
      flushSync(() => {
        setTransitionNoteId(noteId)
        setSelectedNoteId(noteId)
      })
    })
    viewTransitionRef.current = transition
    transition.finished.then(() => {
      if (viewTransitionRef.current === transition) viewTransitionRef.current = null
    })
  }

  function closeNote() {
    if (prefersReducedMotion() || typeof document.startViewTransition !== 'function') {
      setSelectedNoteId(null)
      setTransitionNoteId(null)
      return
    }

    const transition = document.startViewTransition(() => {
      flushSync(() => setSelectedNoteId(null))
    })
    viewTransitionRef.current = transition
    transition.finished.then(() => {
      if (viewTransitionRef.current === transition) viewTransitionRef.current = null
      setTransitionNoteId(null)
    })
  }

  function requestManualSync() {
    setError('')
    setIsRefreshing(true)
    if (refreshLineRef.current) refreshLineRef.current.style.transform = 'scaleX(1)'
    window.clearTimeout(refreshTimer.current)
    refreshTimer.current = window.setTimeout(() => {
      setIsRefreshing(false)
      if (refreshLineRef.current) refreshLineRef.current.style.transform = 'scaleX(0)'
    }, 8000)
    try {
      requestSync()
    } catch (syncError) {
      window.clearTimeout(refreshTimer.current)
      setIsRefreshing(false)
      if (refreshLineRef.current) refreshLineRef.current.style.transform = 'scaleX(0)'
      setError(t('refreshSyncError', { message: syncError.message }))
    }
  }

  function handlePullStart(event) {
    if (isRefreshing || formMode || selectedNoteId || window.scrollY > 0 || event.touches.length !== 1) {
      pullStart.current = null
      return
    }
    pullStart.current = { y: event.touches[0].clientY }
  }

  function handlePullMove(event) {
    if (!pullStart.current || event.touches.length !== 1 || window.scrollY > 0) return
    const distance = Math.max(0, event.touches[0].clientY - pullStart.current.y)
    if (refreshLineRef.current) {
      refreshLineRef.current.style.transform = `scaleX(${Math.min(distance / 72, 1)})`
    }
  }

  function handlePullEnd(event) {
    if (!pullStart.current || event.changedTouches.length !== 1) return
    const distance = event.changedTouches[0].clientY - pullStart.current.y
    pullStart.current = null
    if (distance >= 72) {
      requestManualSync()
    } else if (refreshLineRef.current) {
      refreshLineRef.current.style.transform = 'scaleX(0)'
    }
  }

  function handlePullCancel() {
    pullStart.current = null
    if (!isRefreshing && refreshLineRef.current) {
      refreshLineRef.current.style.transform = 'scaleX(0)'
    }
  }

  function handleLongPressStart(event, note) {
    if (event.button !== 0) return
    window.clearTimeout(longPressTimer.current)
    longPressTriggered.current = false
    longPressStart.current = { x: event.clientX, y: event.clientY }
    longPressTimer.current = window.setTimeout(() => {
      longPressTriggered.current = true
      togglePinned(note)
      triggerHaptic()
    }, 500)
  }

  function handleLongPressMove(event) {
    if (!longPressStart.current) return
    if (Math.hypot(event.clientX - longPressStart.current.x, event.clientY - longPressStart.current.y) > 12) {
      window.clearTimeout(longPressTimer.current)
      longPressStart.current = null
    }
  }

  function handleLongPressEnd(cancelled = false) {
    window.clearTimeout(longPressTimer.current)
    longPressStart.current = null
    if (cancelled) longPressTriggered.current = false
  }

  function openRowNote(event, note) {
    if (longPressTriggered.current) {
      event.preventDefault()
      longPressTriggered.current = false
      return
    }
    showNote(note.id)
  }

  function dismissDeleteToast(toastId) {
    const timer = deleteToastTimers.current.get(toastId)
    if (timer) window.clearTimeout(timer)
    deleteToastTimers.current.delete(toastId)
    setDeleteToasts((current) => current.filter(({ id }) => id !== toastId))
  }

  async function undoDelete(toast) {
    dismissDeleteToast(toast.id)
    try {
      addNote(toast.note, toast.note.id)
      setNotes(listNotes())
      if (toast.wasPinned) setPinned(toast.note.id, true)
    } catch (restoreError) {
      setError(t('undoDeleteError', { message: restoreError.message }))
      return
    }
    triggerHaptic()
    try {
      await flushNotes()
    } catch (saveError) {
      setError(t('undoDeletePersistenceError', { message: saveError.message }))
    }
  }

  function startAdd() {
    setActiveTab('notes')
    setFormOpenedByUser(true)
    setError('')
    setDraftError('')
    setEditingId(null)
    setValues({ ...blankNote })
    const draftId = crypto.randomUUID()
    setEditingId(draftId)
    setFormMode('add')
    autosaveDraft({ formMode: 'add', editingId: draftId, values: blankNote })
  }

  function startEdit(note) {
    setActiveTab('notes')
    setFormOpenedByUser(true)
    setError('')
    setDraftError('')
    setEditingId(note.id)
    const nextValues = formValues(note)
    setValues(nextValues)
    setFormMode('edit')
    autosaveDraft({ formMode: 'edit', editingId: note.id, values: nextValues })
  }

  async function finishForm() {
    setError('')
    if (formMode === 'add' && !Object.values(values).some((value) => String(value ?? '').trim())) {
      try {
        await clearDraft()
        await flushNotes()
        setFormMode(null)
        setFormOpenedByUser(false)
        setEditingId(null)
        return true
      } catch (draftClearError) {
        setError(t('emptyDraftError', { message: draftClearError.message }))
        return false
      }
    }

    if (!values.patientName.trim()) {
      setError(t('patientRequired'))
      return false
    }

    try {
      if (formMode === 'edit') {
        if (!updateNote(editingId, values)) {
          throw new Error(t('noteEntryMissing'))
        }
      } else {
        addNote(values, editingId || crypto.randomUUID())
      }
      await flushNotes()
      await clearDraft()
      await flushNotes()
      setNotes(listNotes())
      setFormMode(null)
      setFormOpenedByUser(false)
      setEditingId(null)
      setDraftSaveStatus('saved')
      return true
    } catch (finishError) {
      setError(t('finishNoteError', { message: finishError.message }))
      return false
    }
  }

  function handleChange(event) {
    const { name, value } = event.target
    const nextValues = { ...values, [name]: value }
    setValues(nextValues)
    autosaveDraft({ formMode, editingId, values: nextValues })
  }

  function handleDelete(note) {
    setError('')
    try {
      if (!deleteNote(note.id)) {
        throw new Error(t('deleteNoteMissing'))
      }
      const wasPinned = pinnedNoteIds.has(note.id)
      if (wasPinned) setPinned(note.id, false)
      setNotes(listNotes())
      const toastId = crypto.randomUUID()
      setDeleteToasts((current) => [...current, { id: toastId, note, wasPinned }])
      deleteToastTimers.current.set(toastId, window.setTimeout(() => {
        setDeleteToasts((current) => current.filter(({ id }) => id !== toastId))
        deleteToastTimers.current.delete(toastId)
      }, 8000))
    } catch (deleteError) {
      setError(t('deleteNoteError', { message: deleteError.message }))
    }
  }

  function handleSwipeStart(event) {
    if (event.touches.length !== 1) {
      swipeStart.current = null
      return
    }
    const touch = event.touches[0]
    swipeStart.current = { x: touch.clientX, y: touch.clientY }
  }

  function handleSwipeEnd(event, note) {
    if (!swipeStart.current || event.changedTouches.length !== 1) return
    const touch = event.changedTouches[0]
    const deltaX = touch.clientX - swipeStart.current.x
    const deltaY = touch.clientY - swipeStart.current.y
    swipeStart.current = null
    if (Math.abs(deltaX) < 80 || Math.abs(deltaX) < Math.abs(deltaY)) return
    if (deltaX > 0) togglePinned(note)
    else handleDelete(note)
  }

  const syncLabel = syncStatus.isOnline
    ? syncStatus.isSynced
      ? t('allSynced')
      : t('syncing')
    : syncStatus.hasPendingChanges
      ? t('savedSyncPending')
      : t('savedOnDevice')

  const draftMessage = draftSaveStatus === 'saving'
    ? t('draftSaving')
    : draftSaveStatus === 'error'
      ? t('draftNotSaved')
      : t('draftSaved')
  const currentFilter = registerFilters.find(([filter]) => filter === activeFilter) || registerFilters[0]
  const currentFilterLabel = t(currentFilter[1])

  async function clearUnreadableDraft() {
    try {
      await clearDraft()
      await flushNotes()
      setDraftError('')
    } catch (clearError) {
      setDraftError(t('closeDraftError', { message: clearError.message }))
    }
  }

  const bottomNavigation = (
    <nav className="bottom-navigation" aria-label={t('primaryNavigation')}>
      {[
        { id: 'notes', label: t('navNotes'), Icon: BookOpen },
        { id: 'search', label: t('navSearch'), Icon: Search },
        { id: 'settings', label: t('settings'), Icon: Settings },
      ].map(({ id, label, Icon }) => (
        <button
          aria-current={activeTab === id ? 'page' : undefined}
          className="bottom-navigation-button"
          key={id}
          onClick={() => {
            setActiveTab(id)
            if (id === 'notes') {
              setSearch('')
            } else {
              setSelectedNoteId(null)
              setTransitionNoteId(null)
            }
          }}
          type="button"
        >
          <Icon aria-hidden="true" size={20} strokeWidth={iconStrokeWidth} />
          <span>{label}</span>
        </button>
      ))}
    </nav>
  )

  const deleteToastRegion = deleteToasts.length > 0 && (
    <div className="undo-toast-region" aria-live="polite">
      {deleteToasts.map((toast) => (
        <div className="undo-toast" key={toast.id} role="status">
          <span>{t('noteDeletedToast')}</span>
          <button className="undo-toast-button" onClick={() => undoDelete(toast)} type="button">
            {t('undo')}
          </button>
        </div>
      ))}
    </div>
  )

  if (activeTab === 'settings') {
    return (
      <div className="notes-app">
        <SettingsPage
          language={language}
          notes={notes}
          notesReady={!isLoading && !loadError}
          onBack={() => setActiveTab('notes')}
          onPreferenceChange={onPreferenceChange}
          onThemeChange={onThemeChange}
          settings={settings}
          settingsError={settingsError}
          theme={theme}
          themeError={themeError}
        />
        {deleteToastRegion}
        {bottomNavigation}
      </div>
    )
  }

  return (
    <div className={`notes-app${isTitleCollapsed ? ' title-collapsed' : ''}`}>
      <div className={`refresh-progress${isRefreshing ? ' is-active' : ''}`} aria-hidden="true">
        <span className="refresh-progress-fill" ref={refreshLineRef}>
          <span className="refresh-progress-sweep" />
        </span>
      </div>
      {isRefreshing && <span className="visually-hidden" role="status">{t('syncing')}</span>}
      <header className="notes-header">
        <div className="notes-header-leading">
          <span className="notes-brand">ClinicNotes</span>
          <span className="notes-collapsed-title" aria-hidden="true">
            {selectedNote?.patientName || (activeTab === 'search' ? t('navSearch') : t('visitNotes'))}
          </span>
        </div>
        <div className="notes-header-actions">
          <div className="notes-connection">
            <span className={`connection-state ${syncStatus.isOnline ? 'online' : 'offline'}`} role="status">
              {syncStatus.isOnline ? t('online') : t('offline')}
            </span>
            <span className="sync-copy" aria-live="polite">{syncLabel}</span>
          </div>
          <ThemeCycleButton error={themeError} language={language} onChange={onThemeChange} theme={theme} />
          <button className="register-button secondary-button header-lock-button" onClick={onLock} type="button">
            <LockKeyhole aria-hidden="true" size={18} strokeWidth={iconStrokeWidth} />
            {t('lockNotes')}
          </button>
        </div>
      </header>

      <main
        className="notes-main"
        onTouchCancel={handlePullCancel}
        onTouchEnd={handlePullEnd}
        onTouchMove={handlePullMove}
        onTouchStart={handlePullStart}
      >
        {syncStatus.storageError && (
          <p className="register-error" role="alert">
            {t('encryptedWriteError', { message: syncStatus.storageError })}
          </p>
        )}
        {error && <p className="register-error" role="alert">{error}</p>}
        {pinError && <p className="register-error" role="alert">{pinError}</p>}
        {draftError && (
          <div className="register-error" role="alert">
            <p>{draftError}</p>
            {!formMode && (
              <button className="register-button secondary-button" onClick={clearUnreadableDraft} type="button">
                {t('clearSavedDraft')}
              </button>
            )}
          </div>
        )}

        {selectedNote ? (
          <section className="note-detail-view" aria-labelledby="note-detail-title">
            <div className="note-detail-toolbar">
              <button className="register-button secondary-button" onClick={closeNote} type="button">
                <ArrowLeft aria-hidden="true" size={18} strokeWidth={iconStrokeWidth} />
                {t('backToRegister')}
              </button>
              <span
                className={`note-stamp ${pendingNoteIds.has(selectedNote.id) ? 'local-stamp' : 'synced-stamp'}`}
              >
                {pendingNoteIds.has(selectedNote.id) ? t('onThisDevice') : t('synced')}
              </span>
            </div>
            <h1
              id="note-detail-title"
              style={transitionNoteId === selectedNote.id ? { viewTransitionName: 'note-shared' } : undefined}
            >
              {selectedNote.patientName || t('unnamedPatient')}
            </h1>
            <p className="note-detail-meta">
              {selectedNote.age == null ? t('ageNotRecorded') : t('yearsOld', {
                age: new Intl.NumberFormat(language === 'hi' ? 'hi-IN' : 'en').format(selectedNote.age),
              })}
              <span aria-hidden="true"> · </span>
              {formatDate(selectedNote.visitDate, language)}
            </p>
            <dl className="note-detail-fields">
              {[
                [t('symptoms'), selectedNote.symptoms],
                [t('diagnosis'), selectedNote.diagnosis],
                [t('treatment'), selectedNote.treatment],
                [t('followUpDate'), selectedNote.followUpDate && formatDate(selectedNote.followUpDate, language)],
                [t('notes'), selectedNote.notes],
                [t('createdBy'), selectedNote.createdBy],
              ].map(([label, value]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>{value || t('notRecorded')}</dd>
                </div>
              ))}
            </dl>
            <button
              className="register-button secondary-button note-detail-edit"
              onClick={() => startEdit(selectedNote)}
              type="button"
            >
              <Pencil aria-hidden="true" size={18} strokeWidth={iconStrokeWidth} />
              {t('edit')}
            </button>
          </section>
        ) : (
          <>
            <div className="register-toolbar">
              <div>
                <h1 className="register-title">{activeTab === 'search' ? t('navSearch') : t('visitNotes')}</h1>
                <p>{new Intl.NumberFormat(language === 'hi' ? 'hi-IN' : 'en').format(notes.length)} {notes.length === 1 ? t('recordCountOne') : t('recordCountMany')}</p>
              </div>
              <button className="register-button primary-button add-note-button" onClick={startAdd} type="button">
                <Plus aria-hidden="true" size={20} strokeWidth={iconStrokeWidth} />
                {t('addVisitNote')}
              </button>
            </div>

            {activeTab === 'search' && (
              <label className="register-search" htmlFor="note-search">
                {t('searchLabel')}
                <input
                  autoComplete="off"
                  id="note-search"
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder={t('searchPlaceholder')}
                  ref={searchInput}
                  type="search"
                  value={search}
                />
              </label>
            )}

            <button
              aria-label={`${t('filterNotes')}: ${currentFilterLabel}`}
              className="register-filter-trigger"
              onClick={() => setIsFilterSheetOpen(true)}
              type="button"
            >
              <Filter aria-hidden="true" size={18} strokeWidth={iconStrokeWidth} />
              <span>{t('filterNotes')}</span>
              <strong>{currentFilterLabel}</strong>
            </button>
            <p className="register-swipe-hint">{t('swipeHint')}</p>

            <section className="register-section" aria-busy={isLoading} aria-label={t('patientVisitNotes')}>
              {isLoading ? (
                <div className="register-skeleton-list" role="status" aria-label={t('loadingSavedNotes')}>
                  <span className="visually-hidden">{t('loadingSavedNotes')}</span>
                  {[0, 1, 2, 3].map((row) => (
                    <div className="register-skeleton-row" aria-hidden="true" key={row}>
                      <div>
                        <span className="skeleton-line skeleton-name" />
                        <span className="skeleton-line skeleton-detail" />
                      </div>
                      <div>
                        <span className="skeleton-line skeleton-summary" />
                        <span className="skeleton-line skeleton-summary short" />
                      </div>
                      <span className="skeleton-line skeleton-stamp" />
                      <span className="skeleton-line skeleton-actions" />
                    </div>
                  ))}
                </div>
              ) : loadError ? (
                <div className="register-message error-state" role="alert">
                  <h3>{t('savedNotesLoadFailed')}</h3>
                  <p>{loadError}</p>
                  <p>{t('allowSiteStorage')}</p>
                </div>
              ) : filteredNotes.length ? (
                <div className="register-list" role="list">
                  <div className="register-columns" aria-hidden="true">
                    <span>{t('patientAndVisit')}</span>
                    <span>{t('symptomsAndDiagnosis')}</span>
                    <span>{t('noteStatus')}</span>
                    <span>{t('actions')}</span>
                  </div>
                  {filteredNotes.map((note) => {
                    const isSynced = !pendingNoteIds.has(note.id)
                    const isRecentlySynced = isSynced && recentlySyncedIds.includes(note.id)
                    const isPinned = pinnedNoteIds.has(note.id)
                    return (
                      <article
                        className="register-row"
                        key={note.id}
                        onTouchEnd={(event) => handleSwipeEnd(event, note)}
                        onTouchStart={handleSwipeStart}
                        role="listitem"
                      >
                        <button
                          className="register-row-main"
                          onClick={(event) => openRowNote(event, note)}
                          onContextMenu={(event) => {
                            if (longPressTriggered.current) event.preventDefault()
                          }}
                          onPointerCancel={() => handleLongPressEnd(true)}
                          onPointerDown={(event) => handleLongPressStart(event, note)}
                          onPointerMove={handleLongPressMove}
                          onPointerUp={() => handleLongPressEnd()}
                          type="button"
                        >
                          <div className="register-patient">
                            <h3
                              id={`register-title-${note.id}`}
                              style={transitionNoteId === note.id ? { viewTransitionName: 'note-shared' } : undefined}
                            >
                              {note.patientName || t('unnamedPatient')}
                              {isPinned && <span className="pinned-label">{t('pinned')}</span>}
                            </h3>
                            <p>
                              {note.age == null ? t('ageNotRecorded') : t('yearsOld', {
                                age: new Intl.NumberFormat(language === 'hi' ? 'hi-IN' : 'en').format(note.age),
                              })}
                              <span aria-hidden="true"> · </span>
                              {formatDate(note.visitDate, language)}
                            </p>
                          </div>
                          <div className="register-summary">
                            <p><span>{t('symptomsLabel')}</span> {note.symptoms || t('notRecorded')}</p>
                            <p><span>{t('diagnosisLabel')}</span> {note.diagnosis || t('notRecorded')}</p>
                          </div>
                          <span
                            className={`note-stamp ${isSynced ? 'synced-stamp' : 'local-stamp'}${isRecentlySynced ? ' just-synced' : ''}`}
                            aria-label={isSynced ? t('synced') : t('onThisDevice')}
                          >
                            {isSynced ? t('synced') : t('onThisDevice')}
                          </span>
                        </button>
                        <div className="register-actions">
                          <button className="register-button secondary-button" onClick={() => startEdit(note)} type="button">
                            <Pencil aria-hidden="true" size={16} strokeWidth={iconStrokeWidth} />
                            {t('edit')}
                          </button>
                          <button
                            aria-pressed={isPinned}
                            className="register-button secondary-button pin-button"
                            onClick={() => togglePinned(note)}
                            type="button"
                          >
                            {isPinned
                              ? <PinOff aria-hidden="true" size={16} strokeWidth={iconStrokeWidth} />
                              : <Pin aria-hidden="true" size={16} strokeWidth={iconStrokeWidth} />}
                            {t(isPinned ? 'unpin' : 'pin')}
                          </button>
                          <button className="register-button danger-button" onClick={() => handleDelete(note)} type="button">
                            <Trash2 aria-hidden="true" size={16} strokeWidth={iconStrokeWidth} />
                            {t('delete')}
                          </button>
                        </div>
                      </article>
                    )
                  })}
                </div>
              ) : (
                <div className="register-message">
                  <h3>{notes.length || search || activeFilter !== 'all' ? t('noMatchingNotes') : t('noVisitNotes')}</h3>
                  <p>{notes.length || search || activeFilter !== 'all' ? t('clearSearchOrFilter') : t('addNoteToStart')}</p>
                </div>
              )}
            </section>
            <p className="demo-link-row">{t('demoLinkLead')} <a href="/demo">{t('openDemoMode')}</a>.</p>
          </>
        )}
      </main>
      {formMode && activeTab === 'notes' && (
        <DraggableBottomSheet
          animateOnOpen={formOpenedByUser}
          closeLabel={t('backToRegister')}
          onDismiss={finishForm}
          title={formMode === 'edit' ? t('editVisitNote') : t('addVisitNote')}
        >
          <section className="visit-form" aria-label={formMode === 'edit' ? t('editVisitNote') : t('addVisitNote')}>
            <div className="visit-form-heading">
              <p>{t('draftAutosave')}</p>
            </div>
            {error && <p className="register-error" role="alert">{error}</p>}
            {draftError && <p className="register-error" role="alert">{draftError}</p>}
            <p className={`draft-status ${draftSaveStatus}`} role="status" aria-live="polite">
              {draftMessage}
            </p>
            <div className="visit-form-grid">
              <label className="register-field field-wide" htmlFor="patientName">
                {t('patientName')} <span aria-hidden="true">*</span>
                <input
                  autoFocus
                  autoComplete="name"
                  id="patientName"
                  name="patientName"
                  onChange={handleChange}
                  required
                  value={values.patientName}
                />
              </label>
              <label className="register-field" htmlFor="age">
                {t('age')}
                <input
                  id="age"
                  max="130"
                  min="0"
                  name="age"
                  onChange={handleChange}
                  type="number"
                  value={values.age}
                />
              </label>
              <label className="register-field" htmlFor="visitDate">
                {t('visitDate')}
                <input
                  id="visitDate"
                  name="visitDate"
                  onChange={handleChange}
                  type="date"
                  value={values.visitDate}
                />
              </label>
              <label className="register-field field-wide" htmlFor="symptoms">
                {t('symptoms')}
                <textarea id="symptoms" name="symptoms" onChange={handleChange} rows="2" value={values.symptoms} />
              </label>
              <label className="register-field field-wide" htmlFor="diagnosis">
                {t('diagnosis')}
                <textarea id="diagnosis" name="diagnosis" onChange={handleChange} rows="2" value={values.diagnosis} />
              </label>
              <label className="register-field field-wide" htmlFor="treatment">
                {t('treatment')}
                <textarea id="treatment" name="treatment" onChange={handleChange} rows="2" value={values.treatment} />
              </label>
              <label className="register-field" htmlFor="followUpDate">
                {t('followUpDate')}
                <input
                  id="followUpDate"
                  name="followUpDate"
                  onChange={handleChange}
                  type="date"
                  value={values.followUpDate}
                />
              </label>
              <label className="register-field" htmlFor="createdBy">
                {t('createdBy')}
                <input id="createdBy" name="createdBy" onChange={handleChange} value={values.createdBy} />
              </label>
              <label className="register-field field-wide" htmlFor="notes">
                {t('notes')}
                <textarea id="notes" name="notes" onChange={handleChange} rows="3" value={values.notes} />
              </label>
            </div>
            <p className="visit-form-footnote">{t('saveByReturning')}</p>
          </section>
        </DraggableBottomSheet>
      )}
      {isFilterSheetOpen && (
        <DraggableBottomSheet
          closeLabel={t('dismissSheet')}
          onDismiss={() => {
            setIsFilterSheetOpen(false)
            return true
          }}
          title={t('filterNotes')}
        >
          {(requestClose) => (
            <div className="filter-sheet-options" role="group" aria-label={t('filterNotes')}>
              {registerFilters.map(([filter, label]) => (
                <button
                  aria-pressed={activeFilter === filter}
                  className="register-filter-button sheet-filter-button"
                  key={filter}
                  onClick={() => {
                    setActiveFilter(filter)
                    requestClose()
                  }}
                  type="button"
                >
                  {t(label)}
                </button>
              ))}
            </div>
          )}
        </DraggableBottomSheet>
      )}
      {deleteToastRegion}
      {bottomNavigation}
    </div>
  )
}

export default function App() {
  const [pinSetup, setPinSetup] = useState('loading')
  const [showFirstRunGuide, setShowFirstRunGuide] = useState(false)
  const [firstRunGuideError, setFirstRunGuideError] = useState('')
  const [isUnlocked, setIsUnlocked] = useState(false)
  const [isAuthenticating, setIsAuthenticating] = useState(false)
  const [authError, setAuthError] = useState('')
  const [savedTheme] = useState(readSavedTheme)
  const [theme, setTheme] = useState(savedTheme.theme)
  const [themeError, setThemeError] = useState(savedTheme.error)
  const [savedDeviceSettings] = useState(readDeviceSettings)
  const [settings, setSettings] = useState(savedDeviceSettings.settings)
  const [settingsError, setSettingsError] = useState(savedDeviceSettings.error)
  const t = useMemo(() => createTranslator(settings.language), [settings.language])
  const lockHandler = useRef(null)
  const themeTransitionRef = useRef(null)
  const themeFallbackTimerRef = useRef(null)

  function clearThemeTransitionStyles() {
    const root = document.documentElement
    root.removeAttribute('data-theme-transition')
    root.style.removeProperty('view-transition-name')
    root.style.removeProperty('--theme-reveal-x')
    root.style.removeProperty('--theme-reveal-y')
  }

  function stopThemeTransition() {
    const transition = themeTransitionRef.current
    themeTransitionRef.current = null
    if (transition && typeof transition.skipTransition === 'function') {
      transition.skipTransition()
    }
    window.clearTimeout(themeFallbackTimerRef.current)
    themeFallbackTimerRef.current = null
    clearThemeTransitionStyles()
  }

  useEffect(() => () => stopThemeTransition(), [])

  useLayoutEffect(() => {
    document.documentElement.dataset.theme = theme
    document.documentElement.dataset.textSize = settings.textSize
    document.documentElement.dataset.motion = settings.reduceMotion === 'system'
      ? 'system'
      : settings.reduceMotion === 'on' ? 'on' : 'off'
    document.documentElement.dataset.handedness = settings.leftHanded ? 'left' : 'right'
    document.documentElement.lang = settings.language
    const colorScheme = window.matchMedia('(prefers-color-scheme: dark)')
    const updateThemeColor = () => {
      const isDark = theme === 'night' || (theme === 'auto' && colorScheme.matches)
      document.querySelector('meta[name="theme-color"]').content = isDark
        ? '#0E1530'
        : theme === 'sunlight' ? '#FFFFFF' : '#F7F8FC'
    }
    updateThemeColor()
    colorScheme.addEventListener('change', updateThemeColor)
    return () => colorScheme.removeEventListener('change', updateThemeColor)
  }, [settings, theme])

  function handleThemeChange(nextTheme, event) {
    if (!themeOptions.includes(nextTheme)) {
      setThemeError(t('themeInvalid'))
      return
    }

    stopThemeTransition()
    setThemeError('')
    try {
      saveTheme(nextTheme)
    } catch (error) {
      setThemeError(t('themeSaveError', { message: error.message }))
    }

    if (prefersReducedMotion()) {
      setTheme(nextTheme)
      return
    }

    const root = document.documentElement
    const control = event?.currentTarget
    const bounds = control?.getBoundingClientRect()
    const originX = bounds ? bounds.left + bounds.width / 2 : window.innerWidth / 2
    const originY = bounds ? bounds.top + bounds.height / 2 : window.innerHeight / 2

    if (typeof document.startViewTransition !== 'function') {
      root.dataset.themeTransition = 'fade'
      setTheme(nextTheme)
      themeFallbackTimerRef.current = window.setTimeout(() => {
        if (root.dataset.themeTransition === 'fade') root.removeAttribute('data-theme-transition')
        themeFallbackTimerRef.current = null
      }, 200)
      return
    }

    root.style.setProperty('--theme-reveal-x', `${originX}px`)
    root.style.setProperty('--theme-reveal-y', `${originY}px`)
    root.style.setProperty('view-transition-name', 'theme-surface')
    const transition = document.startViewTransition(() => {
      flushSync(() => setTheme(nextTheme))
    })
    themeTransitionRef.current = transition
    const finishTransition = () => {
      if (themeTransitionRef.current !== transition) return
      themeTransitionRef.current = null
      clearThemeTransitionStyles()
    }
    transition.finished.then(finishTransition, finishTransition)
  }

  function handlePreferenceChange(name, value) {
    const nextSettings = { ...settings, [name]: value }
    setSettings(nextSettings)
    try {
      saveDeviceSettings(nextSettings)
      setSettingsError('')
    } catch (error) {
      setSettingsError(error.message)
    }
  }

  useEffect(() => {
    try {
      const hasPin = hasStaffPin()
      setPinSetup(hasPin ? 'ready' : 'required')
      setShowFirstRunGuide(!hasPin && !hasCompletedFirstRunGuide())
    } catch (error) {
      setAuthError(error.message)
      setPinSetup('failed')
    }
  }, [])

  async function handleUnlock(pin, confirmation) {
    setAuthError('')
    if (pinSetup === 'required' && pin !== confirmation) {
      setAuthError(t('pinMismatch'))
      return
    }

    setIsAuthenticating(true)
    try {
      const creatingPin = pinSetup === 'required'
      const key = creatingPin ? await createStaffPin(pin) : await unlockWithStaffPin(pin)
      if (creatingPin) setPinSetup('ready')
      await startNotesStore(key)
      setPinSetup('ready')
      setIsUnlocked(true)
    } catch (error) {
      setAuthError(error.message)
    } finally {
      setIsAuthenticating(false)
    }
  }

  async function handleLock() {
    setAuthError('')
    setIsUnlocked(false)
    try {
      await stopNotesStore()
    } catch (error) {
      setAuthError(t('closeStorageError', { message: error.message }))
    }
  }

  lockHandler.current = handleLock

  function finishFirstRunGuide() {
    try {
      completeFirstRunGuide()
      setFirstRunGuideError('')
      setShowFirstRunGuide(false)
    } catch (error) {
      setFirstRunGuideError(t('guideSaveError', { message: error.message }))
    }
  }

  useEffect(() => {
    if (!isUnlocked || settings.autoLockMinutes === 0) return undefined

    return startInactivityLock({
      timeoutMs: settings.autoLockMinutes * 60 * 1000,
      onLock: () => { void lockHandler.current?.() },
      activityTarget: document,
    })
  }, [isUnlocked, settings.autoLockMinutes])

  if (pinSetup === 'loading') {
    return (
      <main className="pin-loading" role="status" aria-live="polite">
        <span className="loading-spinner" aria-hidden="true" />
        <span>{t('loadingSignIn')}</span>
      </main>
    )
  }

  if (pinSetup === 'failed') {
    return (
      <PinScreen
        error={authError || t('pinUnavailable')}
        isBusy={false}
        isUnavailable
        isSetup={false}
        language={settings.language}
        onSubmit={() => {}}
        onThemeChange={handleThemeChange}
        theme={theme}
        themeError={themeError}
      />
    )
  }

  if (!isUnlocked && pinSetup === 'required' && showFirstRunGuide) {
    return (
      <FirstRunGuide
        error={firstRunGuideError}
        language={settings.language}
        onComplete={finishFirstRunGuide}
        onThemeChange={handleThemeChange}
        theme={theme}
        themeError={themeError}
      />
    )
  }

  if (!isUnlocked) {
    return (
      <PinScreen
        error={authError}
        isBusy={isAuthenticating}
        isSetup={pinSetup === 'required'}
        language={settings.language}
        onSubmit={handleUnlock}
        onThemeChange={handleThemeChange}
        theme={theme}
        themeError={themeError}
      />
    )
  }

  const path = window.location.pathname.replace(/\/+$/, '')
  return path === '/demo'
    ? <DemoModePage language={settings.language} onLock={handleLock} onThemeChange={handleThemeChange} theme={theme} themeError={themeError} />
    : (
      <NotesPage
        language={settings.language}
        onLock={handleLock}
        onPreferenceChange={handlePreferenceChange}
        onThemeChange={handleThemeChange}
        settings={settings}
        settingsError={settingsError}
        theme={theme}
        themeError={themeError}
      />
    )
}
