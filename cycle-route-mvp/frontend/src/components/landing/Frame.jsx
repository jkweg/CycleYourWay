import { DESCENT_LINE } from './shapes'
import { tidy } from './text'

const SECTIONS = [
  { id: 'plan', label: 'Jak to działa' },
  { id: 'navigation', label: 'Nawigacja' },
  { id: 'history', label: 'Historia jazd' },
]

function goToSection(event, id) {
  event.preventDefault()
  const section = document.getElementById(id)
  section?.scrollIntoView()
  // Keyboard and screen reader users continue from the section, not from the menu.
  section?.focus({ preventScroll: true })
}

const SectionLinks = () =>
  SECTIONS.map(({ id, label }) => (
    <a key={id} href={`#${id}`} onClick={(event) => goToSection(event, id)}>
      {label}
    </a>
  ))

/** Real address for a new tab, a window in the app for a plain click. */
function AppLink({ href, onOpen, children }) {
  return (
    <a
      href={href}
      onClick={(event) => {
        event.preventDefault()
        onOpen()
      }}
    >
      {children}
    </a>
  )
}

export function ArrowButton({ onClick, children }) {
  return (
    <button type="button" className="button" onClick={onClick}>
      {children}
      <i>
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M4 12h15M13 5.5 19.5 12 13 18.5" />
        </svg>
      </i>
    </button>
  )
}

export function Header({ isSignedIn, onGoHome, onOpenAccount, onStartPlanning }) {
  return (
    <>
      <header>
        <div className="bar">
          <a
            className="logo"
            href="/"
            onClick={(event) => {
              event.preventDefault()
              onGoHome()
            }}
          >
            <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <circle cx="12" cy="12" r="12" fill="#731414" />
              <path
                d="M7 17C11 9 17 21 21 11"
                transform="translate(-2 -2)"
                stroke="#fefae0"
                strokeWidth="2.4"
                strokeLinecap="round"
              />
            </svg>
            <span>Cycle Your Way</span>
          </a>
          <nav aria-label="Główna">
            <SectionLinks />
          </nav>
          <div className="header-side">
            <button type="button" className="header-account" onClick={onOpenAccount}>
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <circle cx="12" cy="8" r="4" />
                <path d="M4.5 20.5c.6-4.2 3.5-6.5 7.5-6.5s6.9 2.3 7.5 6.5" />
              </svg>
              <span>{isSignedIn ? 'Moje konto' : 'Konto'}</span>
            </button>
            <button type="button" className="header-cta" onClick={onStartPlanning}>
              Zaplanuj trasę
            </button>
          </div>
        </div>
      </header>
      <aside className="altimeter" aria-hidden="true">
        <svg viewBox="0 0 30 272" fill="none" strokeLinecap="round" strokeLinejoin="round">
          <path d={DESCENT_LINE} stroke="#dda15e" strokeWidth="4" />
        </svg>
        <div className="altimeter-done">
          <svg viewBox="0 0 30 272" fill="none" strokeLinecap="round" strokeLinejoin="round">
            <path d={DESCENT_LINE} stroke="#731414" strokeWidth="4" />
          </svg>
        </div>
        <svg viewBox="0 0 30 272">
          <circle id="altimeter-dot" r="7" fill="#731414" stroke="#fefae0" strokeWidth="3" />
        </svg>
        <b />
      </aside>
    </>
  )
}

export function Footer({ onStartPlanning, onOpenAccount, onOpenPrivacy, onOpenTerms }) {
  return (
    <footer>
      <div className="footer-grid">
        <p className="wordmark" role="img" aria-label="Cycle Your Way">
          <b><span>Cycle</span></b>
          <b><span>Your</span></b>
          <b><span>Way</span></b>
        </p>
        <div className="footer-side">
          <div className="footer-top">
            <p>{tidy('Planer tras rowerowych z nawigacją')}</p>
            <ArrowButton onClick={onStartPlanning}>Zaplanuj trasę</ArrowButton>
          </div>
          <div className="footer-links">
            <SectionLinks />
            <button type="button" onClick={onOpenAccount}>
              Konto
            </button>
          </div>
        </div>
      </div>
      <div className="footer-legal">
        <span>© {new Date().getFullYear()} Cycle Your Way</span>
        <AppLink href="/privacy" onOpen={onOpenPrivacy}>
          Prywatność
        </AppLink>
        <AppLink href="/terms" onOpen={onOpenTerms}>
          Regulamin
        </AppLink>
      </div>
    </footer>
  )
}
