import { useEffect, useState } from 'react'

/** True once `active` has lasted `ms`. A new `attempt` starts the count again. */
export function useWaitedFor(active, ms, attempt = 0) {
  const [waitedAttempt, setWaitedAttempt] = useState(null)
  if (!active && waitedAttempt !== null) setWaitedAttempt(null)

  useEffect(() => {
    if (!active) return undefined
    const timer = window.setTimeout(() => setWaitedAttempt(attempt), ms)
    return () => window.clearTimeout(timer)
  }, [active, ms, attempt])

  return active && waitedAttempt === attempt
}
