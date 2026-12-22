import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { API_BASE, fetchApi } from './api'
import AuthModal from './AuthModal'
import { useAuth } from './useAuth'
import { downloadRouteAsGpx } from './exportToGpx'
import { buildGoogleMapsDirectionsUrl, openRouteInGoogleMaps } from './exportToGoogleMaps'
import SaveRouteModal from './SaveRouteModal'
import GoogleMapsExportNoticeModal from './GoogleMapsExportNoticeModal'
import OpenOnPhoneModal from './OpenOnPhoneModal'
import SavedRoutes from './SavedRoutes'
import { supabase } from './supabaseClient'
import Footer from './components/Footer'
import Navbar from './components/Navbar'
import AddressAutocomplete from './components/AddressAutocomplete'
import PlannerSidebar from './components/PlannerSidebar'
import ChunkFallback from './components/ChunkFallback'
import ErrorBoundary from './components/ErrorBoundary'
import RouteAlternativesCompare from './components/RouteAlternativesCompare'
import MapRouteDetailsBar from './components/MapRouteDetailsBar'
import LoopDistanceControl from './components/LoopDistanceControl'
import RoutePreferencesPanel from './components/RoutePreferencesPanel'
import CollapsibleSection from './components/CollapsibleSection'
import PlannerOnboarding from './components/PlannerOnboarding'
import { shouldShowPlannerOnboarding } from './lib/plannerOnboarding'
import ProfileModal from './components/ProfileModal'
import LegalPage from './components/LegalPage'
import { ensureNavigableFeature } from './lib/routeRefresh'
import { haversineMeters } from './lib/navigation'
import { getAppOrigin } from './lib/appOrigin'
import { isNativePlatform } from './lib/platform'
import { getCurrentPosition, hasLocationPermission } from './lib/location'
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
import { pushAddressHistory } from './lib/addressHistory'
import { isUuid } from './lib/shareLinks'
import { isNetworkError, NETWORK_ERROR_MESSAGE, toUserMessage } from './lib/userMessages'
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

const LandingPage = lazy(() => import('./components/LandingPage'))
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
const PlannerMap = lazy(() => import('./PlannerMap'))

let viaStopSequentialId = 0

// Middle of a route's bounding box, to re-frame the map once the route is gone.
function routeCenter(geojson) {
  let minLat = Infinity
  let maxLat = -Infinity
  let minLng = Infinity
  let maxLng = -Infinity
  const visit = (coords) => {
    if (!Array.isArray(coords)) return
    if (typeof coords[0] === 'number') {
      const [lng, lat] = coords
      if (Number.isFinite(lat) && Number.isFinite(lng)) {
        minLat = Math.min(minLat, lat)
        maxLat = Math.max(maxLat, lat)
        minLng = Math.min(minLng, lng)
        maxLng = Math.max(maxLng, lng)
      }
      return
    }
    coords.forEach(visit)
  }
  geojson?.features?.forEach((feature) => visit(feature?.geometry?.coordinates))
  if (!Number.isFinite(minLat)) return null
  return { lat: (minLat + maxLat) / 2, lng: (minLng + maxLng) / 2 }
}

function createViaStop(point = null, input = '') {
  viaStopSequentialId += 1
  const id =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `via-${viaStopSequentialId}`
  return { id, point, input }
}

function isMissingColumnError(message) {
  const text = String(message || '').toLowerCase()
  return (
    text.includes('is_public') ||
    text.includes('schema cache') ||
    (text.includes('column') && text.includes('does not exist'))
  )
}

