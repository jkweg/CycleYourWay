import { isNativePlatform } from './platform'

export type ReleaseAwake = () => void | Promise<void>

/** Keep screen awake during navigation. */
export async function keepAwake(): Promise<ReleaseAwake> {
  if (isNativePlatform()) {
    try {
      const { KeepAwake } = await import('@capacitor-community/keep-awake')
      await KeepAwake.keepAwake()
      return async () => {
        try {
          await KeepAwake.allowSleep()
        } catch {
          // ignore
        }
      }
    } catch (error) {
      console.warn('[keepAwake] plugin missing, using Wake Lock', error)
    }
  }

  if (!navigator.wakeLock?.request) return () => undefined

  let wakeLock: WakeLockSentinel | null = null
  let requesting = false
  let stopped = false
  const request = async () => {
    if (stopped || requesting || document.visibilityState !== 'visible' || (wakeLock && !wakeLock.released)) return
    requesting = true
    try {
      wakeLock = await navigator.wakeLock.request('screen')
      if (stopped) await wakeLock.release()
    } catch {
      // Low battery, or the browser wants a tap first: the next tap or return tries again.
    } finally {
      requesting = false
    }
  }
  const retry = () => void request()
  await request()
  // The browser drops the lock whenever the page is hidden.
  document.addEventListener('visibilitychange', retry)
  document.addEventListener('click', retry, true)

  return () => {
    stopped = true
    document.removeEventListener('visibilitychange', retry)
    document.removeEventListener('click', retry, true)
    void wakeLock?.release?.().catch(() => undefined)
  }
}

export async function lockPortrait(): Promise<void> {
  try {
    const orientation = screen.orientation as ScreenOrientation & {
      lock?: (orientation: string) => Promise<void>
    }
    await orientation.lock?.('portrait')
  } catch {
    // browser may deny outside fullscreen/PWA; Capacitor often locks via manifest
  }
}
