import { useEffect, useMemo, useRef, useState } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { AttributionControl, CircleMarker, GeoJSON, MapContainer, Marker, TileLayer, useMap, useMapEvents } from 'react-leaflet'
import { createViaMarkerIcon, plannerEndMarkerIcon, plannerMarkerIcon } from './lib/leafletIcons'
import { getMapTileLayer } from './lib/mapTiles'
import './lib/leafletUnload'
import { getLineCoordinates } from './lib/routeStats'
import { Notice } from './components/ui/controls'

const TILES_TIMEOUT_MS = 10_000

// The transparent fill tells the edge apart from the route line itself (fill="none").
const ROUTE_EDGE = { color: '#fffdf1', weight: 10, opacity: 0.9, fill: true, fillOpacity: 0 }
const OTHER_ROUTE = { color: '#7d8a94', weight: 4, opacity: 0.7, fill: false }

// Saved routes can keep a simplified line in `geometry`, which cuts corners, and the full one
// in properties. The map draws the full one; the route itself stays as it was saved.
function withFullLine(feature) {
  if (!feature?.properties?.cyw_full_coordinates) return feature
  return { ...feature, geometry: { type: 'LineString', coordinates: getLineCoordinates(feature) } }
}

// Background tiles that report when none of them arrive (error or silence).
function MapTiles({ layerRef, onFailedChange, onReady }) {
  const { attribution, url, maxZoom } = getMapTileLayer()
  const timerRef = useRef(0)
  const loadedRef = useRef(false)

  useEffect(() => {
    const retry = () => layerRef.current?.redraw()
    window.addEventListener('online', retry)
    return () => {
      window.removeEventListener('online', retry)
      window.clearTimeout(timerRef.current)
    }
  }, [layerRef])

  const eventHandlers = useMemo(
    () => ({
      loading: () => {
        loadedRef.current = false
        window.clearTimeout(timerRef.current)
        timerRef.current = window.setTimeout(() => onFailedChange(true), TILES_TIMEOUT_MS)
      },
      tileload: () => {
        loadedRef.current = true
        window.clearTimeout(timerRef.current)
        onFailedChange(false)
      },
      load: () => {
        window.clearTimeout(timerRef.current)
        if (loadedRef.current) onReady?.()
        else onFailedChange(true)
      },
    }),
    [onFailedChange, onReady]
  )

  return (
    <TileLayer ref={layerRef} attribution={attribution} url={url} maxZoom={maxZoom} eventHandlers={eventHandlers} />
  )
}