function polishSaveError(message) {
  const text = String(message || '')
  if (isNetworkError({ message: text })) return NETWORK_ERROR_MESSAGE
  if (/check constraint/i.test(text)) {
    return 'Trasa przekracza limity zapisu (długość nazwy, tagi lub rozmiar trasy).'
  }
  if (/policy|permission|rls/i.test(text)) {
    return 'Brak uprawnień do zapisu trasy — uruchom supabase/schema.sql (polityki INSERT/SELECT).'
  }
  if (/is_public/i.test(text) || isMissingColumnError(text)) {
    return 'Schemat bazy jest nieaktualny — uruchom supabase/schema.sql w SQL Editor.'
  }
  if (/jwt|session|auth/i.test(text)) {
    return 'Sesja wygasła. Zaloguj się ponownie i spróbuj zapisać trasę.'
  }
  return text || 'Nie udało się zapisać trasy.'
}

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
  const routeRequestIdRef = useRef(0)
  const loopRequestIdRef = useRef(0)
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
  const [loadedSavedRouteId, setLoadedSavedRouteId] = useState(null)
  const [loadedSavedRouteName, setLoadedSavedRouteName] = useState('')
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
  const [routeDisplayKey, setRouteDisplayKey] = useState(0)
  const [isSavingRoute, setIsSavingRoute] = useState(false)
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

  const clearPlannedRoute = () => {
    setRouteGeoJson(null)
    setSelectedRouteIndex(0)
    setLoadedSavedRouteId(null)
    setLoadedSavedRouteName('')
    bumpRouteDisplay()
  }

  const requestRoute = async (waypoints) => {
    routeAbortRef.current?.abort()
    loopAbortRef.current?.abort()
    const controller = new AbortController()
    routeAbortRef.current = controller
    const requestId = ++routeRequestIdRef.current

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
      const primary = await fetchRoute(false)
      if (requestId !== routeRequestIdRef.current) return

      setLoadedSavedRouteId(null)
      setLoadedSavedRouteName('')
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
        if (requestId !== routeRequestIdRef.current) return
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
      if (requestId !== routeRequestIdRef.current) return
      setRouteGeoJson(null)
      setSelectedRouteIndex(0)
      setLoadedSavedRouteId(null)
      setLoadedSavedRouteName('')
      bumpRouteDisplay()
      setError(toUserMessage(requestError, 'Nie udało się wyznaczyć trasy.'))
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
    if (type === 'start') {
      setStartInput(label)
    } else if (type === 'end') {
      setEndInput(label)
    } else if (type === 'via' && viaId) {
      setViaStops((current) =>
        current.map((stop) =>
          stop.id === viaId ? { ...stop, input: label } : stop,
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
    setRouteGeoJson(null)
    setSelectedRouteIndex(0)
    setLockedPoint(null)
    setLoadedSavedRouteId(null)
    setLoadedSavedRouteName('')
    bumpRouteDisplay()
    setError('')
  }

  const clearCurrentPlan = () => {
    setStartPoint(null)
    setEndPoint(null)
    setStartInput('')
    setEndInput('')
    setViaStops([])
    setLockedPoint(null)
    setRouteGeoJson(null)
    setSelectedRouteIndex(0)
    setLoadedSavedRouteId(null)
    setLoadedSavedRouteName('')
    bumpRouteDisplay()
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

  const applyMyLocation = async () => {
    setIsLocating(true)
    setError('')
    try {
      const position = await getCurrentPosition({ timeout: 15000, maximumAge: 10000 })
      const point = {
        lat: position.coords.latitude,
        lng: position.coords.longitude,
      }
      setStartPoint(point)
      setStartInput('Moja lokalizacja')
      setLockedPoint(point)
      setUserLocation(point)
      if (routeMode === 'AtoB') {
        setEndPoint(null)
        setEndInput('')
        setViaStops([])
      }
      setRouteGeoJson(null)
      setSelectedRouteIndex(0)
      setLoadedSavedRouteId(null)
      setLoadedSavedRouteName('')
      bumpRouteDisplay()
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

    if (type === 'start') setIsSearchingStart(true)
    else if (type === 'end') setIsSearchingEnd(true)
    setError('')

    try {
      const response = await fetchApi(
        `${API_BASE}/api/geocode?address=${encodeURIComponent(address)}&limit=1`,
      )
      const data = await response.json()

      if (!response.ok) {
        throw new Error(data?.error || 'Geocode request failed.')
      }

      const firstResult = data?.results?.[0]
      if (!firstResult) {
        throw new Error('Nie znaleziono wyników dla podanego adresu.')
      }

      applyGeocodeResult(type, firstResult, viaId)
    } catch (requestError) {
      setError(toUserMessage(requestError, 'Nie udało się znaleźć adresu.'))
    } finally {
      if (type === 'start') setIsSearchingStart(false)
      else if (type === 'end') setIsSearchingEnd(false)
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

    loopAbortRef.current?.abort()
    routeAbortRef.current?.abort()
    const controller = new AbortController()
    loopAbortRef.current = controller
    const requestId = ++loopRequestIdRef.current

    setIsLoadingRoute(true)
    setError('')

    try {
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

      const data = await response.json()
      if (!response.ok) {
        throw new Error(data?.error || 'Loop generation request failed.')
      }
      if (requestId !== loopRequestIdRef.current) return

      setLoadedSavedRouteId(null)
      setRouteGeoJson(data)
      setSelectedRouteIndex(0)
      bumpRouteDisplay()
      trackEvent('route_ok', { mode: 'Loop', distance_km: loopDistanceKm })
      trackEvent('plan_complete', { mode: 'Loop' })
    } catch (requestError) {
      if (requestError?.name === 'AbortError') return
      if (requestId !== loopRequestIdRef.current) return
      setRouteGeoJson(null)
      setSelectedRouteIndex(0)
      setLoadedSavedRouteId(null)
      bumpRouteDisplay()
      setError(toUserMessage(requestError, 'Nie udało się wyznaczyć pętli.'))
      trackEvent('route_fail', { mode: 'Loop', message: requestError.message })
      captureException(requestError, { where: 'handleLoopSubmit' })
    } finally {
      if (requestId === loopRequestIdRef.current) {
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

  const handleSaveRouteConfirm = async (routeDraft, saveMode = 'insert') => {
    setIsSavingRoute(true)
    setError('')
    setSaveSuccessMessage('')

    const draft =
      typeof routeDraft === 'string'
        ? { name: routeDraft, tags: [], isFavorite: false }
        : routeDraft || { name: '', tags: [], isFavorite: false }

    try {
      const {
        data: { user: authUser },
        error: userError,
      } = await supabase.auth.getUser()

      if (userError || !authUser) {
        throw new Error('Sesja wygasła. Zaloguj się ponownie.')
      }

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

      if (shouldUpdate) {
        const { data: updated, error: saveError } = await supabase
          .from('saved_routes')
          .update(payload)
          .eq('id', loadedSavedRouteId)
          .eq('user_id', authUser.id)
          .select('id')
          .maybeSingle()

        if (saveError) {
          throw new Error(polishSaveError(saveError.message))
        }
        if (!updated?.id) {
          throw new Error(
            'Nie zaktualizowano trasy w bazie (brak uprawnień UPDATE albo rekord nie istnieje).',
          )
        }

        setLoadedSavedRouteId(updated.id)
        setLoadedSavedRouteName(payload.name)
        setRouteGeoJson(geojsonToSave)
        setSelectedRouteIndex(0)
        setSaveSuccessMessage(`Zaktualizowano trasę „${payload.name}”.`)
      } else {
        const { data: inserted, error: saveError } = await supabase
          .from('saved_routes')
          .insert({
            user_id: authUser.id,
            ...payload,
          })
          .select('id')
          .maybeSingle()

        if (saveError) {
          throw new Error(polishSaveError(saveError.message))
        }
        if (!inserted?.id) {
          throw new Error(
            'Zapis nie zwrócił ID trasy — sprawdź polityki INSERT/SELECT w supabase/schema.sql i czy jesteś zalogowany.',
          )
        }

        setLoadedSavedRouteId(inserted.id)
        setLoadedSavedRouteName(payload.name)
        setRouteGeoJson(geojsonToSave)
        setSelectedRouteIndex(0)
        setSaveSuccessMessage(`Zapisano trasę „${payload.name}”.`)
      }

      setSavedRoutesRefreshKey((current) => current + 1)
      setPlannerPanel('savedDetail')
      setShowSaveRouteModal(false)
    } catch (saveError) {
      setError(toUserMessage(saveError, 'Nie udało się zapisać trasy.'))
    } finally {
      setIsSavingRoute(false)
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

    setRouteGeoJson(null)
    setSelectedRouteIndex(0)
    setLoadedSavedRouteId(null)
    bumpRouteDisplay()

    setRouteMode(savedRoute.mode)
    setSaveSuccessMessage('')
    setError('')
    setIsLoadingRoute(false)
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

    setLoadedSavedRouteId(savedRoute.id)
    setLoadedSavedRouteName(savedRoute.name || '')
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
      const { feature: navigableFeature, refreshed } = await ensureNavigableFeature({
        feature: args.feature,
        mode: args.mode,
        distanceKm: args.distanceKm,
        ...routePreferencePayload,
      })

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
        prepareError.message ||
          'Nie udało się przygotować nawigacji. Spróbuj ponownie wyznaczyć trasę w planerze.',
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

    try {
      let routeId = loadedSavedRouteId
      let routeName = currentRouteName

      if (!routeId) {
        const {
          data: { user: authUser },
          error: userError,
        } = await supabase.auth.getUser()
        if (userError || !authUser) {
          throw new Error('Sesja wygasła. Zaloguj się ponownie.')
        }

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

        const { data: inserted, error: saveError } = await supabase
          .from('saved_routes')
          .insert({
            user_id: authUser.id,
            name: autoName,
            mode: routeMode,
            geojson: geojsonToSave,
            distance_km: summary
              ? Math.round((summary.distanceMeters / 1000) * 100) / 100
              : null,
            duration_seconds: summary
              ? Math.round(summary.durationSeconds)
              : null,
          })
          .select('id, name')
          .maybeSingle()

        if (saveError) {
          throw new Error(polishSaveError(saveError.message))
        } else if (!inserted?.id) {
          throw new Error('Nie udało się przygotować linku na telefon.')
        } else {
          routeId = inserted.id
          routeName = inserted.name
        }

        setLoadedSavedRouteId(routeId)
        setLoadedSavedRouteName(routeName)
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
    }
  }

  // Akcje "Jedź" / "Otwórz na telefonie" bezpośrednio z listy zapisanych tras.
  const handleRideSavedRoute = async (savedRoute) => {
    const feature = savedRoute?.geojson?.features?.[0]
    if (!feature) {
      setError('Zapisana trasa nie zawiera danych do nawigacji.')
      return
    }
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

      if (!isUuid(pendingShareId)) {
        setError('Link udostępniania jest nieprawidłowy.')
        setPendingShareId(null)
        window.history.replaceState({}, '', window.location.pathname)
        return
      }

      const { data, error: fetchError } = await supabase
        .rpc('get_shared_route', { p_share_token: pendingShareId })
        .maybeSingle()

      if (cancelled) return

      if (fetchError || !data) {
        setError(
          'Nie udało się wczytać udostępnionej trasy. Link może być nieaktualny lub został unieważniony.',
        )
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
      setLoadedSavedRouteId(null)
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
  }, [pendingShareId])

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

  const accountBar = (
    <div className="soft-panel rounded-xl border border-sand bg-[#FFF4D6] px-3 py-2 text-sm">
      {isAuthenticated ? (
        <div className="flex items-center justify-between gap-2">
          <p className="min-w-0 truncate text-xs text-stone-700" title={user?.email}>
            <span className="font-medium text-[#FC6C26]">Konto:</span> {user?.email}
          </p>
          <div className="flex shrink-0 gap-1.5">
            <button
              type="button"
              onClick={() => setShowProfileModal(true)}
              className="rounded-lg border border-sand px-2.5 py-1.5 text-[11px] font-semibold text-stone-800"
            >
              Profil
            </button>
            <button
              type="button"
              onClick={logout}
              className="rounded-lg border border-sand px-2.5 py-1.5 text-[11px] font-semibold text-stone-800"
            >
              Wyloguj
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setShowAuthModal(true)}
          className="w-full rounded-lg bg-ink px-3 py-2.5 text-xs font-semibold text-white"
        >
          Zaloguj się
        </button>
      )}
    </div>
  )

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
      <Suspense fallback={<ChunkFallback label="Ładowanie nawigacji..." className="fixed inset-0 z-[3000] bg-[#2c1e16] text-orange-100" />}>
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
      {view === 'landing' && (
        <Navbar
          view={view}
          onGoHome={goToHome}
          onStartPlanning={goToPlanner}
          onOpenAuth={() => setShowAuthModal(true)}
          onOpenProfile={() => setShowProfileModal(true)}
          onLogout={logout}
          isAuthenticated={isAuthenticated}
          userEmail={user?.email}
        />
      )}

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
              saveSuccessMessage,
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
              setSelectedRouteIndex,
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
        <>
          <Suspense fallback={<ChunkFallback label="Ładowanie strony..." className="min-h-[100svh]" />}>
            <LandingPage
              onStartPlanning={goToPlanner}
              variant={isNativePlatform() ? 'compact' : 'full'}
            />
          </Suspense>
          <Footer
            onStartPlanning={goToPlanner}
            onGoHome={goToHome}
            onOpenPrivacy={() => setLegalDoc('privacy')}
            onOpenTerms={() => setLegalDoc('terms')}
          />
        </>
      ) : (
        <section
          ref={plannerSectionRef}
          className="relative z-10 px-0 pb-[var(--safe-area-inset-bottom,env(safe-area-inset-bottom))] pt-0 md:px-5 md:pb-5 md:pt-4"
        >
          <div className="mx-auto flex max-w-[1600px] flex-col overflow-x-hidden border-0 bg-[#FFF4D6] text-stone-800 md:h-[calc(100dvh-2.25rem)] md:min-h-[640px] md:flex-row md:overflow-hidden md:rounded-[1.5rem] md:border md:border-sand/90 md:shadow-[0_20px_55px_-34px_rgba(74,43,32,0.48)]">
            <PlannerSidebar
              open={sidebarOpen}
              setOpen={setSidebarOpen}
              onGoHome={goToHome}
              onOpenAuth={() => setShowAuthModal(true)}
              onLogout={logout}
              isAuthenticated={isAuthenticated}
              userEmail={user?.email}
              routeMode={routeMode}
              onRouteModeChange={handleRouteModeChange}
              onOpenSaved={openSavedPanel}
              plannerPanel={plannerPanel}
            />

            <div className="flex min-h-0 min-w-0 flex-1 flex-col md:flex-row">
      <aside className="order-2 flex w-full flex-col border-r border-sand bg-[linear-gradient(180deg,#F8EBCF_0%,#F2DFC0_100%)] shadow-[0_12px_44px_rgba(95,74,53,0.12)] md:order-1 md:h-full md:min-h-0 md:w-[26rem] md:shrink-0">
        <div className="shrink-0 space-y-3 border-b border-sand/80 bg-white/20 p-4 pb-3 backdrop-blur-sm md:space-y-4 md:p-6 md:pb-4">
          <div>
            <p className="inline-flex items-center gap-2 rounded-full border border-[#E08A50]/45 bg-[#FFF8E8]/80 px-2.5 py-1 text-[11px] font-bold uppercase tracking-[0.14em] text-orange-900">
              <span className="h-1.5 w-1.5 rounded-full bg-[#FC6C26]" />
              {plannerPanel === 'saved' || plannerPanel === 'savedDetail'
                ? 'Biblioteka tras'
                : routeMode === 'AtoB'
                  ? 'A → B'
                  : 'Pętla'}
            </p>
            <h1 className="mt-2 font-serif text-xl font-semibold tracking-tight text-[#4a3226] md:text-2xl">
              {plannerPanel === 'saved'
                ? 'Zapisane trasy'
                : plannerPanel === 'savedDetail'
                  ? 'Szczegóły trasy'
                  : 'Planer'}
            </h1>
            <p className="mt-1 hidden text-[15px] leading-6 text-stone-800 md:block">
              {plannerPanel === 'saved'
                ? 'Wybierz trasę z listy, aby zobaczyć ją na mapie i zarządzać nią.'
                : plannerPanel === 'savedDetail'
                  ? 'Jedź, udostępnij albo wróć do listy. Szczegóły trasy są pod mapą.'
                  : 'Ustaw punkty, wyznacz trasę i zapisz ją na koncie.'}
            </p>
          </div>

          <div className="md:hidden">{accountBar}</div>

          {saveSuccessMessage && (
            <p className="rounded-lg border border-orange-200 bg-orange-50 px-3 py-2 text-xs font-medium text-orange-900">
              {saveSuccessMessage}
            </p>
          )}
        </div>

        <div className="min-h-0 p-5 pt-4 md:flex-1 md:overflow-y-auto md:p-6 md:pt-4">
          {(plannerPanel === 'saved' || (plannerPanel === 'savedDetail' && isAuthenticated)) && (
            <SavedRoutes
              onLoadRoute={handleLoadSavedRoute}
              onRideRoute={handleRideSavedRoute}
              onOpenOnPhone={handleOpenSavedRouteOnPhone}
              refreshKey={savedRoutesRefreshKey}
              activeRouteId={loadedSavedRouteId}
              isPreparingRide={isPreparingRide}
              detailMode={plannerPanel === 'savedDetail'}
              onBackToList={() => setPlannerPanel('saved')}
              onRouteRemoved={(routeId) => {
                if (loadedSavedRouteId === routeId) {
                  clearCurrentPlan()
                  setPlannerPanel('saved')
                }
              }}
            />
          )}

          {plannerPanel === 'savedDetail' && !isAuthenticated && (
            <div className="soft-panel rounded-xl border border-[#E08A50] bg-orange-50 p-4 text-sm text-stone-800">
              <p className="text-xs font-semibold uppercase tracking-wide text-orange-800">
                Udostępniona trasa
              </p>
              <p className="mt-2 text-lg font-semibold text-[#FC6C26]">
                {loadedSavedRouteName || 'Trasa'}
              </p>
              <p className="mt-2 text-xs leading-5 text-stone-700">
                Szczegóły (dystans, czas, profil) są pod mapą. Zaloguj się, aby zapisywać własne trasy.
              </p>
              <button
                type="button"
                onClick={() => setShowAuthModal(true)}
                className="soft-button mt-3 w-full rounded-xl bg-ink px-4 py-2.5 text-sm font-semibold text-white"
              >
                Zaloguj się
              </button>
            </div>
          )}

          {plannerPanel === 'plan' && (
          <div className="space-y-5">
            {routeMode === 'AtoB' ? (
              <>
                <div className="space-y-4">
                  <div>
                    <label
                      htmlFor="start-point-input"
                      className="mb-1.5 block text-[15px] font-bold text-[#4a3226]"
                    >
                      Skąd
                      {startPoint ? (
                        <span className="ml-2 align-middle text-xs font-semibold text-[#FC6C26]">
                          • ustawiony
                        </span>
                      ) : null}
                    </label>
                    <div className="flex gap-2">
                      <AddressAutocomplete
                        id="start-point-input"
                        value={startInput}
                        onChange={(nextValue) => handlePointInputChange('start', nextValue)}
                        onSelect={(result) => applyGeocodeResult('start', result)}
                        onSubmit={() => geocodeAddress('start')}
                        placeholder="Adres lub miejsce startu"
                      />
                      <button
                        type="button"
                        onClick={() => geocodeAddress('start')}
                        disabled={isSearchingStart}
                        className="soft-button shrink-0 rounded-xl bg-ink px-4 py-3 text-sm font-bold text-white transition hover:bg-ink-muted disabled:bg-sand"
                      >
                        {isSearchingStart ? '...' : 'Szukaj'}
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={handleUseMyLocation}
                      disabled={isLocating}
                      className="mt-2 text-sm font-semibold text-[#E05518] underline-offset-2 hover:underline disabled:opacity-60"
                    >
                      {isLocating ? 'Pobieranie lokalizacji…' : 'Użyj mojej lokalizacji'}
                    </button>
                  </div>

                  <div>
                    <label
                      htmlFor="end-point-input"
                      className="mb-1.5 block text-[15px] font-bold text-[#4a3226]"
                    >
                      Dokąd
                      {endPoint ? (
                        <span className="ml-2 align-middle text-xs font-semibold text-[#FC6C26]">
                          • ustawiony
                        </span>
                      ) : null}
                    </label>
                    <div className="flex gap-2">
                      <AddressAutocomplete
                        id="end-point-input"
                        value={endInput}
                        onChange={(nextValue) => handlePointInputChange('end', nextValue)}
                        onSelect={(result) => applyGeocodeResult('end', result)}
                        onSubmit={() => geocodeAddress('end')}
                        placeholder="Adres lub miejsce docelowe"
                      />
                      <button
                        type="button"
                        onClick={() => geocodeAddress('end')}
                        disabled={isSearchingEnd}
                        className="soft-button shrink-0 rounded-xl bg-ink px-4 py-3 text-sm font-bold text-white transition hover:bg-ink-muted disabled:bg-sand"
                      >
                        {isSearchingEnd ? '...' : 'Szukaj'}
                      </button>
                    </div>
                  </div>
                </div>

                <CollapsibleSection
                  title="Więcej opcji"
                  summary={
                    viaStops.length > 0
                      ? `Punkty pośrednie: ${viaStops.length}`
                      : 'Punkty pośrednie, odwrócenie trasy'
                  }
                  open={routeExtrasOpen}
                  onOpenChange={setRouteExtrasOpen}
                >
                  {viaStops.map((stop, index) => (
                    <div key={stop.id}>
                      <label
                        htmlFor={`via-point-input-${stop.id}`}
                        className="mb-1 flex items-center justify-between gap-2 text-sm font-semibold text-stone-700"
                      >
                        <span>
                          Punkt pośredni {index + 1}
                          {stop.point ? (
                            <span className="ml-2 text-xs font-semibold text-[#FC6C26]">• OK</span>
                          ) : null}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleRemoveViaStop(stop.id)}
                          className="text-xs font-semibold text-rose-700 hover:underline"
                        >
                          Usuń
                        </button>
                      </label>
                      <div className="flex gap-2">
                        <AddressAutocomplete
                          id={`via-point-input-${stop.id}`}
                          value={stop.input}
                          onChange={(nextValue) => handleViaInputChange(stop.id, nextValue)}
                          onSelect={(result) => applyGeocodeResult('via', result, stop.id)}
                          onSubmit={() => geocodeAddress('via', stop.id)}
                          placeholder="Adres punktu pośredniego"
                        />
                        <button
                          type="button"
                          onClick={() => geocodeAddress('via', stop.id)}
                          className="soft-button shrink-0 rounded-xl bg-ink px-3.5 py-2.5 text-sm font-semibold text-white"
                        >
                          Szukaj
                        </button>
                      </div>
                    </div>
                  ))}

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={handleAddViaStop}
                      disabled={viaStops.length >= 5}
                      className="rounded-lg px-2 py-1.5 text-sm font-semibold text-[#E05518] underline-offset-2 hover:underline disabled:opacity-40"
                    >
                      + Punkt pośredni
                    </button>
                    <button
                      type="button"
                      onClick={handleReverseRoute}
                      disabled={!startPoint && !endPoint}
                      className="rounded-lg px-2 py-1.5 text-sm font-semibold text-stone-600 underline-offset-2 hover:underline disabled:opacity-40"
                    >
                      Odwróć trasę
                    </button>
                  </div>
                </CollapsibleSection>

                <RoutePreferencesPanel
                  rideStyle={rideStyle}
                  climbPreference={climbPreference}
                  preferAsphalt={preferAsphalt}
                  avoidMainRoads={avoidMainRoads}
                  onRideStyleChange={setRideStyle}
                  onClimbPreferenceChange={setClimbPreference}
                  onPreferAsphaltChange={setPreferAsphalt}
                  onAvoidMainRoadsChange={setAvoidMainRoads}
                />

                <div className="space-y-2 pt-1">
                  <button
                    type="button"
                    onClick={handleRouteSubmit}
                    disabled={!startPoint || !endPoint || isLoadingRoute}
                    className="soft-button w-full rounded-full bg-ink px-4 py-3.5 text-base font-bold text-white shadow-[0_12px_26px_-14px_rgba(42,26,18,0.7)] transition hover:bg-ink-muted disabled:cursor-not-allowed disabled:bg-sand disabled:shadow-none"
                  >
                    {isLoadingRoute ? (
                      <>
                        <span aria-hidden="true" className="mr-2 inline-block h-4 w-4 animate-spin rounded-full border-2 border-white/30 border-t-white align-[-2px] [animation-duration:0.65s]" />
                        Wyznaczanie…
                      </>
                    ) : (
                      'Wyznacz trasę'
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={clearCurrentPlan}
                    className="w-full py-1.5 text-sm font-semibold text-stone-500 underline-offset-2 hover:text-stone-700 hover:underline"
                  >
                    Wyczyść
                  </button>
                </div>
              </>
            ) : (
              <>
                <div>
                  <label
                    htmlFor="loop-start-point-input"
                    className="mb-1.5 block text-[15px] font-bold text-[#4a3226]"
                  >
                    Start pętli
                    {startPoint ? (
                      <span className="ml-2 align-middle text-xs font-semibold text-[#FC6C26]">
                        • ustawiony
                      </span>
                    ) : null}
                  </label>
                  <div className="flex gap-2">
                    <AddressAutocomplete
                      id="loop-start-point-input"
                      value={startInput}
                      onChange={(nextValue) => handlePointInputChange('start', nextValue)}
                      onSelect={(result) => applyGeocodeResult('start', result)}
                      onSubmit={() => geocodeAddress('start')}
                      placeholder="Adres lub miejsce startu"
                    />
                    <button
                      type="button"
                      onClick={() => geocodeAddress('start')}
                      disabled={isSearchingStart}
                      className="soft-button shrink-0 rounded-xl bg-ink px-4 py-3 text-sm font-bold text-white transition hover:bg-ink-muted disabled:bg-sand"
                    >
                      {isSearchingStart ? '...' : 'Szukaj'}
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={handleUseMyLocation}
                    disabled={isLocating}
                    className="mt-2 text-sm font-semibold text-[#E05518] underline-offset-2 hover:underline disabled:opacity-60"
                  >
                    {isLocating ? 'Pobieranie lokalizacji…' : 'Użyj mojej lokalizacji'}
                  </button>
                </div>

                <LoopDistanceControl value={loopDistanceKm} onChange={setLoopDistanceKm} />

                <RoutePreferencesPanel
                  rideStyle={rideStyle}
                  climbPreference={climbPreference}
                  preferAsphalt={preferAsphalt}
                  avoidMainRoads={avoidMainRoads}
                  onRideStyleChange={setRideStyle}
                  onClimbPreferenceChange={setClimbPreference}
                  onPreferAsphaltChange={setPreferAsphalt}
                  onAvoidMainRoadsChange={setAvoidMainRoads}
                />

                <div className="space-y-2 pt-1">
                  <button
                    type="button"
                    onClick={handleLoopSubmit}
                    disabled={!startPoint || isLoadingRoute}
                    className="soft-button w-full rounded-full bg-ink px-4 py-3.5 text-base font-bold text-white shadow-[0_12px_26px_-14px_rgba(42,26,18,0.7)] transition hover:bg-ink-muted disabled:cursor-not-allowed disabled:bg-sand disabled:shadow-none"
                  >
                    {isLoadingRoute ? (
                      <>
                        <span aria-hidden="true" className="mr-2 inline-block h-4 w-4 animate-spin rounded-full border-2 border-white/30 border-t-white align-[-2px] [animation-duration:0.65s]" />
                        Generowanie…
                      </>
                    ) : (
                      'Wygeneruj pętlę'
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={clearCurrentPlan}
                    className="w-full py-1.5 text-sm font-semibold text-stone-500 underline-offset-2 hover:text-stone-700 hover:underline"
                  >
                    Wyczyść
                  </button>
                </div>
              </>
            )}

            {routeAlternatives.length > 1 && (
              <RouteAlternativesCompare
                alternatives={routeAlternatives}
                selectedIndex={selectedRouteIndex}
                onSelect={setSelectedRouteIndex}
              />
            )}

            {routeStats && (
              <div className="space-y-3 border-t border-sand/50 pt-4">
                <button
                  type="button"
                  onClick={handleStartRide}
                  disabled={isPreparingRide}
                  className="soft-button w-full rounded-full bg-burnt-orange px-4 py-3.5 text-base font-bold text-ink shadow-[0_10px_24px_-14px_rgba(224,85,24,0.85)] transition hover:bg-[#FF8445] disabled:opacity-60"
                >
                  {isPreparingRide ? 'Przygotowywanie…' : 'Nawiguj'}
                </button>

                <CollapsibleSection
                  title="Więcej akcji"
                  summary="Zapis, GPX, telefon, Google Maps"
                  open={moreActionsOpen}
                  onOpenChange={setMoreActionsOpen}
                >
                  <button
                    type="button"
                    onClick={handleSaveRouteClick}
                    disabled={isSavingRoute}
                    className="w-full rounded-xl border border-sand bg-cream px-4 py-2.5 text-sm font-semibold text-[#4a3226] disabled:opacity-60"
                  >
                    {isSavingRoute
                      ? 'Zapisywanie...'
                      : isAuthenticated
                        ? 'Zapisz trasę'
                        : 'Zapisz trasę (wymaga konta)'}
                  </button>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={handleOpenOnPhone}
                      className="rounded-xl border border-sand bg-cream px-3 py-2.5 text-sm font-semibold text-[#4a3226]"
                    >
                      Na telefon
                    </button>
                    <button
                      type="button"
                      onClick={handleExportToGpx}
                      className="rounded-xl border border-sand bg-cream px-3 py-2.5 text-sm font-semibold text-[#4a3226]"
                    >
                      GPX
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={handleExportToGoogleMaps}
                    className="text-left text-xs font-semibold text-stone-500 underline-offset-2 hover:text-[#E05518] hover:underline"
                  >
                    Otwórz w Google Maps (przybliżone)
                  </button>
                </CollapsibleSection>
              </div>
            )}
          </div>
          )}
        </div>

        {plannerPanel === 'plan' && (
        <div className="shrink-0 px-4 pb-3 pt-0 md:px-6 md:pb-4">
          {(isLoadingRoute || error || (!startPoint && !endPoint)) && (
            <div className="px-0.5 text-sm text-stone-600">
              {isLoadingRoute && <p className="font-medium text-[#4a3226]">Wyznaczanie trasy…</p>}
              {!isLoadingRoute && !startPoint && routeMode === 'AtoB' && (
                <p>Uzupełnij skąd i dokąd — albo zaznacz na mapie.</p>
              )}
              {!isLoadingRoute && startPoint && !endPoint && routeMode === 'AtoB' && (
                <p>Pozostał punkt docelowy.</p>
              )}
              {!isLoadingRoute && routeMode === 'Loop' && !startPoint && (
                <p>Ustaw start pętli i dystans.</p>
              )}
              {error && <p className="mt-1 font-medium text-rose-700">{error}</p>}
            </div>
          )}
          {!isLoadingRoute && !error && startPoint && endPoint && routeMode === 'AtoB' && (
            <p className="px-0.5 text-xs text-stone-500">Gotowe do wyznaczenia trasy.</p>
          )}
          {!isLoadingRoute && !error && routeMode === 'Loop' && startPoint && (
            <p className="px-0.5 text-xs text-stone-500">Gotowe do wygenerowania pętli.</p>
          )}
        </div>
        )}
        {(plannerPanel === 'saved' || plannerPanel === 'savedDetail') && error && (
          <div className="shrink-0 p-6 pt-0">
            <p className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700">
              {error}
            </p>
          </div>
        )}
      </aside>

      <div className="relative order-1 flex w-full shrink-0 flex-col md:order-2 md:h-full md:min-h-0 md:w-auto md:flex-1 md:shrink">
        <div className="relative m-2 h-[46vh] min-h-[280px] overflow-hidden rounded-xl border border-sand bg-[#FFF4D6] md:m-0 md:h-auto md:min-h-0 md:flex-1 md:rounded-none md:border-0 md:border-l md:border-sand">
          <Suspense
            fallback={
              <ChunkFallback label="Ładowanie mapy..." className="h-full min-h-[240px] bg-[#FFF4D6]" />
            }
          >
            <PlannerMap
              onMapClick={handleMapClick}
              lockedPoint={lockedPoint}
              userLocation={userLocation}
              selectedRouteGeoJson={selectedRouteGeoJson}
              startPoint={startPoint}
              endPoint={endPoint}
              viaStops={viaStops}
              routeMode={routeMode}
              routeGeoJson={routeGeoJson}
              routeDisplayKey={routeDisplayKey}
              selectedRouteIndex={selectedRouteIndex}
              onStartDrag={handleStartDrag}
              onEndDrag={handleEndDrag}
              onViaDrag={handleViaDrag}
              allowPointSelection={!routeGeoJson}
            />
          </Suspense>
        </div>
        <MapRouteDetailsBar
          routeStats={routeStats}
          selectedFeature={selectedFeature}
          selectedRouteGeoJson={selectedRouteGeoJson}
          routeDisplayKey={routeDisplayKey}
          surfaces={selectedRouteSurfaces}
          steepness={selectedRouteSteepness}
          preferAsphalt={preferAsphalt}
          asphaltSharePercent={asphaltSharePercent}
        />
      </div>
            </div>
          </div>
        </section>
      )}

      <AuthModal
        isOpen={showAuthModal || passwordRecovery}
        onClose={() => setShowAuthModal(false)}
      />
      <ProfileModal
        isOpen={showProfileModal}
        onClose={() => setShowProfileModal(false)}
        onOpenPrivacy={() => setLegalDoc('privacy')}
        onOpenTerms={() => setLegalDoc('terms')}
        onOpenRideDraft={(draft) => {
          setShowProfileModal(false)
          openRideDraft(draft)
          trackEvent('ride_draft_opened', { status: draft.status || 'active' })
        }}
        onApplied={(profile) => {
          if (typeof profile.prefer_avoid_main_roads === 'boolean') {
            setAvoidMainRoads(profile.prefer_avoid_main_roads)
          }
          if (typeof profile.prefer_asphalt === 'boolean' || profile.surface_preference === 'asphalt') {
            setPreferAsphalt(Boolean(profile.prefer_asphalt) || profile.surface_preference === 'asphalt')
          }
          if (typeof profile.ride_style === 'string') {
            setRideStyle(profile.ride_style)
          }
          if (typeof profile.climb_preference === 'string') {
            setClimbPreference(profile.climb_preference)
          }
          if (Number.isFinite(profile.default_loop_distance_km)) {
            setLoopDistanceKm(profile.default_loop_distance_km)
          }
        }}
      />
      <PlannerOnboarding
        key={showOnboarding ? 'onboarding-open' : 'onboarding-closed'}
        isOpen={showOnboarding}
        onClose={() => setShowOnboarding(false)}
      />
      {legalDoc && (
        <LegalPage type={legalDoc} onClose={() => setLegalDoc(null)} />
      )}
      <SaveRouteModal
        key={showSaveRouteModal ? 'save-open' : 'save-closed'}
        isOpen={showSaveRouteModal}
        defaultName={
          loadedSavedRouteName ||
          `Trasa ${new Date().toLocaleDateString('pl-PL')}`
        }
        canOverwrite={Boolean(loadedSavedRouteId)}
        isSaving={isSavingRoute}
        onClose={() => setShowSaveRouteModal(false)}
        onSave={handleSaveRouteConfirm}
      />
      <GoogleMapsExportNoticeModal
        isOpen={showGoogleMapsExportNotice}
        onClose={() => setShowGoogleMapsExportNotice(false)}
        onConfirm={handleConfirmGoogleMapsExport}
        onDownloadGpx={handleExportToGpx}
      />
      <OpenOnPhoneModal
        isOpen={showOpenOnPhone}
        onClose={() => setShowOpenOnPhone(false)}
        rideUrl={openOnPhoneTarget?.rideUrl ?? rideUrl}
        routeName={openOnPhoneTarget?.routeName ?? currentRouteName}
      />

      {isPreparingRide && (
        <div className="fixed inset-0 z-[2500] flex items-center justify-center bg-ink/35" role="status">
          <div className="flex items-center gap-3 rounded-full bg-ink py-3 pl-4 pr-6 text-[15px] font-semibold text-white shadow-[0_20px_50px_rgba(42,26,18,0.35)]">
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
