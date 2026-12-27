import { useEffect, useState } from 'react'
import App from './App.jsx'
import { AuthProvider } from './AuthContext'
import ErrorBoundary from './components/ErrorBoundary'
import LoadingScreen from './components/LoadingScreen.jsx'
import NativeIntro from './components/NativeIntro.jsx'
import TopRouteBar from './components/TopRouteBar.jsx'
import { hasSeenIntro, markIntroSeen, signalIntroDone } from './lib/intro'
import { isNativePlatform } from './lib/platform'
import { hideNativeSplash, showPageBackground } from './lib/nativeStart'
import { setSystemBarsTone } from './lib/systemBars'
import { applyPageMeta, pageFromPath } from './lib/pageMeta'
import { LegalStandalone } from './components/LegalPage'

// Before the first render: App clears ?share= and ?ride= from the address later.
applyPageMeta(window.location)

export default function Root() {
  const page = pageFromPath(window.location.pathname)
  const legalType = page === 'home' ? null : page
  // Web: the full intro plays only on the first visit on this device.
  // Android app: the short launch animation plays on every cold start.
  const [native] = useState(isNativePlatform)
  const [firstRun] = useState(() => !legalType && (native || !hasSeenIntro()))
  const [showIntro, setShowIntro] = useState(firstRun)

  useEffect(() => {
    document.getElementById('boot-splash')?.remove()
    setSystemBarsTone(firstRun ? 'dark' : 'light')
    if (firstRun) return undefined
    signalIntroDone()
    showPageBackground()
    return hideNativeSplash()
  }, [firstRun])

  const finishIntro = () => {
    markIntroSeen()
    setSystemBarsTone('light')
    setShowIntro(false)
    signalIntroDone()
  }

  if (legalType) {
    return <LegalStandalone type={legalType} />
  }

  return (
    <>
      {showIntro ? (
        native ? <NativeIntro onComplete={finishIntro} /> : <LoadingScreen onComplete={finishIntro} />
      ) : null}
      {!firstRun ? <TopRouteBar /> : null}
      <ErrorBoundary where="root">
        <AuthProvider>
          <App />
        </AuthProvider>
      </ErrorBoundary>
    </>
  )
}
