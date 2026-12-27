export const SECTIONS = [
  { id: 'plan', label: 'Jak to działa' },
  { id: 'navigation', label: 'Nawigacja' },
  { id: 'history', label: 'Historia jazd' },
]

/** Ctrl, Cmd, Shift and Alt clicks belong to the browser: a new tab, a new window, a download. */
export const isPlainClick = (event) =>
  event.button === 0 && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey

// The sections appear after the opening view. A jump to one of them waits here until then.
// It starts with the section from the address, which the browser could not find on its own.
let waiting = SECTIONS.find(({ id }) => window.location.hash === `#${id}`)?.id ?? null

function show(id) {
  const section = document.getElementById(id)
  if (!section) return false
  section.scrollIntoView()
  // Keyboard and screen reader users continue from the section, not from the menu.
  section.focus({ preventScroll: true })
  return true
}

/** Goes to the section now or as soon as it is on the page. */
export function goToSection(id) {
  waiting = show(id) ? null : id
}

/** Makes the jump that waited for the sections. */
export function finishJump() {
  if (waiting) show(waiting)
  waiting = null
}

/** Drops the waiting jump when the person does something else on the page meanwhile. */
export function watchForChangeOfMind() {
  const listeners = new AbortController()
  const forget = (event) => {
    // The welcome screen lies over the page; skipping it is not a change of mind.
    if (event.target instanceof Element && event.target.closest('.intro-screen')) return
    waiting = null
  }
  for (const type of ['wheel', 'touchmove', 'pointerdown', 'keydown']) {
    // Capture: runs before the click that may ask for another jump.
    window.addEventListener(type, forget, { capture: true, passive: true, signal: listeners.signal })
  }
  return () => listeners.abort()
}
