import { useEffect, useRef, useState } from 'react'
import { getCurrentPosition, hasLocationPermission } from '../lib/location'
import { isNativePlatform } from '../lib/platform'
import Sheet from './ui/Sheet'
import { Button, Notice } from './ui/controls'

const HEADER = { color: '#b4e1fb', sticker: 'mapa' as const }

type LocationPermissionGateProps = {
  open: boolean
  onReady?: () => void
  onCancel?: () => void
}

/**
 * Permission primer before starting a ride / locating. Shown only while access
 * is not granted yet; with access granted it hands straight over to `onReady`.
 */
function LocationPermissionGate({ open, onReady, onCancel }: LocationPermissionGateProps) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [needsAsk, setNeedsAsk] = useState(false)
  const onReadyRef = useRef(onReady)
  // Closing the sheet bumps the number, so a late GPS answer to an older request is ignored.
  const attemptRef = useRef(0)

  useEffect(() => {
    onReadyRef.current = onReady
  }, [onReady])

  useEffect(() => {
    if (!open) return undefined
    let cancelled = false
    hasLocationPermission().then((granted) => {
      if (cancelled) return
      if (granted) onReadyRef.current?.()
      else setNeedsAsk(true)
    })
    return () => {
      cancelled = true
      attemptRef.current += 1
    }
  }, [open])

  if (!open && needsAsk) {
    setNeedsAsk(false)
    setBusy(false)
    setError('')
  }

  const request = async () => {
    const attempt = ++attemptRef.current
    setBusy(true)
    setError('')
    try {
      await getCurrentPosition({ timeout: 20000 })
      if (attempt !== attemptRef.current) return
      onReady?.()
      setBusy(false)
      setError('')
    } catch (err) {
      if (attempt !== attemptRef.current) return
      const message = err instanceof Error ? err.message : undefined
      setError(
        message ||
          'Nie udało się uzyskać lokalizacji. Włącz GPS i pozwól aplikacji na dostęp do lokalizacji.',
      )
      setBusy(false)
    }
  }

  const handleCancel = () => {
    attemptRef.current += 1
    setError('')
    setBusy(false)
    onCancel?.()
  }

  return (
    <Sheet
      open={open && needsAsk}
      onClose={handleCancel}
      eyebrow="Lokalizacja"
      title="Potrzebujemy GPS do nawigacji"
      header={HEADER}
      size="sm"
      footer={
        <div className="flex gap-2">
          <Button tone="outline" className="flex-1" onClick={handleCancel}>
            Anuluj
          </Button>
          <Button className="flex-[1.7] whitespace-nowrap !px-3" disabled={busy} onClick={() => void request()}>
            {busy ? 'Sprawdzam…' : 'Zezwól na lokalizację'}
          </Button>
        </div>
      }
    >
      <p className="text-[15px] leading-relaxed text-ink">
        Cycle Your Way używa lokalizacji, żeby pokazać Twoją pozycję na trasie,
        zapowiadać manewry i wracać na ścieżkę po zjechaniu. Dane nie są
        sprzedawane — służą wyłącznie do jazdy.
        {isNativePlatform()
          ? ' Na Androidzie lokalizacja działa najlepiej przy włączonym GPS.'
          : ''}
      </p>
      {error ? (
        <Notice tone="error" className="mt-3">
          {error}
        </Notice>
      ) : null}
    </Sheet>
  )
}

export default LocationPermissionGate
