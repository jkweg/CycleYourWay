import meadow from '../../assets/landing/meadow.avif'
import mountains from '../../assets/landing/mountains.webp'
import mountainsTall from '../../assets/landing/mountains-tall.webp'

// An upright screen shows only the middle of a wide painting, so it gets that part alone.
// zjazd.css puts it in the same place under the same media query.
export const UPRIGHT = '(max-aspect-ratio: 3/4)'

/** The largest picture of the opening view. WebP: phones unpack it much faster than AVIF. */
export const OPENING_PICTURE = { wide: mountains, tall: mountainsTall }

export const loadLanding = () => import('./Zjazd')

function preloadPicture(href, priority) {
  const link = document.createElement('link')
  link.rel = 'preload'
  link.as = 'image'
  link.fetchPriority = priority
  link.href = href
  document.head.append(link)
}

/** Fetches the landing page and its large pictures together, before React asks for them. */
export function prepareLanding() {
  // A failed download is reported by the lazy component that waits for the same file.
  loadLanding().catch(() => undefined)
  if (window.matchMedia(UPRIGHT).matches) {
    preloadPicture(OPENING_PICTURE.tall, 'high')
    return
  }
  preloadPicture(OPENING_PICTURE.wide, 'high')
  // On a wide screen the meadow is as large as the mountains and the view is not whole without it.
  preloadPicture(meadow, 'auto')
}