// A newly computed route draws itself along its length (after the map has
// finished framing it, so the measured length matches what is on screen).
const ROUTE_DRAW_DELAY_MS = 380
function drawRouteIn(event) {
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
  event.target.eachLayer((layer) => {
    const path = layer.getElement?.()
    if (!path?.animate || !path.getTotalLength) return
    path.style.opacity = '0'
    window.setTimeout(() => {
      path.style.opacity = ''
      const length = path.getTotalLength()
      path.animate(
        [
          { strokeDasharray: `${length} ${length}`, strokeDashoffset: length },
          { strokeDasharray: `${length} ${length}`, strokeDashoffset: 0 },
        ],
        { duration: 900, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' },
      )
    }, ROUTE_DRAW_DELAY_MS)
  })
}

function MapClickHandler({ onMapClick, enabled }) {
  useMapEvents({
    click: (event) => {
      if (!enabled) return
      onMapClick(event.latlng)
    },
  })
  return null
}

function MapInteractionController({ interactive }) {
  const map = useMap()

  useEffect(() => {
    if (interactive) {
      map.dragging.enable()
      map.touchZoom.enable()
      map.doubleClickZoom.enable()
      map.scrollWheelZoom.enable()
      map.boxZoom.enable()
      map.keyboard.enable()
    } else {
      map.dragging.disable()
      map.touchZoom.disable()
      map.doubleClickZoom.disable()
      map.scrollWheelZoom.disable()
      map.boxZoom.disable()
      map.keyboard.disable()
    }
  }, [interactive, map])

  return null
}

const ROUTE_FIT_SETTLE_MS = 90

function RouteFitBounds({ route, fitPadding }) {
  const map = useMap()
  const top = fitPadding?.top ?? 36
  const bottom = fitPadding?.bottom ?? 36
  // Set when the user touches the framed route: their view is not ours to change.
  const touchedRef = useRef(false)

  useEffect(() => {
    const container = map.getContainer()
    const touch = () => { touchedRef.current = true }
    const events = ['pointerdown', 'wheel', 'keydown']
    events.forEach((name) => container.addEventListener(name, touch, { passive: true }))
    return () => events.forEach((name) => container.removeEventListener(name, touch))
  }, [map])

  useEffect(() => {
    if (!route) return undefined

    const bounds = L.geoJSON(route).getBounds()
    if (!bounds.isValid()) return undefined

    // Keep the route clear of floating UI (mobile: top bar and bottom sheet).
    // Leaflet drops a fit requested while a zoom animation runs, and the sheet
    // changes height right after a route arrives (planning → result card): wait
    // for both to settle so the last, correct padding wins.
    let timer = 0
    let framed = false
    const fit = () => {
      if (framed && touchedRef.current) return
      if (map._animatingZoom) {
        map.once('zoomend', fit)
        return
      }
      framed = true
      touchedRef.current = false
      map.fitBounds(bounds, { paddingTopLeft: [36, top], paddingBottomRight: [36, bottom] })
    }
    const schedule = () => {
      window.clearTimeout(timer)
      timer = window.setTimeout(fit, ROUTE_FIT_SETTLE_MS)
    }
    schedule()

    // The desktop details bar arrives with the route and takes a quarter of the map.
    map.on('resize', schedule)
    return () => {
      map.off('resize', schedule)
      window.clearTimeout(timer)
      map.off('zoomend', fit)
    }
  }, [map, route, top, bottom])

  return null
}

// Centre `point` in the part of the map left visible between the floating top
// bar and the bottom sheet (insets in px), not behind the sheet.
function centreAbove(map, point, zoom, insets) {
  const shift = ((insets?.bottom ?? 0) - (insets?.top ?? 0)) / 2
  const latLng = [point.lat, point.lng]
  return shift ? map.unproject(map.project(latLng, zoom).add([0, shift]), zoom) : latLng
}

function FocusOnLockedPoint({ lockedPoint, disabled, zoom = 9, insets }) {
  const map = useMap()
  const insetsRef = useRef(insets)
  const focusRef = useRef({ point: null, active: false })
  const top = insets?.top ?? 0
  const bottom = insets?.bottom ?? 0

  // Once the user pans the map themselves, stop re-centring on sheet changes.
  useMapEvents({
    dragstart: () => {
      focusRef.current.active = false
    },
  })

  useEffect(() => {
    if (disabled || !lockedPoint) {
      focusRef.current = { point: null, active: false }
      return
    }
    focusRef.current = { point: lockedPoint, active: true }
    map.flyTo(centreAbove(map, lockedPoint, zoom, insetsRef.current), zoom, {
      animate: true,
      duration: 0.8,
    })
  }, [disabled, lockedPoint, map, zoom])

  // The sheet grew or shrank (preferences opened, sheet collapsed): keep the
  // focused point in view.
  useEffect(() => {
    const changed = insetsRef.current?.top !== top || insetsRef.current?.bottom !== bottom
    insetsRef.current = { top, bottom }
    const { point, active } = focusRef.current
    if (!changed || !point || !active) return
    map.panTo(centreAbove(map, point, map.getZoom(), { top, bottom }), { animate: true, duration: 0.4 })
  }, [map, top, bottom])

  return null
}

// Leaflet itself follows only the window size, not the panels around the map.
function MapResizeFix() {
  const map = useMap()

  useEffect(() => {
    const observer = new ResizeObserver(() => map.invalidateSize())
    observer.observe(map.getContainer())
    return () => observer.disconnect()
  }, [map])

  return null
}

function DraggableMarker({ point, icon, onDragEnd, enabled }) {
  if (!point) return null
  return (
    <Marker
      position={[point.lat, point.lng]}
      icon={icon}
      draggable={Boolean(onDragEnd) && enabled}
      eventHandlers={
        onDragEnd && enabled
          ? {
              dragend: (event) => {
                const next = event.target.getLatLng()
                onDragEnd({ lat: next.lat, lng: next.lng })
              },
            }
          : undefined
      }
    />
  )
}

function usePreferMapLock() {
  const [preferLock, setPreferLock] = useState(() => {
    if (typeof window === 'undefined') return true
    return window.matchMedia('(pointer: coarse), (max-width: 767px)').matches
  })

  useEffect(() => {
    const mq = window.matchMedia('(pointer: coarse), (max-width: 767px)')
    const sync = () => setPreferLock(mq.matches)
    sync()
    mq.addEventListener?.('change', sync)
    return () => mq.removeEventListener?.('change', sync)
  }, [])

  return preferLock
}

function PlannerMap({
  onMapClick,
  lockedPoint,
  userLocation = null,
  selectedRouteGeoJson,
  startPoint,
  endPoint,
  viaStops = [],
  routeMode,
  routeGeoJson,
  routeDisplayKey,
  selectedRouteIndex,
  onStartDrag,
  onEndDrag,
  onViaDrag,
  allowPointSelection = true,
  // Mobile app: the map is the full-screen background, always interactive,
  // pinch-zoom only, and routes are framed between the floating UI.
  fullscreen = false,
  fitPadding = null,
  onReady,
}) {
  const preferLock = usePreferMapLock() && !fullscreen
  const [unlocked, setUnlocked] = useState(false)
  const markersLocked = Boolean(selectedRouteGeoJson || routeGeoJson)
  const interactive = preferLock ? unlocked : true
  const pointSelectionEnabled = interactive && allowPointSelection && !markersLocked
  const [creditsOpen, setCreditsOpen] = useState(false)
  const [tilesFailed, setTilesFailed] = useState(false)
  const tileLayerRef = useRef(null)
  const drawnRoutes = useMemo(() => routeGeoJson?.features?.map(withFullLine) ?? [], [routeGeoJson])
  const chosenRoute = drawnRoutes[selectedRouteIndex]

  useEffect(() => {
    if (!creditsOpen) return undefined
    const timer = window.setTimeout(() => setCreditsOpen(false), 6000)
    return () => window.clearTimeout(timer)
  }, [creditsOpen])

  return (
    <div
      className={`relative h-full w-full ${
        fullscreen ? `cyw-fullscreen-map ${creditsOpen ? 'cyw-attr-open' : ''}` : 'min-h-[320px]'
      }`}
    >
      {fullscreen && (
        <button
          type="button"
          aria-label={creditsOpen ? 'Ukryj źródła mapy' : 'Źródła mapy i tras'}
          aria-expanded={creditsOpen}
          onClick={() => setCreditsOpen((open) => !open)}
          className="absolute right-4 z-[1000] tap grid h-7 w-7 place-items-center rounded-full bg-cream/90 text-sm font-bold italic text-ink-muted shadow-[0_2px_8px_rgba(40,54,24,0.16)]"
          style={{ top: 'calc(var(--safe-area-inset-top, env(safe-area-inset-top)) + 64px)' }}
        >
          i
        </button>
      )}
      <MapContainer
        center={[52.0, 19.2]}
        zoom={6}
        scrollWheelZoom={false}
        zoomControl={!fullscreen}
        attributionControl={!fullscreen}
        className="h-full w-full"
      >
        {/* Bottom sheets cover the default corner; the OSM/ORS credit opens from the (i) button. */}
        {fullscreen && <AttributionControl position="topright" prefix={false} />}
        <MapResizeFix />
        <MapInteractionController interactive={interactive} />
        <MapClickHandler onMapClick={onMapClick} enabled={pointSelectionEnabled} />
        <FocusOnLockedPoint
          lockedPoint={lockedPoint}
          disabled={Boolean(selectedRouteGeoJson || routeGeoJson)}
          zoom={fullscreen ? 13 : 9}
          insets={fitPadding}
        />
        <RouteFitBounds route={chosenRoute ?? drawnRoutes[0]} fitPadding={fitPadding} />
        <MapTiles layerRef={tileLayerRef} onFailedChange={setTilesFailed} onReady={onReady} />
        <DraggableMarker
          point={startPoint}
          icon={plannerMarkerIcon}
          enabled={interactive && !markersLocked}
          onDragEnd={markersLocked ? undefined : onStartDrag}
        />
        {routeMode === 'AtoB' &&
          viaStops.map((stop, index) => (
            <DraggableMarker
              key={stop.id}
              point={stop.point}
              icon={createViaMarkerIcon(String(index + 1))}
              enabled={interactive && !markersLocked}
              onDragEnd={
                markersLocked || !onViaDrag
                  ? undefined
                  : (point) => onViaDrag(stop.id, point)
              }
            />
          ))}
        {routeMode === 'AtoB' && (
          <DraggableMarker
            point={endPoint}
            icon={plannerEndMarkerIcon}
            enabled={interactive && !markersLocked}
            onDragEnd={markersLocked ? undefined : onEndDrag}
          />
        )}
        {userLocation && (
          <>
            <CircleMarker
              center={[userLocation.lat, userLocation.lng]}
              radius={18}
              interactive={false}
              pathOptions={{ stroke: false, fillColor: '#2563eb', fillOpacity: 0.15 }}
            />
            <CircleMarker
              center={[userLocation.lat, userLocation.lng]}
              radius={7}
              interactive={false}
              pathOptions={{ color: '#FFFFFF', weight: 3, fillColor: '#2563eb', fillOpacity: 1 }}
            />
          </>
        )}
        {/* Under the chosen route: its light edge and the other routes. One shared pane keeps the map light. */}
        {drawnRoutes.map((feature, index) => (
          <GeoJSON
            key={`route-${routeDisplayKey}-${index}`}
            data={feature}
            eventHandlers={{ add: drawRouteIn }}
            style={selectedRouteIndex === index ? ROUTE_EDGE : OTHER_ROUTE}
          />
        ))}
        {chosenRoute && (
          <GeoJSON
            key={`chosen-${routeDisplayKey}-${selectedRouteIndex}`}
            data={chosenRoute}
            eventHandlers={{ add: drawRouteIn }}
            style={{ color: '#ee5a36', weight: 6, opacity: 1 }}
          />
        )}
      </MapContainer>

      {tilesFailed && (
        <div
          className={`absolute z-[1001] mx-auto max-w-sm ${fullscreen ? 'left-4 right-14' : 'inset-x-3 bottom-16'}`}
          style={
            fullscreen
              ? { top: 'calc(var(--safe-area-inset-top, env(safe-area-inset-top)) + 64px)' }
              : undefined
          }
        >
          <Notice
            tone="error"
            onRetry={() => {
              setTilesFailed(false)
              tileLayerRef.current?.redraw()
            }}
          >
            Nie udało się wczytać mapy. Sprawdź internet.
          </Notice>
        </div>
      )}

      {preferLock && !unlocked && (
        <button
          type="button"
          onClick={() => setUnlocked(true)}
          className="absolute inset-0 z-[1000] flex items-center justify-center bg-[#283618]/35 px-4 backdrop-blur-[1px]"
        >
          <span className="rounded-2xl border border-[#d5c98f] bg-[#fefae0] px-5 py-3 text-center text-sm font-semibold text-[#283618] shadow-lg">
            Dotknij, aby używać mapy
            <span className="mt-1 block text-xs font-normal text-stone-600">
              {markersLocked
                ? 'Powiększanie i przesuwanie — trasa pozostaje bez zmian'
                : 'Powiększanie, przesuwanie i zaznaczanie punktów'}
            </span>
          </span>
        </button>
      )}

      {preferLock && unlocked && (
        <button
          type="button"
          onClick={() => setUnlocked(false)}
          className="absolute right-3 top-3 z-[1000] min-h-11 rounded-xl border border-[#d5c98f] bg-[#fefae0]/95 px-3 py-2 text-xs font-semibold text-[#283618] shadow-md"
        >
          Zablokuj mapę
        </button>
      )}
    </div>
  )
}

export default PlannerMap
