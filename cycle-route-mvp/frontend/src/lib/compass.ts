/** `needs-tap`: the browser wants to ask the rider first, and only does so right after a tap. */
export type CompassAccess = 'granted' | 'denied' | 'needs-tap'

type OrientationReading = Pick<DeviceOrientationEvent, 'type' | 'alpha' | 'absolute'> & {
  /** Safari on iPhone: degrees clockwise from magnetic north, negative when unknown. */
  webkitCompassHeading?: number
}

let pending: Promise<CompassAccess> | null = null

async function askBrowser(): Promise<CompassAccess> {
  const orientation = globalThis.DeviceOrientationEvent as
    | { requestPermission?: () => Promise<PermissionState> }
    | undefined
  if (!orientation?.requestPermission) return 'granted'
  try {
    return (await orientation.requestPermission()) === 'granted' ? 'granted' : 'denied'
  } catch (error) {
    return (error as { name?: string } | null)?.name === 'NotAllowedError' ? 'needs-tap' : 'denied'
  }
}

/**
 * Only Safari on iPhone asks. Call it in the tap handler before any `await`; without a tap it
 * just tells the earlier answer. A call made while the question is open waits for the same answer.
 */
export function requestCompassPermission(): Promise<CompassAccess> {
  pending ??= askBrowser().finally(() => {
    pending = null
  })
  return pending
}

/** Where the top of the screen points, 0-360 clockwise from north, or null when unknown. */
export function headingFromOrientation(event: OrientationReading, screenAngle = 0): number | null {
  if (typeof event.webkitCompassHeading === 'number') {
    return event.webkitCompassHeading >= 0 ? (event.webkitCompassHeading + screenAngle) % 360 : null
  }
  if (event.alpha == null || (event.type === 'deviceorientation' && !event.absolute)) return null
  return (360 - event.alpha + screenAngle) % 360
}
