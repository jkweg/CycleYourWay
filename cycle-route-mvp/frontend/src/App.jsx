import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { API_BASE, fetchApi } from './api'
import { useAuth } from './useAuth'
import { downloadRouteAsGpx } from './exportToGpx'
import { buildGoogleMapsDirectionsUrl, openRouteInGoogleMaps } from './exportToGoogleMaps'
import { supabase } from './supabaseClient'
import AppWindows from './components/AppWindows'
import DesktopPlanner from './components/DesktopPlanner'
import ChunkFallback from './components/ChunkFallback'
import ErrorBoundary from './components/ErrorBoundary'
import { loadLanding, prepareLanding } from './components/landing/opening'
import { shouldShowPlannerOnboarding } from './lib/plannerOnboarding'
import { ensureNavigableFeature } from './lib/routeRefresh'
import { haversineMeters } from './lib/navigation'
import { getAppOrigin } from './lib/appOrigin'
import { isNativePlatform } from './lib/platform'
import { getCurrentPosition, hasLocationPermission } from './lib/location'
import { requestCompassPermission } from './lib/compass'
import { parseDeepLinkParams, registerAppUrlListener } from './lib/deepLinks'
import { registerBackButton } from './lib/backButton'
import { setSystemBarsTone } from './lib/systemBars'
import { captureException, trackEvent } from './lib/monitoring'
import {
  canRestoreRideDraft,
  createRideSessionId,
  deleteRideDraft,
  listRideDrafts,
  markRideDraftSynced,
  purgeExpiredRideDrafts,
} from './lib/rideDraftStore'
import LocationPermissionGate from './components/LocationPermissionGate'
import {
  buildRouteAlternatives,
  getLineCoordinates,
  getRouteSummary,
  pointFromCoordinate,
  summarizeRouteSteepness,
  summarizeRouteSurfaces,
} from './lib/routeStats'
import { createViaStop, isMissingColumnError, routeCenter } from './lib/plannerHelpers'
import { getSignedInUser, insertSavedRoute, RouteChangedError, updateSavedRoute } from './lib/routeSave'
import { pushAddressHistory } from './lib/addressHistory'
import { isUuid } from './lib/shareLinks'
import { isNetworkError, ROUTE_TIMEOUT_MESSAGE, toUserMessage } from './lib/userMessages'
import { useWaitedFor } from './lib/useWaitedFor'
import { ADDRESS_TIMEOUT_MS, LOOP_TIMEOUT_MS, ROUTE_TIMEOUT_MS, withTimeout } from './lib/withTimeout'
import {
  ROUTE_NAME_MAX,
  buildSavedRouteGeoJson,
  clampText,
  fitTrackGeoJson,
  isCheckViolation,
  normalizeTags,
} from './lib/dataLimits'
import {
  DEFAULT_CLIMB_PREFERENCE,
  DEFAULT_RIDE_STYLE,
  buildRoutePreferencePayload,
  getAsphaltSharePercent,
} from './lib/routePreferences'

const LandingPage = lazy(loadLanding)
const RideView = lazy(() => import('./RideView'))
const MobilePlanner = lazy(() => import('./mobile/MobilePlanner'))
// Android app (and `?mobile=1` for testing) opens straight into the planner.
const OPENS_IN_PLANNER =
  isNativePlatform() ||
  (typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('mobile'))
// Full-screen map + bottom sheets: the app, and phones in the browser too (the
// desktop planner shows every route detail at once, too much for a phone).
const USE_MOBILE_SHELL =
  OPENS_IN_PLANNER ||
  (typeof window !== 'undefined' && Boolean(window.matchMedia?.('(max-width: 767px)').matches))
// A plain visit to the home page: get its files while the rest of the app is starting.
if (!OPENS_IN_PLANNER && window.location.pathname === '/' && !window.location.search) prepareLanding()

