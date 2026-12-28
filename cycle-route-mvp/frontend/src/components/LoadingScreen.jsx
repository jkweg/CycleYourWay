import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import bush from '../assets/planer/k-jagody.webp'
import grass from '../assets/planer/k-trawa.webp'
import cloudOne from '../assets/landing/cloud-1.avif'
import cloudTwo from '../assets/landing/cloud-2.avif'
import cyclist from '../assets/landing/cyclist-small.avif'
import { prefersReducedMotion } from '../lib/intro'
import { easeInOutCubic, rideAlong } from '../lib/routeMotion'
import './loading-screen.css'

// First-run intro in the look of the landing page. The route line is the progress bar: it draws
// as the app loads and the cyclist rides on its tip. Shown once per device (Root).
const MIN_MS = 2600
const FINISH_MS = 450
const EXIT_MS = 720
const WAITING_CAP = 0.92
// On a slow connection the largest picture of the page goes first, but the cyclist waits no longer than this.
const YIELD_MS = 700

// `route` runs from edge to edge. `start` and `parked` are the cyclist's places on it (0..1)
// at the beginning and while the page is still loading; the finish takes them out of the view.
// `strokes` are light and dark touches of a brush, `rider` is the width of the picture in the units of the view box.
const SCENES = {
  wide: {
    width: 1440,
    height: 260,
    hill: 'M 0 96 C 170 34 330 28 520 78 S 900 150 1090 86 S 1330 20 1440 44 V 260 H 0 Z',
    meadow: 'M 0 116 C 150 92 300 176 520 176 S 860 118 1060 134 S 1310 112 1440 70 V 260 H 0 Z',
    front: 'M 0 214 C 240 196 420 244 720 240 S 1230 196 1440 212 V 261 H 0 Z',
    route: 'M -260 150 C -120 128 60 124 180 154 S 380 202 540 200 S 860 146 1050 160 S 1300 138 1450 94 S 1640 50 1740 50',
    strokes: [
      ['#d3e39b', 'M 150 74 Q 290 42 420 70 M 210 96 Q 300 78 370 92 M 1150 88 Q 1250 48 1370 52'],
      ['#b1c567', 'M 60 128 Q 130 122 210 148 M 760 158 Q 860 138 960 138'],
      ['#8fa648', 'M 270 214 Q 420 228 560 224 M 820 210 Q 940 194 1080 192 M 230 192 Q 270 204 320 208'],
    ],
    rider: 232,
    start: 0.08,
    parked: 0.72,
  },
  upright: {
    width: 390,
    height: 230,
    hill: 'M 0 92 C 60 58 110 52 170 82 S 300 124 390 62 V 230 H 0 Z',
    meadow: 'M 0 112 C 60 100 100 150 180 150 S 310 126 390 92 V 230 H 0 Z',
    front: 'M 0 198 C 70 184 130 214 205 210 S 330 184 390 196 V 231 H 0 Z',
    route: 'M -180 146 C -100 124 -20 118 40 138 S 120 174 190 172 S 320 146 400 116 S 520 80 590 80',
    strokes: [
      ['#d3e39b', 'M 50 76 Q 100 58 150 80 M 296 116 Q 336 106 366 90'],
      ['#b1c567', 'M 24 118 Q 56 114 92 134 M 250 144 Q 300 134 340 118'],
      ['#8fa648', 'M 110 182 Q 160 194 214 190 M 240 178 Q 270 176 296 168'],
    ],
    rider: 152,
    start: 0.17,
    parked: 0.6,
  },
}
// On a low, wide screen a smaller cyclist rides below the words.
SCENES.low = { ...SCENES.wide, rider: 184 }
const SHAPES = { upright: '(max-aspect-ratio: 3/4)', low: '(min-aspect-ratio: 2/1)' }

// Where the wheels of cyclist-small.avif (480 × 440) touch the ground, as parts of its width and height.
const REAR_WHEEL = 0.203
const FRONT_WHEEL = 0.794
const GROUND = 0.99
// The height of the route in every view box. A taller cyclist stands out above the scene.
const ROUTE_Y = 150
const RIDER_RATIO = 440 / 480

function pageReady() {
  const loaded =
    document.readyState === 'complete'
      ? Promise.resolve()
      : new Promise((resolve) => window.addEventListener('load', resolve, { once: true }))
  const fonts = document.fonts?.ready ?? Promise.resolve()
  return Promise.all([loaded, fonts.catch(() => undefined)])
}

/** The largest picture of the landing page, under this screen. The planner has none. */
function openingPictureIsHere() {
  const picture = document.querySelector('img[fetchpriority="high"]')
  return Boolean(picture?.complete && picture.naturalWidth)
}

