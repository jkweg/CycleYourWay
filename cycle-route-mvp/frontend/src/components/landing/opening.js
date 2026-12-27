import mountains from '../../assets/landing/mountains.webp'
import mountainsTall from '../../assets/landing/mountains-tall.webp'

// An upright screen shows only the middle of a wide painting, so it gets that part alone.
// zjazd.css puts it in the same place under the same media query.
export const UPRIGHT = '(max-aspect-ratio: 3/4)'

/** The largest picture of the opening view. WebP: phones unpack it much faster than AVIF. */
export const OPENING_PICTURE = { wide: mountains, tall: mountainsTall }

export const loadLanding = () => import('./Zjazd')

/** Fetches the landing page and its largest picture together, before React asks for them. */
export function prepareLanding() {
  // A failed download is reported by the lazy component that waits for the same file.
  loadLanding().catch(() => undefined)
  const link = document.createElement('link')
  link.rel = 'preload'
  link.as = 'image'
  link.fetchPriority = 'high'
  link.href = window.matchMedia(UPRIGHT).matches ? OPENING_PICTURE.tall : OPENING_PICTURE.wide
  document.head.append(link)
}
