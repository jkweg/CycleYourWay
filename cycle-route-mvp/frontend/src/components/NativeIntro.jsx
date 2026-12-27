import { useCallback, useEffect, useRef, useState } from 'react'
import { BikeShapes } from './brand/BikeGlyph'
import { Contours } from './ui/ornaments'
import { prefersReducedMotion } from '../lib/intro'
import { hideNativeSplash, showPageBackground } from '../lib/nativeStart'

// Android app launch animation: the brand mark (taking over from the system
// splash icon) fades out, then the bike rides in from the left, pauses in the
// middle and rides off to the right, and the app opens. Plays on every cold
// start; a tap skips it.
const TOTAL_MS = 2600
const REDUCED_MS = 700
const EXIT_MS = 380

function NativeIntro({ onComplete }) {
  const [exiting, setExiting] = useState(false)
  const [reduced] = useState(prefersReducedMotion)
  const doneRef = useRef(false)
  const onCompleteRef = useRef(onComplete)

  useEffect(() => {
    onCompleteRef.current = onComplete
  }, [onComplete])

  const finish = useCallback(() => {
    if (doneRef.current) return
    doneRef.current = true
    showPageBackground()
    setExiting(true)
    window.setTimeout(() => onCompleteRef.current?.(), EXIT_MS)
  }, [])

  useEffect(() => {
    const cancelHide = hideNativeSplash()
    const timer = window.setTimeout(finish, reduced ? REDUCED_MS : TOTAL_MS)
    return () => {
      cancelHide()
      window.clearTimeout(timer)
    }
  }, [finish, reduced])

  return (
    <div
      role="status"
      aria-label="Ładowanie Cycle Your Way"
      onClick={finish}
      className={`native-intro fixed inset-0 z-[4000] overflow-hidden bg-ink ${exiting ? 'native-intro--exit' : ''} ${
        reduced ? 'native-intro--static' : ''
      }`}
    >
      <Contours dark />
      <div className="absolute left-1/2 top-1/2 h-[120px] w-[390px] -translate-x-1/2 -translate-y-1/2">
        <svg aria-hidden="true" className="ni-logo absolute left-[137px] top-[2px]" width="116" height="116" viewBox="0 0 116 116">
          <circle cx="58" cy="58" r="50" fill="none" stroke="#ee5a36" strokeWidth="8" />
          <path d="M 31 72 C 45 44 69 86 85 48" fill="none" stroke="#fefae0" strokeWidth="8" strokeLinecap="round" />
        </svg>
        <div className="ni-bike absolute left-[135px] top-[22px] h-[76px] w-[120px]">
          <svg className="ni-squat" width="120" height="76" viewBox="0 0 120 76" aria-hidden="true">
            <BikeShapes tire="#FFFFFF" spoke="rgba(255,244,214,0.55)" hub="#283618" spinning />
          </svg>
        </div>
      </div>
    </div>
  )
}

export default NativeIntro