/** A picture that shows softly once it is here. Its place is set in CSS, so nothing moves. */
function Picture({ className, ...rest }) {
  const [loaded, setLoaded] = useState(false)
  return (
    <img
      alt=""
      decoding="async"
      draggable={false}
      onLoad={() => setLoaded(true)}
      className={`${className} ${loaded ? 'is-loaded' : ''}`}
      {...rest}
    />
  )
}

function screenShape() {
  return Object.keys(SHAPES).find((shape) => window.matchMedia?.(SHAPES[shape]).matches) ?? 'wide'
}

function useScreenShape() {
  const [shape, setShape] = useState(screenShape)
  useEffect(() => {
    const update = () => setShape(screenShape())
    window.addEventListener('resize', update)
    return () => window.removeEventListener('resize', update)
  }, [])
  return shape
}

/**
 * Room for enlarged text. The usual look stays while everything fits. When it does not (the text size of the
 * phone or browser is much larger), the landscape gets lower first, then the title, and at last the landscape goes.
 * Returns the scene to draw, or null.
 */
function useFittingScene(rootRef, wordsRef, titleRef, barRef) {
  const usual = useScreenShape()
  const [shape, setShape] = useState(usual)

  useLayoutEffect(() => {
    const [root, words, title, bar] = [rootRef, wordsRef, titleRef, barRef].map((ref) => ref.current)
    const fits = (name, headroom = 0) => {
      const { width, height, rider } = SCENES[name] ?? { width: 1, height: 0, rider: 0 }
      const above = headroom * Math.max(0, rider * RIDER_RATIO - ROUTE_Y)
      const land = (root.clientWidth * (height + above)) / width
      return (
        Math.max(words.scrollWidth, bar.scrollWidth) <= root.clientWidth &&
        words.offsetTop + words.offsetHeight + land + bar.offsetHeight <= root.clientHeight
      )
    }
    const fit = () => {
      root.removeAttribute('data-tight')
      title.style.zoom = ''
      if (fits(usual)) return setShape(usual)

      root.setAttribute('data-tight', '')
      const lower = usual === 'upright' ? 'wide' : usual
      for (const [name, smallest] of [[usual, 0.6], [lower, 0.35], [null, 0.1]]) {
        for (let zoom = 1; zoom >= smallest; zoom -= 0.05) {
          title.style.zoom = String(zoom)
          if (fits(name, 1)) return setShape(name)
        }
      }
      return setShape(null)
    }

    let frame = 0
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(fit)
    })
    let gone = false
    const start = () => {
      if (!gone) [root, words, bar].forEach((part) => observer.observe(part))
    }
    // The spare font is wider than the real one, so it must not decide.
    Promise.resolve(document.fonts?.load('400 1em Anton')).then(start, start)
    return () => {
      gone = true
      cancelAnimationFrame(frame)
      observer.disconnect()
    }
  }, [usual, rootRef, wordsRef, titleRef, barRef])

  return shape && SCENES[shape]
}

