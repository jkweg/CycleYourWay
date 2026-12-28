import { IconRefresh } from '@tabler/icons-react'
import { SLOW_MESSAGE } from '../lib/userMessages'
import Sheet from './ui/Sheet'
import { Button, Spinner } from './ui/controls'

const HEADER = { color: '#b4e1fb', sticker: 'mapa', keepDescription: true }

const TEXTS = {
  slow: {
    title: 'Wczytuję trasę',
    description: SLOW_MESSAGE,
  },
  offline: {
    title: 'Brak internetu',
    description: 'Połącz się z internetem i spróbuj ponownie. Z linkiem może być wszystko w porządku.',
    canRetry: true,
  },
  server: {
    title: 'Serwer nie odpowiada',
    description: 'Nie udało się sprawdzić tej trasy. Link może być dobry, spróbuj ponownie za chwilę.',
    canRetry: true,
  },
  gone: {
    title: 'Ten link już nie działa',
    description: 'Autor wyłączył udostępnianie albo trasa nie istnieje. Poproś o nowy link.',
  },
  invalid: {
    title: 'Link jest niepełny',
    description: 'Skopiuj cały adres jeszcze raz albo poproś o nowy link.',
  },
}

/** What happened to a route opened from a shared link. `status` is a key of TEXTS or null. */
function SharedRouteWindow({ status, onRetry, onClose }) {
  const { title, description, canRetry } = TEXTS[status] || {}
  return (
    <Sheet
      open={Boolean(status)}
      onClose={onClose}
      eyebrow="Udostępniona trasa"
      title={title}
      description={<span role="status">{description}</span>}
      header={HEADER}
      size="sm"
    >
      <div className="flex flex-col gap-2 pt-2">
        {canRetry && (
          <Button className="w-full" onClick={onRetry}>
            <IconRefresh size={18} stroke={2.2} aria-hidden="true" />
            Spróbuj ponownie
          </Button>
        )}
        {status === 'slow' && <Spinner className="mx-auto my-2 !h-6 !w-6 text-burnt-orange" />}
        <Button tone={canRetry || status === 'slow' ? 'outline' : 'ink'} className="w-full" onClick={onClose}>
          {status === 'slow' ? 'Anuluj' : 'Zaplanuj własną trasę'}
        </Button>
      </div>
    </Sheet>
  )
}

export default SharedRouteWindow
