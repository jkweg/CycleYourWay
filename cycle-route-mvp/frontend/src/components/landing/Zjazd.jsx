import { startTransition, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Footer, Header } from './Frame'
import { finishJump, watchForChangeOfMind } from './jump'
import { Forest, Hero, History, Navigation, Plan, Valley } from './Sections'
import { setOpening, startScene } from './scene'
import './zjazd.css'

const SKY = '#7ecefd'
const OPENING_LIMIT_MS = 1500

/** Paints the area behind the page (overscroll, status bar) like the sky of the opening view. */
function paintBrowserSky() {
  const page = document.documentElement
  const themeColor = document.querySelector('meta[name="theme-color"]')
  const previousBackground = page.style.background
  const previousTheme = themeColor?.getAttribute('content')
  page.style.background = SKY
  themeColor?.setAttribute('content', SKY)
  return () => {
    page.style.background = previousBackground
    if (previousTheme) themeColor.setAttribute('content', previousTheme)
  }
}

/** Calls `next` once the largest picture of the opening view is on screen, or after a short wait. */
function afterOpening(root, next) {
  const picture = root.querySelector('#hero-world img')
  let frame = 0
  let done = false
  const proceed = () => {
    if (done) return
    done = true
    // Two frames: the picture is painted in the first one.
    frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(next)
    })
  }
  const timer = window.setTimeout(next, OPENING_LIMIT_MS)
  picture.decode().then(proceed, proceed)
  return () => {
    done = true
    window.clearTimeout(timer)
    cancelAnimationFrame(frame)
  }
}

/**
 * Landing page "Zjazd": a ride from the pass down to the valley, told by scrolling.
 * React renders the opening view first and the rest right after it;
 * `startScene` moves the elements without re-rendering.
 *
 * @param {{
 *   isSignedIn: boolean,
 *   onStartPlanning: () => void,
 *   onGoHome: () => void,
 *   onOpenAccount: () => void,
 *   onOpenPrivacy: () => void,
 *   onOpenTerms: () => void,
 * }} props
 */
export default function Zjazd({
  isSignedIn,
  onStartPlanning,
  onGoHome,
  onOpenAccount,
  onOpenPrivacy,
  onOpenTerms,
}) {
  const rootRef = useRef(null)

  const [whole, setWhole] = useState(false)

  useLayoutEffect(paintBrowserSky, [])
  useLayoutEffect(() => {
    if (!whole) {
      setOpening(rootRef.current)
      return watchForChangeOfMind()
    }
    const stopScene = startScene(rootRef.current)
    finishJump()
    return stopScene
  }, [whole])
  useEffect(() => {
    if (whole) return undefined
    return afterOpening(rootRef.current, () => startTransition(() => setWhole(true)))
  }, [whole])

  return (
    <div ref={rootRef} className="zjazd">
      <Header
        isSignedIn={isSignedIn}
        onGoHome={onGoHome}
        onOpenAccount={onOpenAccount}
        onStartPlanning={onStartPlanning}
      />
      <main>
        <Hero onStartPlanning={onStartPlanning} />
        {whole && (
          <>
            <Plan />
            <Forest />
            <Navigation />
            <History />
            <Valley onStartPlanning={onStartPlanning} />
          </>
        )}
      </main>
      {whole && (
        <Footer
          onStartPlanning={onStartPlanning}
          onOpenAccount={onOpenAccount}
          onOpenPrivacy={onOpenPrivacy}
          onOpenTerms={onOpenTerms}
        />
      )}
    </div>
  )
}