function App() {
  const {
    user,
    isAuthenticated,
    isLoading: isAuthLoading,
    logout,
    passwordRecovery,
    oauthError,
  } = useAuth()
  const plannerSectionRef = useRef(null)
  const routeAbortRef = useRef(null)
  const loopAbortRef = useRef(null)
  // Moves on with every change of the plan, so an answer meant for an older one is ignored.
  const planVersionRef = useRef(0)
  const routeRequestCountRef = useRef(0)
  // Id and details of saves that were not confirmed yet, by the route they belong to. Repeating
  // one must reuse them, or a save whose answer got lost would leave a second copy.
  const unconfirmedSavesRef = useRef(new WeakMap())
  const latestPointsRef = useRef({})
  const [routeMode, setRouteMode] = useState('AtoB')
  const [plannerPanel, setPlannerPanel] = useState('plan')
  const [startPoint, setStartPoint] = useState(null)
  const [endPoint, setEndPoint] = useState(null)
  const [startInput, setStartInput] = useState('')
  const [endInput, setEndInput] = useState('')
  const [viaStops, setViaStops] = useState([])
  const [routeExtrasOpen, setRouteExtrasOpen] = useState(false)
  const [moreActionsOpen, setMoreActionsOpen] = useState(false)
  const [loopDistanceKm, setLoopDistanceKm] = useState(() => {
    const savedLoopDistance = window.localStorage.getItem('loopDistanceKm')
    const numericValue = Number(savedLoopDistance)
    if (Number.isFinite(numericValue) && numericValue >= 5 && numericValue <= 200) {
      return numericValue
    }
    return 20
  })
  const [isSearchingStart, setIsSearchingStart] = useState(false)
  const [isSearchingEnd, setIsSearchingEnd] = useState(false)
  const [searchingViaId, setSearchingViaId] = useState(null)
  const [isLocating, setIsLocating] = useState(false)
  const [avoidMainRoads, setAvoidMainRoads] = useState(false)
  const [rideStyle, setRideStyle] = useState(DEFAULT_RIDE_STYLE)
  const [climbPreference, setClimbPreference] = useState(DEFAULT_CLIMB_PREFERENCE)
  const [preferAsphalt, setPreferAsphalt] = useState(false)
  const [routeGeoJson, setRouteGeoJson] = useState(null)
  const [selectedRouteIndex, setSelectedRouteIndex] = useState(0)
  const [lockedPoint, setLockedPoint] = useState(null)
  // Last known position of the rider, drawn as a dot on the planner map.
  const [userLocation, setUserLocation] = useState(null)
  const [isLoadingRoute, setIsLoadingRoute] = useState(false)
  const [isPreparingRide, setIsPreparingRide] = useState(false)
  const [error, setError] = useState('')
  // The error shown now came from routing, so the planner can offer to repeat it.
  const [routeError, setRouteError] = useState('')
  const canRetryRoute = Boolean(error) && routeError === error
  // Android: a failed Google sign-in comes back asynchronously from the system browser;
  // surface each new failure in the planner's error banner.
  const [shownOauthError, setShownOauthError] = useState('')
  if (oauthError && oauthError !== shownOauthError) {
    setShownOauthError(oauthError)
    setError(oauthError)
  }
  const [showAuthModal, setShowAuthModal] = useState(false)
  // Sign-ins that finish outside the modal (Android: Google in the system browser)
  // must still close it once the session appears.
  const [wasAuthenticated, setWasAuthenticated] = useState(isAuthenticated)
  if (isAuthenticated !== wasAuthenticated) {
    setWasAuthenticated(isAuthenticated)
    if (isAuthenticated && showAuthModal) setShowAuthModal(false)
  }
  const [showSaveRouteModal, setShowSaveRouteModal] = useState(false)
  const [showGoogleMapsExportNotice, setShowGoogleMapsExportNotice] = useState(false)
  const [savedRoutesRefreshKey, setSavedRoutesRefreshKey] = useState(0)
  // Id, name, tags and favourite mark of the saved route on screen; a shared one has no id.
  const [loadedSavedRoute, setLoadedSavedRoute] = useState(null)
  const loadedSavedRouteId = loadedSavedRoute?.id ?? null
  const loadedSavedRouteName = loadedSavedRoute?.name || ''
  const [showOpenOnPhone, setShowOpenOnPhone] = useState(false)
  const [openOnPhoneTarget, setOpenOnPhoneTarget] = useState(null)
  const [rideRoute, setRideRoute] = useState(null)
  const dismissedRideDraftsRef = useRef(new Set())
  const [rideSessionKey, setRideSessionKey] = useState(0)
  const [pendingRideId, setPendingRideId] = useState(() => {
    if (typeof window === 'undefined') return null
    return new URLSearchParams(window.location.search).get('ride')
  })
  const [pendingShareId, setPendingShareId] = useState(() => {
    if (typeof window === 'undefined') return null
    return new URLSearchParams(window.location.search).get('share')
  })
  // Why a shared route did not open: see the texts in SharedRouteWindow.
  const [shareProblem, setShareProblem] = useState(null)
  const [shareAttempt, setShareAttempt] = useState(0)
  const isShareSlow = useWaitedFor(Boolean(pendingShareId) && !shareProblem, 3000, shareAttempt)
  const [routeDisplayKey, setRouteDisplayKey] = useState(0)
  // One save at a time: only the end of a save clears this, no matter what the plan is by then.
  const [savingRoute, setSavingRoute] = useState(null)
  const isSavingRoute = savingRoute !== null
  const savingMessage = isSavingRoute && !showSaveRouteModal
    ? `Zapisuję trasę „${savingRoute.name}”… Następną zapiszesz, gdy ten zapis się skończy.`
    : ''
  const [saveSuccessMessage, setSaveSuccessMessage] = useState('')
  const [view, setView] = useState(() => (OPENS_IN_PLANNER ? 'planner' : 'landing'))
  // Mobile shell bottom sheet: home → plan → result → details, or saved.
  const [mobileSheet, setMobileSheet] = useState('home')
  const [mobileRouteKey, setMobileRouteKey] = useState(0)
  // A new or loaded route opens its summary; a cleared one returns to planning.
  if (USE_MOBILE_SHELL && routeDisplayKey !== mobileRouteKey) {
    setMobileRouteKey(routeDisplayKey)
    if (routeGeoJson) {
      if (mobileSheet !== 'details') setMobileSheet('result')
    } else if (mobileSheet === 'result' || mobileSheet === 'details') {
      setMobileSheet('plan')
    }
  }
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [showOnboarding, setShowOnboarding] = useState(false)
  const [showProfileModal, setShowProfileModal] = useState(false)
  const [legalDoc, setLegalDoc] = useState(null)
  const [pendingLocationAction, setPendingLocationAction] = useState(null)

  useEffect(() => {
    trackEvent('app_open', { native: isNativePlatform() })
  }, [])

  useEffect(() => {
    if (user?.id) dismissedRideDraftsRef.current.clear()
  }, [user?.id])

  const openRideDraft = (draft) => {
    dismissedRideDraftsRef.current.delete(draft.sessionId)
    setRideSessionKey((current) => current + 1)
    setRideRoute({
      ...draft.route,
      sessionId: draft.sessionId,
      resumeDraft: draft,
    })
  }

  useEffect(() => {
    if (isAuthLoading || rideRoute) return undefined
    let cancelled = false
    purgeExpiredRideDrafts()
      .catch((purgeError) => captureException(purgeError, { where: 'purgeExpiredRideDrafts' }))
      .then(() => listRideDrafts())
      .then((drafts) => {
        if (cancelled) return
        const draft = drafts.find((item) =>
          canRestoreRideDraft(item, user?.id || null) &&
          !dismissedRideDraftsRef.current.has(item.sessionId),
        )
        if (!draft) return
        openRideDraft(draft)
        trackEvent('ride_draft_restored', { status: draft.status || 'active' })
      })
      .catch((draftError) => captureException(draftError, { where: 'restoreRideDraft' }))
    return () => {
      cancelled = true
    }
  }, [isAuthLoading, rideRoute, user?.id])

  useEffect(() => {
    let remove = () => undefined
    registerAppUrlListener((url) => {
      const params = parseDeepLinkParams(url)
      if (params.ride) {
        setPendingRideId(params.ride)
        setView('planner')
      }
      if (params.share) {
        setPendingShareId(params.share)
        setView('planner')
      }
    }).then((unsubscribe) => {
      remove = unsubscribe || (() => undefined)
    })
    return () => {
      remove()
    }
  }, [])

  useEffect(() => {
    window.localStorage.setItem('loopDistanceKm', String(loopDistanceKm))
  }, [loopDistanceKm])

  useEffect(() => {
    if (!isAuthenticated || !user?.id) return undefined

    let cancelled = false

    const loadProfilePreferences = async () => {
      const { data, error: profileError } = await supabase
        .from('profiles')
        .select(
          'prefer_avoid_main_roads, default_loop_distance_km, ride_style, climb_preference, prefer_asphalt, surface_preference, preferred_distance_km',
        )
        .eq('id', user.id)
        .maybeSingle()

      if (cancelled || profileError || !data) return

      if (typeof data.prefer_avoid_main_roads === 'boolean') {
        setAvoidMainRoads(data.prefer_avoid_main_roads)
      }
      if (typeof data.prefer_asphalt === 'boolean' || data.surface_preference === 'asphalt') {
        setPreferAsphalt(Boolean(data.prefer_asphalt) || data.surface_preference === 'asphalt')
      }
      if (typeof data.ride_style === 'string') {
        setRideStyle(data.ride_style)
      }
      if (typeof data.climb_preference === 'string') {
        setClimbPreference(data.climb_preference)
      }
      if (
        Number.isFinite(data.default_loop_distance_km) &&
        data.default_loop_distance_km >= 5 &&
        data.default_loop_distance_km <= 200
      ) {
        setLoopDistanceKm(data.default_loop_distance_km)
      } else if (
        Number.isFinite(data.preferred_distance_km) &&
        data.preferred_distance_km >= 5 &&
        data.preferred_distance_km <= 200
      ) {
        setLoopDistanceKm(data.preferred_distance_km)
      }
    }

    loadProfilePreferences()
    return () => {
      cancelled = true
    }
  }, [isAuthenticated, user?.id])

  const routeAlternatives = useMemo(
    () => buildRouteAlternatives(routeGeoJson),
    [routeGeoJson],
  )

  const selectedFeature = useMemo(() => {
    const features = Array.isArray(routeGeoJson?.features) ? routeGeoJson.features : []
    return features[selectedRouteIndex] || features[0] || null
  }, [routeGeoJson, selectedRouteIndex])

  const selectedRouteGeoJson = useMemo(() => {
    if (!selectedFeature) return null
    return {
      ...routeGeoJson,
      features: [selectedFeature],
    }
  }, [routeGeoJson, selectedFeature])

  const routeStats = useMemo(() => {
    const summary = getRouteSummary(selectedFeature)
    if (!summary) return null
    const distanceKm = (summary.distanceMeters / 1000).toFixed(1)
    const totalMinutes = Math.round(summary.durationSeconds / 60)
    const hours = Math.floor(totalMinutes / 60)
    const minutes = totalMinutes % 60
    return { distanceKm, hours, minutes }
  }, [selectedFeature])

  const selectedRouteSurfaces = useMemo(
    () => summarizeRouteSurfaces(selectedFeature),
    [selectedFeature],
  )

  const selectedRouteSteepness = useMemo(
    () => summarizeRouteSteepness(selectedFeature),
    [selectedFeature],
  )

  const routePreferencePayload = useMemo(
    () =>
      buildRoutePreferencePayload({
        rideStyle,
        climbPreference,
        preferAsphalt,
        avoidMainRoads,
      }),
    [rideStyle, climbPreference, preferAsphalt, avoidMainRoads],
  )

  const asphaltSharePercent = useMemo(
    () => getAsphaltSharePercent(selectedFeature),
    [selectedFeature],
  )

  const startNewPlan = () => {
    planVersionRef.current += 1
    routeAbortRef.current?.abort()
    loopAbortRef.current?.abort()
    setIsLoadingRoute(false)
    return planVersionRef.current
  }

  const clearPlannedRoute = () => {
    startNewPlan()
    setRouteGeoJson(null)
    setSelectedRouteIndex(0)
    setLoadedSavedRoute(null)
    bumpRouteDisplay()
  }

  // Another variant is another plan. While a new route is being calculated the plan has already
  // moved on, and starting over would cancel that calculation.
  const handleSelectVariant = (index) => {
    if (index === selectedRouteIndex) return
    if (!isLoadingRoute) startNewPlan()
    setSelectedRouteIndex(index)
  }

  const requestRoute = async (waypoints) => {
    const planVersion = startNewPlan()
    routeRequestCountRef.current += 1
    const controller = new AbortController()
    routeAbortRef.current = controller

    setIsLoadingRoute(true)
    setError('')

    const basePayload =
      waypoints.length === 2
        ? {
            start: waypoints[0],
            end: waypoints[1],
            ...routePreferencePayload,
          }
        : {
            waypoints,
            ...routePreferencePayload,
          }

    const fetchRoute = async (includeAlternatives) => {
      const response = await fetchApi(`${API_BASE}/api/route`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...basePayload, includeAlternatives }),
        signal: controller.signal,
      })
      const data = await response.json()
      if (!response.ok) {
        throw new Error(data?.error || 'Route request failed.')
      }
      return data
    }

    try {
      // Fast-first: show a single route ASAP.
      const primary = await withTimeout(fetchRoute(false), ROUTE_TIMEOUT_MS, ROUTE_TIMEOUT_MESSAGE)
      if (planVersion !== planVersionRef.current) return

      setLoadedSavedRoute(null)
      setRouteGeoJson(primary)
      setSelectedRouteIndex(0)
      bumpRouteDisplay()
      setIsLoadingRoute(false)
      trackEvent('route_ok', { mode: 'AtoB', alternatives: false })
      trackEvent('plan_complete', { mode: 'AtoB' })

      const canFetchAlternatives =
        waypoints.length === 2 &&
        haversineMeters(waypoints[0], waypoints[1]) <= 95000

      if (!canFetchAlternatives) return

      try {
        const withAlternatives = await fetchRoute(true)
        if (planVersion !== planVersionRef.current) return
        if ((withAlternatives?.features?.length || 0) > 1) {
          setRouteGeoJson(withAlternatives)
          setSelectedRouteIndex(0)
          bumpRouteDisplay()
          trackEvent('route_ok', { mode: 'AtoB', alternatives: true })
        }
      } catch (altError) {
        if (altError?.name === 'AbortError') return
        // Keep the primary route if alternatives fail.
        console.warn('Alternatives request failed:', altError.message)
      }
    } catch (requestError) {
      if (requestError?.name === 'AbortError') return
      if (planVersion !== planVersionRef.current) return
      controller.abort()
      setRouteGeoJson(null)
      setSelectedRouteIndex(0)
      setLoadedSavedRoute(null)
      bumpRouteDisplay()
      const message = toUserMessage(requestError, 'Nie udało się wyznaczyć trasy.')
      setError(message)
      setRouteError(message)
      setIsLoadingRoute(false)
      trackEvent('route_fail', { mode: 'AtoB', message: requestError.message })
      captureException(requestError, { where: 'requestRoute' })
    }
  }

  const mapSelectionLabel = (point) =>
    `Wybrano punkt na mapie [${point.lat.toFixed(5)}, ${point.lng.toFixed(5)}]`

  const reverseGeocodePoint = async (point) => {
    try {
      const response = await fetchApi(
        `${API_BASE}/api/reverse?lat=${encodeURIComponent(point.lat)}&lng=${encodeURIComponent(point.lng)}`,
      )
      const data = await response.json()
      if (!response.ok || !data?.result?.name) return mapSelectionLabel(point)
      pushAddressHistory({
        name: data.result.name,
        lat: data.result.lat,
        lon: data.result.lon,
      })
      return data.result.name
    } catch {
      return mapSelectionLabel(point)
    }
  }

  const applyPointLabel = async (type, point, viaId = null) => {
    const label = await reverseGeocodePoint(point)
    // The point may have been moved or replaced while its name was on the way.
    const rename = (input) => (input === mapSelectionLabel(point) ? label : input)
    if (type === 'start') {
      setStartInput(rename)
    } else if (type === 'end') {
      setEndInput(rename)
    } else if (type === 'via' && viaId) {
      setViaStops((current) =>
        current.map((stop) =>
          stop.id === viaId ? { ...stop, input: rename(stop.input) } : stop,
        ),
      )
    }
  }

  const bumpRouteDisplay = () => {
    setRouteDisplayKey((current) => current + 1)
  }

  const cloneGeoJson = (geojson) => {
    try {
      return structuredClone(geojson)
    } catch {
      return JSON.parse(JSON.stringify(geojson))
    }
  }

  const handleRouteModeChange = (nextMode) => {
    setPlannerPanel('plan')
    setRouteMode(nextMode)
    if (nextMode === 'Loop') {
      setEndPoint(null)
      setEndInput('')
      setViaStops([])
    }
    setLockedPoint(null)
    clearPlannedRoute()
    setError('')
  }

  const clearCurrentPlan = () => {
    setStartPoint(null)
    setEndPoint(null)
    setStartInput('')
    setEndInput('')
    setViaStops([])
    setLockedPoint(null)
    clearPlannedRoute()
    setSaveSuccessMessage('')
    setError('')
    setPlannerPanel('plan')
  }

  // Leaving a ride or a plan: the route goes away and the map frames the rider
  // (or, without location access, the place where the route was).
  const resetPlanAndRecenter = () => {
    const fallback = routeCenter(routeGeoJson) || startPoint
    clearCurrentPlan()
    if (fallback) setLockedPoint({ lat: fallback.lat, lng: fallback.lng })
    hasLocationPermission()
      .then((granted) => (granted ? getCurrentPosition({ timeout: 10000, maximumAge: 60000 }) : null))
      .then((position) => {
        if (!position) return
        const point = { lat: position.coords.latitude, lng: position.coords.longitude }
        setUserLocation(point)
        setLockedPoint(point)
      })
      .catch(() => undefined)
  }

  // Mobile sheets: going back home from planning or a route also clears it.
  const changeMobileSheet = (next) => {
    const leavingPlan = mobileSheet === 'plan' || mobileSheet === 'result' || mobileSheet === 'details'
    if (next === 'home' && leavingPlan && (routeGeoJson || startPoint || endPoint)) resetPlanAndRecenter()
    setMobileSheet(next)
  }

  const exitRide = () => {
    setRideRoute(null)
    resetPlanAndRecenter()
    if (USE_MOBILE_SHELL) setMobileSheet('home')
  }

  const openSavedPanel = () => {
    setPlannerPanel('saved')
  }

  const handlePointInputChange = (type, value) => {
    if (type === 'start') {
      setStartInput(value)
      setStartPoint(null)
    } else {
      setEndInput(value)
      setEndPoint(null)
    }

    clearPlannedRoute()
    setError('')
  }

  const handleViaInputChange = (viaId, value) => {
    setViaStops((current) =>
      current.map((stop) =>
        stop.id === viaId ? { ...stop, input: value, point: null } : stop,
      ),
    )
    clearPlannedRoute()
    setError('')
  }

  const applyGeocodeResult = (type, result, viaId = null) => {
    const selectedPoint = { lat: result.lat, lng: result.lon }
    pushAddressHistory(result)
    if (type === 'start') {
      setStartPoint(selectedPoint)
      setStartInput(result.name)
      setLockedPoint(selectedPoint)
    } else if (type === 'via' && viaId) {
      setViaStops((current) =>
        current.map((stop) =>
          stop.id === viaId
            ? { ...stop, point: selectedPoint, input: result.name }
            : stop,
        ),
      )
      setLockedPoint(selectedPoint)
    } else {
      setEndPoint(selectedPoint)
      setEndInput(result.name)
      setLockedPoint(selectedPoint)
    }
    clearPlannedRoute()
    setError('')
  }

  const handleUseMyLocation = () => {
    setPendingLocationAction('locate')
  }

  useEffect(() => {
    latestPointsRef.current = {
      start: { input: startInput, point: startPoint },
      end: { input: endInput, point: endPoint },
      ...Object.fromEntries(viaStops.map((stop) => [stop.id, stop])),
    }
  })

  // Tells later whether a point is still the one a question was asked about: not edited,
  // not replaced, and not used for a route in the meantime.
  const watchPoint = (id) => {
    const asked = latestPointsRef.current[id]
    const requestCount = routeRequestCountRef.current
    return () => {
      const current = latestPointsRef.current[id]
      return (
        requestCount === routeRequestCountRef.current &&
        current?.input === asked?.input &&
        current?.point === asked?.point
      )
    }
  }

  const applyMyLocation = async () => {
    const isStillAsked = watchPoint('start')
    setIsLocating(true)
    setError('')
    try {
      const position = await getCurrentPosition({ timeout: 15000, maximumAge: 10000 })
      const point = {
        lat: position.coords.latitude,
        lng: position.coords.longitude,
      }
      setUserLocation(point)
      if (!isStillAsked()) return
      setStartPoint(point)
      setStartInput('Moja lokalizacja')
      setLockedPoint(point)
      if (routeMode === 'AtoB') {
        setEndPoint(null)
        setEndInput('')
        setViaStops([])
      }
      clearPlannedRoute()
    } catch (geoError) {
      const message =
        geoError?.code === 1
          ? 'Brak zgody na lokalizację. Zezwól na dostęp do GPS.'
          : geoError?.code === 2
            ? 'Nie udało się ustalić pozycji. Sprawdź sygnał GPS.'
            : geoError?.code === 3
              ? 'Przekroczono czas oczekiwania na GPS.'
              : geoError?.message || 'Nie udało się pobrać lokalizacji.'
      setError(message)
    } finally {
      setIsLocating(false)
    }
  }

  const geocodeAddress = async (type, viaId = null) => {
    const rawAddress =
      type === 'start'
        ? startInput
        : type === 'via'
          ? viaStops.find((stop) => stop.id === viaId)?.input || ''
          : endInput
    const address = rawAddress.trim()

    if (!address) {
      setError('Wpisz adres przed wyszukaniem.')
      return
    }

    const isStillAsked = watchPoint(viaId || type)
    if (type === 'start') setIsSearchingStart(true)
    else if (type === 'end') setIsSearchingEnd(true)
    else setSearchingViaId(viaId)
    setError('')
    setRouteError('')

    try {
      const search = async () => {
        const response = await fetchApi(
          `${API_BASE}/api/geocode?address=${encodeURIComponent(address)}&limit=1`,
        )
        const body = await response.json()
        if (!response.ok) throw new Error(body?.error || 'Geocode request failed.')
        return body
      }
      const data = await withTimeout(search(), ADDRESS_TIMEOUT_MS)
      if (!isStillAsked()) return

      const firstResult = data?.results?.[0]
      if (!firstResult) {
        throw new Error('Nie znaleziono wyników dla podanego adresu.')
      }

      applyGeocodeResult(type, firstResult, viaId)
    } catch (requestError) {
      if (!isStillAsked()) return
      setError(toUserMessage(requestError, 'Nie udało się znaleźć adresu.'))
    } finally {
      if (type === 'start') setIsSearchingStart(false)
      else if (type === 'end') setIsSearchingEnd(false)
      else setSearchingViaId(null)
    }
  }

  const handleRouteSubmit = () => {
    if (!startPoint || !endPoint) {
      setError('Najpierw wybierz punkt początkowy i końcowy.')
      return
    }

    const incompleteVia = viaStops.find((stop) => !stop.point)
    if (incompleteVia) {
      setError('Uzupełnij wszystkie punkty pośrednie albo je usuń.')
      return
    }

    const waypoints = [
      startPoint,
      ...viaStops.map((stop) => stop.point),
      endPoint,
    ]
    requestRoute(waypoints)
  }

  const handleReverseRoute = () => {
    if (routeMode !== 'AtoB') return

    const nextStart = endPoint
    const nextStartInput = endInput
    const nextEnd = startPoint
    const nextEndInput = startInput

    setStartPoint(nextStart)
    setStartInput(nextStartInput)
    setEndPoint(nextEnd)
    setEndInput(nextEndInput)
    setViaStops((current) => [...current].reverse())
    if (nextStart) setLockedPoint(nextStart)
    clearPlannedRoute()
    setError('')
  }

  const handleAddViaStop = () => {
    if (viaStops.length >= 5) {
      setError('Możesz dodać maksymalnie 5 punktów pośrednich.')
      return
    }
    setRouteExtrasOpen(true)
    setViaStops((current) => [...current, createViaStop()])
    setError('')
  }

  const handleRemoveViaStop = (viaId) => {
    setViaStops((current) => current.filter((stop) => stop.id !== viaId))
    clearPlannedRoute()
    setError('')
  }

  const handleLoopSubmit = async () => {
    if (!startPoint) {
      setError('Najpierw wybierz punkt startowy pętli.')
      return
    }

    const planVersion = startNewPlan()
    routeRequestCountRef.current += 1
    const controller = new AbortController()
    loopAbortRef.current = controller

    setIsLoadingRoute(true)
    setError('')

    try {
      const fetchLoop = async () => {
        const response = await fetchApi(`${API_BASE}/api/loop`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            start: startPoint,
            distance: loopDistanceKm,
            ...routePreferencePayload,
          }),
          signal: controller.signal,
        })
        const body = await response.json()
        if (!response.ok) throw new Error(body?.error || 'Loop generation request failed.')
        return body
      }
      const data = await withTimeout(fetchLoop(), LOOP_TIMEOUT_MS, ROUTE_TIMEOUT_MESSAGE)
      if (planVersion !== planVersionRef.current) return

      setLoadedSavedRoute(null)
      setRouteGeoJson(data)
      setSelectedRouteIndex(0)
      bumpRouteDisplay()
      trackEvent('route_ok', { mode: 'Loop', distance_km: loopDistanceKm })
      trackEvent('plan_complete', { mode: 'Loop' })
    } catch (requestError) {
      if (requestError?.name === 'AbortError') return
      if (planVersion !== planVersionRef.current) return
      controller.abort()
      setRouteGeoJson(null)
      setSelectedRouteIndex(0)
      setLoadedSavedRoute(null)
      bumpRouteDisplay()
      const message = toUserMessage(requestError, 'Nie udało się wyznaczyć pętli.')
      setError(message)
      setRouteError(message)
      trackEvent('route_fail', { mode: 'Loop', message: requestError.message })
      captureException(requestError, { where: 'handleLoopSubmit' })
    } finally {
      if (planVersion === planVersionRef.current) {
        setIsLoadingRoute(false)
      }
    }
  }

  const handleExportToGoogleMaps = () => {
    if (!selectedFeature) {
      setError('Najpierw wyznacz trasę, aby wyeksportować ją do Google Maps.')
      return
    }

    const coordinates = selectedFeature?.geometry?.coordinates
    const url = buildGoogleMapsDirectionsUrl(coordinates)
    if (!url) {
      setError('Nie udało się przygotować linku do Google Maps.')
      return
    }

    setShowGoogleMapsExportNotice(true)
  }

  const handleConfirmGoogleMapsExport = () => {
    if (!selectedFeature) return

    try {
      openRouteInGoogleMaps(selectedFeature)
    } catch (exportError) {
      setError(exportError.message || 'Nie udało się otworzyć trasy w Google Maps.')
    }
  }

  const handleSaveRouteClick = () => {
    if (!isAuthenticated) {
      setShowAuthModal(true)
      return
    }

    if (!routeGeoJson?.features?.length) {
      setError('Najpierw wyznacz trasę do zapisania.')
      return
    }

    setSaveSuccessMessage('')
    setShowSaveRouteModal(true)
  }

  // The save to repeat for this route, or a new one.
  const getUnconfirmedSave = (userId, feature) => {
    let save = unconfirmedSavesRef.current.get(feature)
    if (save?.userId !== userId) {
      save = { userId, id: createRideSessionId() }
      unconfirmedSavesRef.current.set(feature, save)
    }
    return save
  }

  const insertRoute = async (save, feature, payload) => {
    try {
      const saved = await insertSavedRoute(save.id, save.userId, payload)
      unconfirmedSavesRef.current.delete(feature)
      return saved
    } catch (insertError) {
      // The first attempt did arrive and was changed elsewhere since. The next save is a new route.
      if (insertError instanceof RouteChangedError) unconfirmedSavesRef.current.delete(feature)
      throw insertError
    }
  }

  const handleSaveRouteConfirm = async (routeDraft, saveMode = 'insert') => {
    if (isSavingRoute) return
    const draft =
      typeof routeDraft === 'string'
        ? { name: routeDraft, tags: [], isFavorite: false }
        : routeDraft || { name: '', tags: [], isFavorite: false }

    const planVersion = planVersionRef.current
    setSavingRoute({ name: draft.name })
    setError('')
    setSaveSuccessMessage('')

    try {
      const authUser = await getSignedInUser()

      const features = Array.isArray(routeGeoJson?.features)
        ? [...routeGeoJson.features]
        : []
      if (features.length === 0) {
        throw new Error('Najpierw wyznacz trasę do zapisania.')
      }

      const selected =
        features[selectedRouteIndex] || selectedFeature || features[0]
      const remaining = features.filter((feature) => feature !== selected)
      // Selected alternative first so ride / load always use features[0].
      const geojsonToSave = buildSavedRouteGeoJson(selected, remaining)
      if (!geojsonToSave) {
        throw new Error('Trasa jest zbyt duża, aby ją zapisać. Skróć ją lub podziel na części.')
      }

      const summary = selected?.properties?.summary
      const distanceMeters =
        typeof summary?.distance === 'number'
          ? summary.distance
          : typeof selected?.properties?.distance === 'number'
            ? selected.properties.distance
            : null
      const durationSeconds =
        typeof summary?.duration === 'number'
          ? summary.duration
          : typeof selected?.properties?.duration === 'number'
            ? selected.properties.duration
            : null

      const payload = {
        name: clampText(draft.name, ROUTE_NAME_MAX),
        mode: routeMode,
        geojson: geojsonToSave,
        distance_km:
          distanceMeters != null
            ? Math.round((distanceMeters / 1000) * 100) / 100
            : null,
        duration_seconds:
          durationSeconds != null ? Math.round(durationSeconds) : null,
        tags: normalizeTags(draft.tags),
        is_favorite: Boolean(draft.isFavorite),
      }

      const shouldUpdate =
        saveMode === 'update' && Boolean(loadedSavedRouteId)

      let saved
      if (shouldUpdate) {
        saved = await updateSavedRoute(loadedSavedRouteId, authUser.id, payload, loadedSavedRoute.saveId)
      } else {
        const save = getUnconfirmedSave(authUser.id, selected)
        save.details = { name: payload.name, tags: payload.tags, is_favorite: payload.is_favorite }
        saved = await insertRoute(save, selected, payload)
      }

      setSaveSuccessMessage(`${shouldUpdate ? 'Zaktualizowano' : 'Zapisano'} trasę „${payload.name}”.`)
      setSavedRoutesRefreshKey((current) => current + 1)
      const savedRoute = {
        id: saved.id,
        saveId: saved.saveId,
        name: payload.name,
        tags: payload.tags,
        isFavorite: payload.is_favorite,
      }
      // The user moved on to another route: this one is saved, but what they see now stays.
      if (planVersion !== planVersionRef.current) {
        // Another variant of the overwritten route still belongs to it and to its new details.
        // Opened again meanwhile, it may be an older version, so it keeps its own version id.
        setLoadedSavedRoute((current) => (shouldUpdate && current === loadedSavedRoute ? savedRoute : current))
        return
      }

      startNewPlan()
      setLoadedSavedRoute(savedRoute)
      setRouteGeoJson(geojsonToSave)
      setSelectedRouteIndex(0)
      setPlannerPanel('savedDetail')
      setShowSaveRouteModal(false)
    } catch (saveError) {
      const message = toUserMessage(saveError, 'Nie udało się zapisać trasy.')
      setError(planVersion === planVersionRef.current ? message : `Trasa „${draft.name}”: ${message}`)
    } finally {
      setSavingRoute(null)
    }
  }

  const handleLoadSavedRoute = (savedRoute) => {
    const geojson = savedRoute?.geojson
    const feature = geojson?.features?.[0]
    if (!feature) {
      setError('Zapisana trasa nie zawiera poprawnych danych.')
      return
    }

    const coordinates = getLineCoordinates(feature)
    const start = pointFromCoordinate(coordinates[0])
    const end = pointFromCoordinate(coordinates[coordinates.length - 1])

    clearPlannedRoute()

    setRouteMode(savedRoute.mode)
    setSaveSuccessMessage('')
    setError('')
    setViaStops([])

    if (savedRoute.mode === 'Loop') {
      setEndPoint(null)
      setEndInput('')
      if (savedRoute.distanceKm != null) {
        const roundedDistance = Math.round(savedRoute.distanceKm)
        setLoopDistanceKm(Math.min(200, Math.max(5, roundedDistance)))
      }
      if (start) {
        setStartPoint(start)
        setStartInput(mapSelectionLabel(start))
        setLockedPoint(start)
      } else {
        setStartPoint(null)
        setStartInput('')
        setLockedPoint(null)
      }
    } else {
      if (start) {
        setStartPoint(start)
        setStartInput(mapSelectionLabel(start))
      } else {
        setStartPoint(null)
        setStartInput('')
      }

      if (end) {
        setEndPoint(end)
        setEndInput(mapSelectionLabel(end))
      } else {
        setEndPoint(null)
        setEndInput('')
      }
      setLockedPoint(null)
    }

    setLoadedSavedRoute({
      id: savedRoute.id,
      saveId: geojson.save_id,
      name: savedRoute.name,
      tags: savedRoute.tags,
      isFavorite: savedRoute.isFavorite,
    })
    setRouteGeoJson(cloneGeoJson(geojson))
    bumpRouteDisplay()
    setPlannerPanel('savedDetail')
  }

  const handleExportToGpx = () => {
    if (!selectedFeature) {
      setError('Najpierw wyznacz trasę, aby pobrać plik GPX.')
      return
    }

    try {
      downloadRouteAsGpx(selectedFeature, {
        routeMode,
        trackName:
          routeMode === 'Loop'
            ? 'Cycle Your Way - pętla treningowa'
            : `Cycle Your Way - trasa ${selectedRouteIndex + 1}`,
      })
    } catch (exportError) {
      setError(exportError.message || 'Nie udało się wyeksportować trasy do GPX.')
    }
  }

  const currentRouteName =
    loadedSavedRouteName ||
    (routeMode === 'Loop' ? 'Pętla treningowa' : 'Trasa A → B')

  const rideUrl = loadedSavedRouteId
    ? `${getAppOrigin()}/?ride=${loadedSavedRouteId}`
    : ''

  const pendingRideArgsRef = useRef(null)

  const executeStartRide = async () => {
    const args = pendingRideArgsRef.current
    if (!args) return

    setIsPreparingRide(true)
    setError('')
    setSaveSuccessMessage('')

    try {
      const { feature: navigableFeature, refreshed } = await withTimeout(
        ensureNavigableFeature({
          feature: args.feature,
          mode: args.mode,
          distanceKm: args.distanceKm,
          ...routePreferencePayload,
        }),
        ROUTE_TIMEOUT_MS,
      )

      if (refreshed) {
        setSaveSuccessMessage(
          'Stara trasa została odświeżona instrukcjami nawigacji przed startem jazdy.',
        )
      }

      setRideSessionKey((current) => current + 1)
      setRideRoute({
        feature: navigableFeature,
        name: args.name,
        mode: args.mode,
        routeId: args.routeId || null,
        sessionId: createRideSessionId(),
        ...routePreferencePayload,
      })
      trackEvent('ride_prepare_ok', { mode: args.mode })
    } catch (prepareError) {
      setError(
        toUserMessage(
          prepareError,
          'Nie udało się przygotować nawigacji. Spróbuj ponownie wyznaczyć trasę w planerze.',
        ),
      )
      trackEvent('ride_prepare_fail', { message: prepareError.message })
      captureException(prepareError, { where: 'executeStartRide' })
    } finally {
      setIsPreparingRide(false)
      pendingRideArgsRef.current = null
    }
  }

  const startRideWithFeature = async (args) => {
    pendingRideArgsRef.current = args
    setPendingLocationAction('ride')
  }

  const handleStartRide = async () => {
    if (!selectedFeature) {
      setError('Najpierw wyznacz trasę, aby rozpocząć nawigację.')
      return
    }
    void requestCompassPermission()
    await startRideWithFeature({
      feature: selectedFeature,
      name: currentRouteName,
      mode: routeMode,
      distanceKm: routeMode === 'Loop' ? loopDistanceKm : undefined,
      routeId: loadedSavedRouteId,
    })
  }

  const handleOpenOnPhone = async () => {
    if (!isAuthenticated) {
      setShowAuthModal(true)
      return
    }

    if (!selectedFeature && !routeGeoJson?.features?.length) {
      setError('Najpierw wyznacz trasę, aby otworzyć ją na telefonie.')
      return
    }

    if (isSavingRoute) return
    const planVersion = planVersionRef.current
    setSavingRoute({ name: currentRouteName })
    setError('')
    try {
      let routeId = loadedSavedRouteId
      let routeName = currentRouteName

      if (!routeId) {
        const authUser = await getSignedInUser()

        const features = Array.isArray(routeGeoJson?.features)
          ? [...routeGeoJson.features]
          : []
        const selected =
          features[selectedRouteIndex] || selectedFeature || features[0]
        if (!selected) {
          throw new Error('Brak trasy do udostępnienia na telefon.')
        }

        const remaining = features.filter((feature) => feature !== selected)
        const geojsonToSave = buildSavedRouteGeoJson(selected, remaining)
        if (!geojsonToSave) {
          throw new Error('Trasa jest zbyt duża, aby przesłać ją na telefon.')
        }
        const summary = getRouteSummary(selected)
        const autoName = clampText(
          loadedSavedRouteName || `Telefon · ${new Date().toLocaleString('pl-PL')}`,
          ROUTE_NAME_MAX,
        )

        const save = getUnconfirmedSave(authUser.id, selected)
        const saved = await insertRoute(save, selected, {
          name: autoName,
          ...save.details,
          mode: routeMode,
          geojson: geojsonToSave,
          distance_km: summary ? Math.round((summary.distanceMeters / 1000) * 100) / 100 : null,
          duration_seconds: summary ? Math.round(summary.durationSeconds) : null,
        })
        routeId = saved.id
        routeName = saved.name

        if (planVersion === planVersionRef.current) {
          startNewPlan()
          setLoadedSavedRoute({
            id: routeId,
            saveId: saved.saveId,
            name: routeName,
            tags: save.details?.tags,
            isFavorite: save.details?.is_favorite,
          })
        }
        setSavedRoutesRefreshKey((current) => current + 1)
        setSaveSuccessMessage(
          'Zapisano prywatną trasę, żeby otworzyć ją po zalogowaniu na telefonie.',
        )
      }

      setOpenOnPhoneTarget({
        rideUrl: `${getAppOrigin()}/?ride=${routeId}`,
        routeName,
      })
      setShowOpenOnPhone(true)
    } catch (phoneError) {
      setError(toUserMessage(phoneError, 'Nie udało się przygotować linku na telefon.'))
    } finally {
      setSavingRoute(null)
    }
  }

  // Akcje "Jedź" / "Otwórz na telefonie" bezpośrednio z listy zapisanych tras.
  const handleRideSavedRoute = async (savedRoute) => {
    const feature = savedRoute?.geojson?.features?.[0]
    if (!feature) {
      setError('Zapisana trasa nie zawiera danych do nawigacji.')
      return
    }
    void requestCompassPermission()
    await startRideWithFeature({
      feature,
      name: savedRoute.name || (savedRoute.mode === 'Loop' ? 'Pętla treningowa' : 'Trasa A → B'),
      mode: savedRoute.mode,
      distanceKm: savedRoute.distanceKm,
      routeId: savedRoute.id,
    })
  }

  const handleOpenSavedRouteOnPhone = (savedRoute) => {
    if (!isAuthenticated) {
      setShowAuthModal(true)
      return
    }
    if (!savedRoute?.id) {
      setError('Nie udało się przygotować linku do tej trasy.')
      return
    }
    setOpenOnPhoneTarget({
      rideUrl: `${getAppOrigin()}/?ride=${savedRoute.id}`,
      routeName: savedRoute.name || 'Trasa',
    })
    setShowOpenOnPhone(true)
  }

  const handleRideComplete = async (summary) => {
    if (!summary || !rideRoute) throw new Error('Brak danych zakończonej jazdy.')
    if (!isAuthenticated || !user?.id) {
      setError('Jazda została zachowana na tym urządzeniu. Zaloguj się, aby wysłać ją do profilu.')
      setShowAuthModal(true)
      return { saved: false, local: true }
    }

    try {
      const payload = {
        user_id: user.id,
        client_request_id: summary.clientRequestId,
        route_id: rideRoute.routeId || null,
        route_name: clampText(rideRoute.name, ROUTE_NAME_MAX) || null,
        mode: rideRoute.mode || null,
        status: 'completed',
        distance_meters: Math.round(summary.distanceMeters || 0),
        duration_seconds: Math.round(summary.durationSeconds || 0),
        avg_speed_kmh: Number.isFinite(summary.avgSpeedKmh)
          ? Math.round(summary.avgSpeedKmh * 100) / 100
          : null,
        max_speed_kmh: Number.isFinite(summary.maxSpeedKmh)
          ? Math.round(summary.maxSpeedKmh * 100) / 100
          : null,
        elevation_gain_m: Number.isFinite(summary.elevationGainM)
          ? Math.round(summary.elevationGainM * 100) / 100
          : null,
        off_route_events: Number(summary.offRouteEvents || 0),
        recalculations: Number(summary.recalculations || 0),
        track_geojson: fitTrackGeoJson(summary.trackGeoJson) || null,
        started_at: summary.startedAt || null,
        completed_at: new Date().toISOString(),
      }
      const { error: rideError } = await supabase
        .from('rides')
        .upsert(payload, { onConflict: 'user_id,client_request_id' })

      if (rideError) throw rideError
      trackEvent('ride_saved', {
        distance_m: summary.distanceMeters,
        duration_s: summary.durationSeconds,
      })
      try {
        await markRideDraftSynced(summary.clientRequestId)
        await deleteRideDraft(summary.clientRequestId)
      } catch (draftError) {
        captureException(draftError, { where: 'clearSyncedRideDraft' })
      }
      return { saved: true }
    } catch (saveError) {
      captureException(saveError, { where: 'handleRideComplete' })
      const message = isMissingColumnError(saveError.message)
        ? 'Baza wymaga migracji client_request_id. Jazda pozostała bezpiecznie na tym urządzeniu.'
        : isCheckViolation(saveError)
          ? 'Dane jazdy przekraczają limity zapisu. Jazda pozostała bezpiecznie na tym urządzeniu.'
          : isNetworkError(saveError)
            ? 'Brak połączenia z serwerem. Jazda pozostała bezpiecznie na tym urządzeniu — spróbuj ponownie po odzyskaniu internetu.'
            : saveError.message || 'Nie udało się zapisać jazdy. Dane pozostały na tym urządzeniu.'
      throw new Error(message, { cause: saveError })
    }
  }

  useEffect(() => {
    if (!pendingShareId) return undefined

    let cancelled = false

    const loadSharedRoute = async () => {
      setView('planner')
      setError('')

      setShareProblem(null)

      if (!isUuid(pendingShareId)) {
        setShareProblem('invalid')
        setPendingShareId(null)
        window.history.replaceState({}, '', window.location.pathname)
        return
      }

      const { data, error: fetchError } = await withTimeout(
        supabase.rpc('get_shared_route', { p_share_token: pendingShareId }).maybeSingle(),
      ).catch((timeoutError) => ({ data: null, error: timeoutError }))

      if (cancelled) return

      // No answer says nothing about the link: keep it, so it can be tried again.
      if (fetchError) {
        setShareProblem(navigator.onLine === false ? 'offline' : 'server')
        return
      }

      if (!data) {
        setShareProblem('gone')
        setPendingShareId(null)
        window.history.replaceState({}, '', window.location.pathname)
        return
      }

      handleLoadSavedRoute({
        id: null,
        name: data.name,
        mode: data.mode,
        geojson: data.geojson,
        distanceKm: data.distance_km != null ? Number(data.distance_km) : null,
      })
      setPlannerPanel('plan')
      setSaveSuccessMessage(`Wczytano udostępnioną trasę „${data.name}”.`)
      setPendingShareId(null)
      window.history.replaceState({}, '', window.location.pathname)
    }

    loadSharedRoute()

    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingShareId, shareAttempt])

  useEffect(() => {
    if (!pendingRideId || isAuthLoading) return undefined

    let cancelled = false

    const loadRideRoute = async () => {
      setView('planner')

      if (!isUuid(pendingRideId)) {
        setError('Link do trasy jest nieprawidłowy.')
        setPendingRideId(null)
        return
      }

      // ?ride= is an owner-only cross-device link. Public sharing uses ?share=token.
      const query = supabase
        .from('saved_routes')
        .select('id, name, mode, geojson, distance_km, user_id')
        .eq('id', pendingRideId)

      const { data, error: fetchError } = await query.maybeSingle()

      if (cancelled) return

      if (fetchError || !data) {
        if (!isAuthenticated) {
          setShowAuthModal(true)
          setError(
            'Zaloguj się kontem właściciela, aby otworzyć tę trasę na urządzeniu.',
          )
          return
        } else {
          setError(
            'Nie udało się wczytać trasy do nawigacji. Sprawdź, czy link jest aktualny.',
          )
        }
        setPendingRideId(null)
        return
      }

      const isOwner = isAuthenticated && user?.id && data.user_id === user.id
      if (!isOwner) {
        if (!isAuthenticated) {
          setShowAuthModal(true)
        }
        setError('Ta trasa należy do innego konta.')
        setPendingRideId(null)
        return
      }

      const feature = data.geojson?.features?.[0]
      if (!feature) {
        setError('Zapisana trasa nie zawiera danych do nawigacji.')
        setPendingRideId(null)
        return
      }

      await startRideWithFeature({
        feature,
        name: data.name,
        mode: data.mode,
        distanceKm: data.distance_km,
        routeId: data.id,
      })
      setPendingRideId(null)
      window.history.replaceState({}, '', window.location.pathname)
    }

    loadRideRoute()

    return () => {
      cancelled = true
    }
  }, [pendingRideId, isAuthLoading, isAuthenticated, user?.id])

  const shareStatus = shareProblem || (isShareSlow ? 'slow' : null)
  const closeSharedRoute = () => {
    setPendingShareId(null)
    setShareProblem(null)
    window.history.replaceState({}, '', window.location.pathname)
  }

  const handleMapClick = (latlng) => {
    // Gdy trasa jest już na mapie (np. wczytana zapisana), klik nie zmienia punktów.
    if (routeGeoJson) return

    const clickedPoint = { lat: latlng.lat, lng: latlng.lng }

    if (routeMode === 'Loop') {
      setStartPoint(clickedPoint)
      setStartInput(mapSelectionLabel(clickedPoint))
      setLockedPoint(clickedPoint)
      clearPlannedRoute()
      setError('')
      void applyPointLabel('start', clickedPoint)
      return
    }

    if (!startPoint) {
      setStartPoint(clickedPoint)
      setStartInput(mapSelectionLabel(clickedPoint))
      setLockedPoint(clickedPoint)
      clearPlannedRoute()
      setError('')
      void applyPointLabel('start', clickedPoint)
      return
    }

    if (!endPoint) {
      setEndPoint(clickedPoint)
      setEndInput(mapSelectionLabel(clickedPoint))
      setLockedPoint(clickedPoint)
      clearPlannedRoute()
      setError('')
      void applyPointLabel('end', clickedPoint)
      return
    }

    const emptyVia = viaStops.find((stop) => !stop.point)
    if (emptyVia) {
      setRouteExtrasOpen(true)
      setViaStops((current) =>
        current.map((stop) =>
          stop.id === emptyVia.id
            ? {
                ...stop,
                point: clickedPoint,
                input: mapSelectionLabel(clickedPoint),
              }
            : stop,
        ),
      )
      setLockedPoint(clickedPoint)
      clearPlannedRoute()
      setError('')
      void applyPointLabel('via', clickedPoint, emptyVia.id)
      return
    }

    if (viaStops.length < 5) {
      const stop = createViaStop(clickedPoint, mapSelectionLabel(clickedPoint))
      setRouteExtrasOpen(true)
      setViaStops((current) => [...current, stop])
      setLockedPoint(clickedPoint)
      clearPlannedRoute()
      setError('')
      void applyPointLabel('via', clickedPoint, stop.id)
      return
    }

    setStartPoint(clickedPoint)
    setStartInput(mapSelectionLabel(clickedPoint))
    setLockedPoint(clickedPoint)
    setEndPoint(null)
    setEndInput('')
    setViaStops([])
    clearPlannedRoute()
    setError('')
    void applyPointLabel('start', clickedPoint)
  }

  const handleStartDrag = (point) => {
    if (routeGeoJson) return
    setStartPoint(point)
    setStartInput(mapSelectionLabel(point))
    setLockedPoint(point)
    clearPlannedRoute()
    void applyPointLabel('start', point)
  }

  const handleEndDrag = (point) => {
    if (routeGeoJson) return
    setEndPoint(point)
    setEndInput(mapSelectionLabel(point))
    setLockedPoint(point)
    clearPlannedRoute()
    void applyPointLabel('end', point)
  }

  const handleViaDrag = (viaId, point) => {
    if (routeGeoJson) return
    setViaStops((current) =>
      current.map((stop) =>
        stop.id === viaId
          ? { ...stop, point, input: mapSelectionLabel(point) }
          : stop,
      ),
    )
    setLockedPoint(point)
    clearPlannedRoute()
    void applyPointLabel('via', point, viaId)
  }

  // The ride view is dark: light system bar icons while riding.
  useEffect(() => {
    if (!window.__cywIntroDone) return
    setSystemBarsTone(rideRoute ? 'dark' : 'light')
  }, [rideRoute])

  // Android back: close the topmost overlay/panel; returns false when nothing is open.
  const backHandlerRef = useRef(() => false)
  useEffect(() => {
    backHandlerRef.current = () => {
      if (rideRoute) return false
      const close = [
        [legalDoc, () => setLegalDoc(null)],
        [pendingLocationAction, () => {
          setPendingLocationAction(null)
          pendingRideArgsRef.current = null
        }],
        [showAuthModal, () => setShowAuthModal(false)],
        [showSaveRouteModal, () => setShowSaveRouteModal(false)],
        [shareStatus, closeSharedRoute],
        [showGoogleMapsExportNotice, () => setShowGoogleMapsExportNotice(false)],
        [showOpenOnPhone, () => setShowOpenOnPhone(false)],
        [showProfileModal, () => setShowProfileModal(false)],
        [showOnboarding, () => setShowOnboarding(false)],
        [sidebarOpen, () => setSidebarOpen(false)],
        [USE_MOBILE_SHELL && mobileSheet === 'details', () => setMobileSheet('result')],
        [USE_MOBILE_SHELL && mobileSheet === 'result', () => setMobileSheet('plan')],
        [USE_MOBILE_SHELL && mobileSheet !== 'home', () => changeMobileSheet('home')],
        [!USE_MOBILE_SHELL && plannerPanel === 'savedDetail', () => setPlannerPanel('saved')],
        [!USE_MOBILE_SHELL && plannerPanel !== 'plan', () => setPlannerPanel('plan')],
        [view !== 'planner', () => setView('planner')],
      ].find(([open]) => Boolean(open))
      if (!close) return false
      close[1]()
      return true
    }
  })
  useEffect(() => {
    let remove = () => undefined
    let disposed = false
    registerBackButton(() => backHandlerRef.current()).then((cleanup) => {
      if (disposed) cleanup()
      else remove = cleanup
    })
    return () => {
      disposed = true
      remove()
    }
  }, [])

  const goToPlanner = () => {
    setView('planner')
    if (shouldShowPlannerOnboarding()) {
      setShowOnboarding(true)
    }
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const goToHome = () => {
    // Web: pełny landing. Android: start od razu w planerze (bez marketingu).
    if (isNativePlatform()) {
      setView('planner')
      window.scrollTo({ top: 0, behavior: 'smooth' })
      return
    }
    setView('landing')
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  if (rideRoute) {
    return (
      <ErrorBoundary
        where="ride"
        title="Nawigacja napotkała błąd"
        description="Jazda zapisuje się na tym urządzeniu. Możesz ją wznowić lub wysłać później w Profil → Prywatność → Jazdy na tym urządzeniu."
        actionLabel="Wróć do planera"
        onAction={() => {
          if (rideRoute.sessionId) dismissedRideDraftsRef.current.add(rideRoute.sessionId)
          exitRide()
        }}
      >
      <Suspense fallback={<ChunkFallback label="Ładowanie nawigacji..." className="fixed inset-0 z-[3000] bg-[#283618] text-orange-100" />}>
        <RideView
          key={rideSessionKey}
          feature={rideRoute.feature}
          routeName={rideRoute.name}
          mode={rideRoute.mode}
          routeId={rideRoute.routeId || null}
          avoidMainRoads={Boolean(rideRoute.avoidMainRoads)}
          preferAsphalt={Boolean(rideRoute.preferAsphalt)}
          rideStyle={rideRoute.rideStyle || DEFAULT_RIDE_STYLE}
          climbPreference={rideRoute.climbPreference || DEFAULT_CLIMB_PREFERENCE}
          sessionId={rideRoute.sessionId}
          ownerId={user?.id || null}
          resumeDraft={rideRoute.resumeDraft || null}
          onExit={(preserveSessionId) => {
            if (preserveSessionId) dismissedRideDraftsRef.current.add(preserveSessionId)
            exitRide()
          }}
          onRideComplete={handleRideComplete}
        />
      </Suspense>
      </ErrorBoundary>
    )
  }

  return (
    <div className="relative min-h-full w-full overflow-x-clip bg-vanilla text-ink">
      {view !== 'landing' && USE_MOBILE_SHELL ? (
        <Suspense fallback={<ChunkFallback label="Ładowanie planera..." className="fixed inset-0 bg-vanilla" />}>
          <MobilePlanner
            sheet={mobileSheet}
            setSheet={changeMobileSheet}
            p={{
              isAuthenticated,
              userEmail: user?.email,
              openAuth: () => setShowAuthModal(true),
              openProfile: () => setShowProfileModal(true),
              // The website has a home page to go back to; the app does not.
              onGoHome: isNativePlatform() ? null : goToHome,
              error,
              canRetryRoute,
              saveSuccessMessage,
              savingMessage,
              routeMode,
              handleRouteModeChange,
              startPoint,
              endPoint,
              startInput,
              endInput,
              viaStops,
              handlePointInputChange,
              handleViaInputChange,
              applyGeocodeResult,
              geocodeAddress,
              handleUseMyLocation,
              isLocating,
              handleAddViaStop,
              handleRemoveViaStop,
              handleReverseRoute,
              clearCurrentPlan,
              loopDistanceKm,
              setLoopDistanceKm,
              rideStyle,
              setRideStyle,
              climbPreference,
              setClimbPreference,
              preferAsphalt,
              setPreferAsphalt,
              avoidMainRoads,
              setAvoidMainRoads,
              handleRouteSubmit,
              handleLoopSubmit,
              isLoadingRoute,
              routeGeoJson,
              selectedRouteGeoJson,
              selectedFeature,
              selectedRouteIndex,
              handleSelectVariant,
              routeAlternatives,
              routeStats,
              selectedRouteSurfaces,
              routeDisplayKey,
              lockedPoint,
              userLocation,
              handleMapClick,
              handleStartDrag,
              handleEndDrag,
              handleViaDrag,
              handleStartRide,
              isPreparingRide,
              handleSaveRouteClick,
              isSavingRoute,
              handleExportToGpx,
              handleExportToGoogleMaps,
              loadedSavedRouteId,
              loadedSavedRouteName,
              handleLoadSavedRoute,
              handleRideSavedRoute,
              handleOpenSavedRouteOnPhone,
              savedRoutesRefreshKey,
            }}
          />
        </Suspense>
      ) : view === 'landing' ? (
        <Suspense fallback={<ChunkFallback label="Ładowanie strony..." className="min-h-[100svh]" />}>
          <LandingPage
            isSignedIn={isAuthenticated}
            onStartPlanning={goToPlanner}
            onGoHome={goToHome}
            onOpenAccount={() => (isAuthenticated ? setShowProfileModal(true) : setShowAuthModal(true))}
            onOpenPrivacy={() => setLegalDoc('privacy')}
            onOpenTerms={() => setLegalDoc('terms')}
          />
        </Suspense>
      ) : (
        <DesktopPlanner
          isAuthenticated={isAuthenticated}
          user={user}
          setShowProfileModal={setShowProfileModal}
          logout={logout}
          setShowAuthModal={setShowAuthModal}
          plannerSectionRef={plannerSectionRef}
          sidebarOpen={sidebarOpen}
          setSidebarOpen={setSidebarOpen}
          goToHome={goToHome}
          routeMode={routeMode}
          handleRouteModeChange={handleRouteModeChange}
          openSavedPanel={openSavedPanel}
          plannerPanel={plannerPanel}
          saveSuccessMessage={saveSuccessMessage}
          savingMessage={savingMessage}
          handleLoadSavedRoute={handleLoadSavedRoute}
          handleRideSavedRoute={handleRideSavedRoute}
          handleOpenSavedRouteOnPhone={handleOpenSavedRouteOnPhone}
          savedRoutesRefreshKey={savedRoutesRefreshKey}
          loadedSavedRouteId={loadedSavedRouteId}
          isPreparingRide={isPreparingRide}
          setPlannerPanel={setPlannerPanel}
          clearCurrentPlan={clearCurrentPlan}
          loadedSavedRouteName={loadedSavedRouteName}
          startPoint={startPoint}
          startInput={startInput}
          handlePointInputChange={handlePointInputChange}
          applyGeocodeResult={applyGeocodeResult}
          geocodeAddress={geocodeAddress}
          isSearchingStart={isSearchingStart}
          handleUseMyLocation={handleUseMyLocation}
          isLocating={isLocating}
          endPoint={endPoint}
          endInput={endInput}
          isSearchingEnd={isSearchingEnd}
          searchingViaId={searchingViaId}
          viaStops={viaStops}
          routeExtrasOpen={routeExtrasOpen}
          setRouteExtrasOpen={setRouteExtrasOpen}
          handleRemoveViaStop={handleRemoveViaStop}
          handleViaInputChange={handleViaInputChange}
          handleAddViaStop={handleAddViaStop}
          handleReverseRoute={handleReverseRoute}
          rideStyle={rideStyle}
          climbPreference={climbPreference}
          preferAsphalt={preferAsphalt}
          avoidMainRoads={avoidMainRoads}
          setRideStyle={setRideStyle}
          setClimbPreference={setClimbPreference}
          setPreferAsphalt={setPreferAsphalt}
          setAvoidMainRoads={setAvoidMainRoads}
          handleRouteSubmit={handleRouteSubmit}
          isLoadingRoute={isLoadingRoute}
          loopDistanceKm={loopDistanceKm}
          setLoopDistanceKm={setLoopDistanceKm}
          handleLoopSubmit={handleLoopSubmit}
          routeAlternatives={routeAlternatives}
          selectedRouteIndex={selectedRouteIndex}
          handleSelectVariant={handleSelectVariant}
          routeStats={routeStats}
          handleStartRide={handleStartRide}
          moreActionsOpen={moreActionsOpen}
          setMoreActionsOpen={setMoreActionsOpen}
          handleSaveRouteClick={handleSaveRouteClick}
          isSavingRoute={isSavingRoute}
          handleOpenOnPhone={handleOpenOnPhone}
          handleExportToGpx={handleExportToGpx}
          handleExportToGoogleMaps={handleExportToGoogleMaps}
          error={error}
          canRetryRoute={canRetryRoute}
          handleMapClick={handleMapClick}
          lockedPoint={lockedPoint}
          userLocation={userLocation}
          selectedRouteGeoJson={selectedRouteGeoJson}
          routeGeoJson={routeGeoJson}
          routeDisplayKey={routeDisplayKey}
          handleStartDrag={handleStartDrag}
          handleEndDrag={handleEndDrag}
          handleViaDrag={handleViaDrag}
          selectedFeature={selectedFeature}
          selectedRouteSurfaces={selectedRouteSurfaces}
          selectedRouteSteepness={selectedRouteSteepness}
          asphaltSharePercent={asphaltSharePercent}
        />
      )}

      <AppWindows
        showAuthModal={showAuthModal}
        passwordRecovery={passwordRecovery}
        setShowAuthModal={setShowAuthModal}
        showProfileModal={showProfileModal}
        setShowProfileModal={setShowProfileModal}
        setLegalDoc={setLegalDoc}
        openRideDraft={openRideDraft}
        setAvoidMainRoads={setAvoidMainRoads}
        setPreferAsphalt={setPreferAsphalt}
        setRideStyle={setRideStyle}
        setClimbPreference={setClimbPreference}
        setLoopDistanceKm={setLoopDistanceKm}
        showOnboarding={showOnboarding}
        setShowOnboarding={setShowOnboarding}
        legalDoc={legalDoc}
        showSaveRouteModal={showSaveRouteModal}
        loadedSavedRoute={loadedSavedRoute}
        isSavingRoute={isSavingRoute}
        saveError={error}
        shareStatus={shareStatus}
        closeSharedRoute={closeSharedRoute}
        retrySharedRoute={() => {
          setShareProblem(null)
          setShareAttempt((current) => current + 1)
        }}
        setShowSaveRouteModal={setShowSaveRouteModal}
        handleSaveRouteConfirm={handleSaveRouteConfirm}
        showGoogleMapsExportNotice={showGoogleMapsExportNotice}
        setShowGoogleMapsExportNotice={setShowGoogleMapsExportNotice}
        handleConfirmGoogleMapsExport={handleConfirmGoogleMapsExport}
        handleExportToGpx={handleExportToGpx}
        showOpenOnPhone={showOpenOnPhone}
        setShowOpenOnPhone={setShowOpenOnPhone}
        openOnPhoneTarget={openOnPhoneTarget}
        rideUrl={rideUrl}
        currentRouteName={currentRouteName}
      />

      {isPreparingRide && (
        <div className="fixed inset-0 z-[2500] flex items-center justify-center bg-ink/35" role="status">
          <div className="flex items-center gap-3 rounded-full bg-ink py-3 pl-4 pr-6 text-[15px] font-semibold text-vanilla shadow-[0_20px_50px_rgba(40,54,24,0.35)]">
            <span aria-hidden="true" className="h-5 w-5 animate-spin rounded-full border-[2.5px] border-white/25 border-t-burnt-orange [animation-duration:0.65s]" />
            Przygotowuję nawigację…
          </div>
        </div>
      )}

      <LocationPermissionGate
        open={Boolean(pendingLocationAction)}
        onCancel={() => {
          setPendingLocationAction(null)
          pendingRideArgsRef.current = null
        }}
        onReady={async () => {
          const action = pendingLocationAction
          setPendingLocationAction(null)
          if (action === 'locate') await applyMyLocation()
          if (action === 'ride') await executeStartRide()
        }}
      />
    </div>
  )
}

export default App
