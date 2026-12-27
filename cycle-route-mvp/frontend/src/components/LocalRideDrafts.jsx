import { useEffect, useState } from 'react'
import {
  RIDE_DRAFT_RETENTION_DAYS,
  canRestoreRideDraft,
  deleteRideDraft,
  isRideDraftExpired,
  listRideDrafts,
  rideDraftExpiresAt,
} from '../lib/rideDraftStore'
import { clearAddressHistory, readAddressHistory } from '../lib/addressHistory'
import { captureException } from '../lib/monitoring'
import { Notice } from './ui/controls'

const STATUS_LABELS = {
  active: 'Przerwana w trakcie',
  completed: 'Zakończona, niewysłana',
}

function formatDateTime(value) {
  const date = new Date(value)
  if (!value || Number.isNaN(date.getTime())) return '—'
  return date.toLocaleString('pl-PL', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

function draftStartedAt(draft) {
  return draft.summary?.startedAt || draft.runtime?.startedAt || draft.updatedAt
}

function draftDistanceKm(draft) {
  const meters = Number(draft.summary?.distanceMeters)
  return Number.isFinite(meters) ? `${(meters / 1000).toFixed(1).replace('.', ',')} km` : null
}

// Lists unsent rides kept in IndexedDB on this device (only those the current
// account may open) with explicit open/delete and the automatic retention date.
function LocalRideDrafts({ userId, onOpenDraft }) {
  const [drafts, setDrafts] = useState([])
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState('')
  const [loadFailed, setLoadFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [confirmId, setConfirmId] = useState(null)
  const [historyCount, setHistoryCount] = useState(() => readAddressHistory().length)

  useEffect(() => {
    let cancelled = false
    listRideDrafts()
      .then((records) => {
        if (cancelled) return
        const now = Date.now()
        setDrafts(records.filter((draft) => canRestoreRideDraft(draft, userId) && !isRideDraftExpired(draft, now)))
      })
      .catch((loadError) => {
        captureException(loadError, { where: 'listLocalRideDrafts' })
        if (!cancelled) setLoadFailed(true)
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [userId, attempt])

  const handleRetry = () => {
    setLoadFailed(false)
    setIsLoading(true)
    setAttempt((current) => current + 1)
  }

  const handleDelete = async (sessionId) => {
    if (confirmId !== sessionId) {
      setConfirmId(sessionId)
      return
    }
    setConfirmId(null)
    try {
      await deleteRideDraft(sessionId)
      setDrafts((current) => current.filter((draft) => draft.sessionId !== sessionId))
    } catch (deleteError) {
      captureException(deleteError, { where: 'deleteLocalRideDraft' })
      setError('Nie udało się usunąć jazdy z tego urządzenia.')
    }
  }

  return (
    <div className="rounded-[22px] border border-[#e6dfb4] bg-cream p-4">
      <h3 className="text-[17px] font-bold text-ink">Jazdy na tym urządzeniu</h3>
      <p className="mt-1 text-sm leading-relaxed text-ink-muted">
        Niewysłane jazdy (ślad GPS i liczniki) zostają tylko w tym telefonie lub przeglądarce, żeby nie przepadły bez
        sieci. Znikają po zapisaniu na koncie albo po {RIDE_DRAFT_RETENTION_DAYS} dniach.
      </p>

      {error && (
        <Notice tone="error" className="mt-3">
          {error}
        </Notice>
      )}

      {isLoading ? (
        <div className="mt-3 h-14 animate-pulse rounded-2xl bg-vanilla-deep" />
      ) : loadFailed ? (
        <Notice tone="error" className="mt-3" onRetry={handleRetry}>
          Nie udało się odczytać jazd zapisanych na tym urządzeniu.
        </Notice>
      ) : drafts.length === 0 ? (
        <p className="mt-3 text-sm text-ink-muted">Brak niewysłanych jazd.</p>
      ) : (
        <ul className="mt-3 space-y-2">
          {drafts.map((draft) => {
            const distance = draftDistanceKm(draft)
            return (
              <li key={draft.sessionId} className="rounded-2xl bg-vanilla px-3 py-3">
                <p className="truncate text-[15px] font-semibold text-ink">{draft.route?.name || 'Jazda bez nazwy'}</p>
                <p className="text-[13px] text-ink-muted">
                  {STATUS_LABELS[draft.status] || draft.status} · {formatDateTime(draftStartedAt(draft))}
                  {distance ? ` · ${distance}` : ''}
                </p>
                <p className="text-xs text-ink-muted">
                  Usunięcie automatyczne: {formatDateTime(rideDraftExpiresAt(draft))}
                </p>
                <div className="mt-2.5 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => onOpenDraft?.(draft)}
                    className="press h-11 rounded-full bg-wine px-4 text-sm font-bold text-vanilla"
                  >
                    {draft.status === 'completed' ? 'Otwórz i wyślij' : 'Wznów'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(draft.sessionId)}
                    className={`press h-11 rounded-full px-4 text-sm font-bold ${
                      confirmId === draft.sessionId
                        ? 'bg-[#a31f1f] text-vanilla'
                        : 'border-[1.5px] border-ink/20 text-ink'
                    }`}
                  >
                    {confirmId === draft.sessionId ? 'Potwierdź usunięcie' : 'Usuń'}
                  </button>
                </div>
              </li>
            )
          })}
        </ul>
      )}

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-ink/10 pt-3 text-sm text-ink-muted">
        <span>Historia wyszukiwanych adresów: {historyCount > 0 ? `${historyCount} (tylko tutaj)` : 'pusta'}</span>
        {historyCount > 0 && (
          <button
            type="button"
            onClick={() => {
              clearAddressHistory()
              setHistoryCount(0)
            }}
            className="press h-11 rounded-full border-[1.5px] border-ink/20 px-4 text-sm font-bold text-ink"
          >
            Wyczyść historię
          </button>
        )}
      </div>
    </div>
  )
}

export default LocalRideDrafts