function LoadingScreen({ onComplete }) {
  const [percent, setPercent] = useState(0)
  const [exiting, setExiting] = useState(false)
  // 'none' → 'main' (clouds and the cyclist) → 'all' (plants too)
  const [pictures, setPictures] = useState('none')
  const [still] = useState(prefersReducedMotion)
  const rootRef = useRef(null)
  const wordsRef = useRef(null)
  const titleRef = useRef(null)
  const barRef = useRef(null)
  const scene = useFittingScene(rootRef, wordsRef, titleRef, barRef)
  const pathRef = useRef(null)
  const riderRef = useRef(null)
  const trailRef = useRef(null)
  const sceneRef = useRef(scene)
  const onCompleteRef = useRef(onComplete)

  useEffect(() => {
    onCompleteRef.current = onComplete
    sceneRef.current = scene
  }, [onComplete, scene])

  useEffect(() => {
    const minMs = still ? 500 : MIN_MS
    const started = performance.now()
    let ready = false
    let finishFrom = null
    let finishStart = 0
    let frame = 0
    let exitTimer = 0

    pageReady().then(() => {
      ready = true
      setPictures('all')
    })

    const draw = (p) => {
      if (sceneRef.current && pathRef.current && riderRef.current && trailRef.current) {
        const { start, parked, rider, width, height } = sceneRef.current
        // Reduced motion: the cyclist stands in the middle, only the number changes.
        const waiting = still ? 0.6 : Math.min(1, p / WAITING_CAP)
        const leaving = still ? 0 : Math.max(0, (p - WAITING_CAP) / (1 - WAITING_CAP))
        const place = start + (parked - start) * waiting + (1 - parked) * leaving
        const { x, y, angle, reached } = rideAlong(pathRef.current, place, (FRONT_WHEEL - REAR_WHEEL) * rider)
        // The box is as large as the scene, so percents are the units of the view box.
        riderRef.current.style.transform = `translate(${(100 * x) / width}%, ${(100 * y) / height}%)`
        riderRef.current.style.setProperty('--tilt', `${angle}deg`)
        trailRef.current.style.strokeDashoffset = String(1000 * (1 - reached))
      }
      setPercent(Math.round(p * 100))
    }

    const tick = (now) => {
      const elapsed = now - started
      if (elapsed >= YIELD_MS || openingPictureIsHere()) {
        setPictures((current) => (current === 'none' ? 'main' : current))
      }
      const waiting = easeInOutCubic(Math.min(1, Math.max(0, elapsed) / minMs)) * WAITING_CAP
      if (ready && elapsed >= minMs && finishFrom === null) {
        finishFrom = waiting
        finishStart = now
      }
      if (finishFrom !== null) {
        const t = Math.min(1, (now - finishStart) / FINISH_MS)
        draw(finishFrom + (1 - finishFrom) * easeInOutCubic(t))
        if (t >= 1) {
          setExiting(true)
          exitTimer = window.setTimeout(() => onCompleteRef.current?.(), EXIT_MS)
          return
        }
      } else {
        draw(waiting)
      }
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)

    return () => {
      cancelAnimationFrame(frame)
      window.clearTimeout(exitTimer)
    }
  }, [still])

  const skip = () => {
    setExiting(true)
    window.setTimeout(() => onCompleteRef.current?.(), EXIT_MS)
  }

  const viewBox = scene && `0 0 ${scene.width} ${scene.height}`

  return (
    <div
      ref={rootRef}
      className={`intro-screen loading-screen ${exiting ? 'intro-screen--exit' : ''}`}
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
      aria-label="Ładowanie Cycle Your Way"
    >
      {pictures === 'none' ? null : (
        <>
          <Picture className="ls-cloud ls-cloud--left" src={cloudOne} width="653" height="278" />
          <Picture className="ls-cloud ls-cloud--right" src={cloudTwo} width="494" height="236" />
        </>
      )}

      <div ref={wordsRef} className="ls-words">
        <p ref={titleRef} className="ls-title">
          <span>Cycle</span> <span>Your Way</span>
        </p>
        <p className="ls-lead">Planer i nawigacja rowerowa</p>
      </div>

      <div className="ls-land">
        {scene && (
          <div className={`ls-scene ${scene === SCENES.upright ? 'ls-scene--upright' : ''}`} style={{ aspectRatio: `${scene.width} / ${scene.height}` }}>
            <svg viewBox={viewBox} aria-hidden="true">
              <path d={scene.hill} fill="#c3d683" />
              <path d={scene.meadow} fill="#9fb555" />
              {scene.strokes.map(([color, d]) => (
                <path key={color} className="ls-stroke" d={d} stroke={color} />
              ))}
              <path className="ls-ahead" d={scene.route} />
              <path ref={pathRef} d={scene.route} fill="none" />
              <g ref={trailRef} className="ls-trail">
                <path d={scene.route} pathLength="1000" stroke="#fffdf1" strokeWidth="13" />
                <path d={scene.route} pathLength="1000" stroke="#ee5a36" strokeWidth="7" />
              </g>
            </svg>
            <div ref={riderRef} className="ls-rider">
              {pictures === 'none' ? null : (
                <Picture
                  className="ls-cyclist"
                  src={cyclist}
                  width="480"
                  height="440"
                  fetchPriority="high"
                  style={{
                    width: `${(100 * scene.rider) / scene.width}%`,
                    transformOrigin: `${100 * REAR_WHEEL}% ${100 * GROUND}%`,
                    transform: `translate(${-100 * REAR_WHEEL}%, ${-100 * GROUND}%) rotate(var(--tilt, 0deg))`,
                  }}
                />
              )}
            </div>
            {/* The plants wait for the whole page. */}
            {pictures === 'all' ? (
              <>
                <Picture className="ls-plant ls-plant--bush-left" src={bush} width="340" height="264" />
                <Picture className="ls-plant ls-plant--grass-left" src={grass} width="224" height="149" />
                <Picture className="ls-plant ls-plant--grass-right" src={grass} width="224" height="149" />
                <Picture className="ls-plant ls-plant--bush-right" src={bush} width="340" height="264" />
              </>
            ) : null}
            <svg viewBox={viewBox} aria-hidden="true">
              <path d={scene.front} fill="#606c38" />
            </svg>
          </div>
        )}
        <div ref={barRef} className="ls-bar">
          <button type="button" onClick={skip}>
            Pomiń
          </button>
          <p>
            <span className="ls-status">Przygotowujemy mapę</span>
            <span className="ls-percent">{percent}%</span>
          </p>
        </div>
      </div>
    </div>
  )
}

export default LoadingScreen
