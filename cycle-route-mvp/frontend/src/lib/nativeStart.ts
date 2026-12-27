import { registerPlugin } from '@capacitor/core'
import { isNativePlatform } from './platform'

// Android: StartScreenPlugin.java. SplashScreen.hide() from JavaScript can crash the app (wrong thread).
const StartScreen = registerPlugin<{ hide(): Promise<void> }>('StartScreen')

// The logo in the intro stays still for the first 700 ms, so this wait is not visible.
const FULL_SCREEN_WAIT_MS = 600

/**
 * Android: hides the system splash once the page fills the whole screen. Capacitor first
 * keeps the WebView between the system bars and lets it under them when the page has
 * loaded; without the wait, light strips would show at the edges.
 */
export function hideNativeSplash(): () => void {
  if (!isNativePlatform()) return () => undefined
  const cancel = () => {
    window.clearTimeout(timer)
    window.removeEventListener('resize', check)
  }
  const hide = () => {
    cancel()
    StartScreen.hide().catch(() => undefined)
  }
  const check = () => {
    // The two heights can differ by a rounded pixel.
    if (window.innerHeight >= window.screen.height - 2) hide()
  }
  const timer = window.setTimeout(hide, FULL_SCREEN_WAIT_MS)
  window.addEventListener('resize', check)
  check()
  return cancel
}

/** Ends the dark page background that index.html sets for the start of the Android app. */
export function showPageBackground(): void {
  document.documentElement.classList.remove('cyw-native-start')
}
