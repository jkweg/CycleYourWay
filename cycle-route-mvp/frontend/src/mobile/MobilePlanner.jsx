import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  IconAdjustmentsHorizontal,
  IconArrowLeft,
  IconArrowRight,
  IconArrowsExchange,
  IconBookmark,
  IconChevronDown,
  IconChevronUp,
  IconCurrentLocation,
  IconDownload,
  IconExternalLink,
  IconMap,
  IconPlayerPlayFilled,
  IconPlus,
  IconSearch,
  IconTrash,
  IconTrendingUp,
  IconUser,
  IconX,
} from '@tabler/icons-react'
import AddressAutocomplete from '../components/AddressAutocomplete'
import { BrandMark } from '../components/brand/BikeGlyph'
import ChunkFallback from '../components/ChunkFallback'
import SavedRoutes from '../SavedRoutes'
import { CLIMB_PREFERENCES, RIDE_STYLES } from '../lib/routePreferences'
import { formatShare, getElevationGainMeters } from '../lib/routeStats'
import { Notice } from '../components/ui/controls'
import { Bush, GoCircle } from '../components/ui/ornaments'
import { RIDE_STYLE_COLORS, STICKERS } from '../lib/ornaments'
import { useWaitedFor } from '../lib/useWaitedFor'

const PlannerMap = lazy(() => import('../PlannerMap'))
const ElevationChart = lazy(() => import('../ElevationChart'))

const LOOP_PRESETS = [20, 40, 60, 100]
// Map space taken by the floating top bar; the bottom inset is the sheet's live height.
const MAP_TOP_INSET = 120
// A collapsed sheet keeps only its handle row (plus the gesture bar inset) on screen.
const SHEET_PEEK = 'calc(48px + var(--safe-area-inset-bottom, env(safe-area-inset-bottom)))'
const SHEET_PEEK_PX = 72
const DRAG_TAP_PX = 6
const DRAG_COLLAPSE_PX = 56
const DRAG_EXPAND_PX = 32

const formatKm = (value) => String(value).replace('.', ',')

function formatDuration(stats) {
  if (!stats) return ''
  return stats.hours > 0 ? `${stats.hours} h ${String(stats.minutes).padStart(2, '0')}` : `${stats.minutes} min`
}

function RoundButton({ label, onClick, children, dark = false, disabled = false }) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      disabled={disabled}
      className={`grid h-11 w-11 shrink-0 place-items-center rounded-full shadow-[0_8px_22px_rgba(40,54,24,0.16)] transition active:scale-95 disabled:opacity-60 ${
        dark ? 'bg-ink text-leaf' : 'bg-cream text-ink'
      }`}
    >
      {children}
    </button>
  )
}

function Chip({ active, onClick, children, color = '#dbe8ae' }) {
  const on = 'border-2 border-ink text-ink'
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      style={active ? { background: color } : undefined}
      className={`tap h-9 shrink-0 rounded-full px-3 text-[14px] font-semibold transition ${
        active ? on : 'border-[1.5px] border-sand bg-transparent text-ink'
      }`}
    >
      {children}
    </button>
  )
}

function ModeTabs({ routeMode, onChange }) {
  return (
    <div role="tablist" aria-label="Rodzaj trasy" className="grid grid-cols-2 gap-1 rounded-full bg-vanilla-deep p-1">
      {[
        { id: 'AtoB', label: 'Z A do B' },
        { id: 'Loop', label: 'Pętla' },
      ].map((tab) => (
        <button
          key={tab.id}
          type="button"
          role="tab"
          aria-selected={routeMode === tab.id}
          onClick={() => onChange(tab.id)}
          className={`tap h-9 rounded-full text-sm font-semibold transition ${
            routeMode === tab.id ? 'bg-ink font-bold text-vanilla' : 'text-ink-muted'
          }`}
        >
          {tab.label}
        </button>
      ))}
    </div>
  )
}

function Preferences({ p }) {
  return (
    <div className="-my-1">
      <div className="no-scrollbar -mx-4 flex gap-1.5 overflow-x-auto px-4 py-1">
        {RIDE_STYLES.map((style) => (
          <Chip key={style.id} color={RIDE_STYLE_COLORS[style.id]} active={p.rideStyle === style.id} onClick={() => p.setRideStyle(style.id)}>
            {style.label}
          </Chip>
        ))}
      </div>
      <div className="no-scrollbar -mx-4 flex gap-1.5 overflow-x-auto px-4 py-1">
        <Chip active={p.avoidMainRoads} onClick={() => p.setAvoidMainRoads(!p.avoidMainRoads)}>
          Bez głównych dróg
        </Chip>
        <Chip active={p.preferAsphalt} onClick={() => p.setPreferAsphalt(!p.preferAsphalt)}>
          Asfalt
        </Chip>
        {CLIMB_PREFERENCES.map((climb) => (
          <Chip
            key={climb.id}
            active={p.climbPreference === climb.id}
            onClick={() => p.setClimbPreference(climb.id)}
          >
            {climb.label}
          </Chip>
        ))}
      </div>
    </div>
  )
}

function preferencesSummary(p) {
  const parts = [RIDE_STYLES.find((style) => style.id === p.rideStyle)?.label]
  if (p.avoidMainRoads) parts.push('bez głównych dróg')
  if (p.preferAsphalt) parts.push('asfalt')
  const climb = CLIMB_PREFERENCES.find((c) => c.id === p.climbPreference)
  if (climb && climb.id !== 'normal') parts.push(`podjazdy: ${climb.label.toLowerCase()}`)
  return parts.filter(Boolean).join(' · ')
}

function PrimaryAction({ onClick, disabled, busy = false, children }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="cyw-main"
    >
      {children}
      <GoCircle busy={busy} />
    </button>
  )
}

function SheetMessages({ p }) {
  if (!p.error && !p.saveSuccessMessage && !p.savingMessage) return null
  return (
    <div className="space-y-2">
      {p.error && (
        <p role="alert" className="rounded-2xl border border-[#eba391] bg-[#fbe0d8] px-4 py-3 text-sm font-medium text-[#731414]">
          {p.error}
        </p>
      )}
      {p.savingMessage && <Notice>{p.savingMessage}</Notice>}
      {p.saveSuccessMessage && (
        <p role="status" className="rounded-2xl border border-[#b5cf6b] bg-sage-soft px-4 py-3 text-sm font-medium text-[#3f4a1f]">
          {p.saveSuccessMessage}
        </p>
      )}
    </div>
  )
}

// Submit button with everything about the request next to it, always in view.
function PlanSubmit({ p }) {
  const isLoop = p.routeMode === 'Loop'
  const [attempt, setAttempt] = useState(0)
  const isSlow = useWaitedFor(p.isLoadingRoute, 8000, attempt)
  const isBusy = p.isLoadingRoute

  const handleSubmit = () => {
    setAttempt((current) => current + 1)
    if (isLoop) p.handleLoopSubmit()
    else p.handleRouteSubmit()
  }

  return (
    <div className="space-y-2">
      <SheetMessages p={p} />
      {isSlow && <Notice>Wyznaczanie trwa dłużej niż zwykle. Jeszcze liczymy…</Notice>}
      <PrimaryAction onClick={handleSubmit} disabled={isBusy} busy={isBusy}>
        {isBusy ? 'Wyznaczanie…' : p.canRetryRoute ? 'Spróbuj ponownie' : isLoop ? 'Wyznacz pętlę' : 'Wyznacz trasę'}
      </PrimaryAction>
    </div>
  )
}

function PlanAtoB({ p }) {
  return (
    <>
      <div className="grid grid-cols-[18px_1fr] gap-x-2.5 rounded-[18px] border border-[#e6dfb4] bg-cream px-3 py-1.5">
        <div className="flex flex-col items-center pt-5" aria-hidden="true">
          <span className="h-3 w-3 rounded-full border-[3px] border-sage bg-cream" />
          <span className="my-1 w-0.5 flex-1 bg-[repeating-linear-gradient(#dccf9f_0_4px,transparent_4px_8px)]" />
          <span className="mb-6 h-3 w-3 rounded-full bg-wine" />
        </div>
        <div className="min-w-0 space-y-2 py-1">
          <div>
            <label htmlFor="m-start" className="text-[13px] font-bold text-ink">
              Start
            </label>
            <div className="mt-1 flex gap-2">
              <AddressAutocomplete
                id="m-start"
                value={p.startInput}
                onChange={(value) => p.handlePointInputChange('start', value)}
                onSelect={(result) => p.applyGeocodeResult('start', result)}
                onSubmit={() => p.geocodeAddress('start')}
                placeholder="Skąd startujesz?"
              />
              <RoundButton label="Użyj mojej lokalizacji" onClick={p.handleUseMyLocation} disabled={p.isLocating}>
                <IconCurrentLocation size={20} className="text-burnt-orange-dark" />
              </RoundButton>
            </div>
          </div>
          {p.viaStops.map((stop, index) => (
            <div key={stop.id}>
              <div className="flex items-center justify-between">
                <label htmlFor={`m-via-${stop.id}`} className="text-[13px] font-bold text-ink">
                  Przystanek {index + 1}
                </label>
                <button
                  type="button"
                  aria-label={`Usuń przystanek ${index + 1}`}
                  onClick={() => p.handleRemoveViaStop(stop.id)}
                  className="tap grid h-8 w-8 place-items-center rounded-full text-rust"
                >
                  <IconX size={16} />
                </button>
              </div>
              <AddressAutocomplete
                id={`m-via-${stop.id}`}
                value={stop.input}
                onChange={(value) => p.handleViaInputChange(stop.id, value)}
                onSelect={(result) => p.applyGeocodeResult('via', result, stop.id)}
                onSubmit={() => p.geocodeAddress('via', stop.id)}
                placeholder="Przez…"
              />
            </div>
          ))}
          <div>
            <label htmlFor="m-end" className="text-[13px] font-bold text-ink">
              Cel
            </label>
            <div className="mt-1">
              <AddressAutocomplete
                id="m-end"
                value={p.endInput}
                onChange={(value) => p.handlePointInputChange('end', value)}
                onSelect={(result) => p.applyGeocodeResult('end', result)}
                onSubmit={() => p.geocodeAddress('end')}
                placeholder="Dokąd jedziesz?"
              />
            </div>
          </div>
        </div>
      </div>
      <div className="flex gap-2">
        <button
          type="button"
          onClick={p.handleAddViaStop}
          disabled={p.viaStops.length >= 5}
          className="tap flex h-8 items-center gap-1.5 rounded-full border-[1.5px] border-dashed border-sand px-3 text-[13px] font-semibold text-ink-muted disabled:opacity-40"
        >
          <IconPlus size={16} stroke={2.4} /> Przystanek
        </button>
        <button
          type="button"
          onClick={p.handleReverseRoute}
          className="tap flex h-8 items-center gap-1.5 rounded-full border-[1.5px] border-sand px-3 text-[13px] font-semibold text-ink-muted"
        >
          <IconArrowsExchange size={16} /> Zamień
        </button>
        {(p.startPoint || p.endPoint) && (
          <button
            type="button"
            onClick={p.clearCurrentPlan}
            className="tap ml-auto h-8 rounded-full px-2 text-[13px] font-semibold text-rust"
          >
            Wyczyść
          </button>
        )}
      </div>
      <p className="text-[13px] text-[#4d5a2b]">Możesz też dotknąć mapy, żeby ustawić punkt.</p>
    </>
  )
}

function PlanLoop({ p }) {
  const minutes = Math.round((p.loopDistanceKm / 20) * 60)
  const estimate = minutes >= 60 ? `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')} min` : `${minutes} min`
  return (
    <>
      <div className="rounded-[16px] border border-[#e6dfb4] bg-cream px-3 py-2">
        <label htmlFor="m-loop-start" className="text-[13px] font-bold text-ink">
          Start i meta
        </label>
        <div className="mt-1 flex gap-2">
          <AddressAutocomplete
            id="m-loop-start"
            value={p.startInput}
            onChange={(value) => p.handlePointInputChange('start', value)}
            onSelect={(result) => p.applyGeocodeResult('start', result)}
            onSubmit={() => p.geocodeAddress('start')}
            placeholder="Skąd startujesz?"
          />
          <RoundButton label="Użyj mojej lokalizacji" onClick={p.handleUseMyLocation} disabled={p.isLocating}>
            <IconCurrentLocation size={20} className="text-burnt-orange-dark" />
          </RoundButton>
        </div>
      </div>
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-[13px] font-bold text-ink">Długość</p>
        <p className="whitespace-nowrap font-display text-[40px] leading-none text-wine">
          {p.loopDistanceKm}
          <span className="font-sans text-base font-bold normal-case text-ink"> km</span>
          <span className="ml-2 font-sans text-[13px] font-normal normal-case text-ink-muted">ok. {estimate}</span>
        </p>
      </div>
      <input
        type="range"
        min="5"
        max="200"
        step="1"
        value={p.loopDistanceKm}
        onChange={(event) => p.setLoopDistanceKm(Number(event.target.value))}
        aria-label="Długość pętli w kilometrach"
        style={{ '--f': `${((p.loopDistanceKm - 5) / 195) * 100}%` }}
        className="loop-distance-range w-full"
      />
      <div role="radiogroup" aria-label="Szybki wybór długości" className="grid grid-cols-4 gap-1.5">
        {LOOP_PRESETS.map((km) => (
          <button
            key={km}
            type="button"
            role="radio"
            aria-checked={p.loopDistanceKm === km}
            onClick={() => p.setLoopDistanceKm(km)}
            className={`tap h-9 rounded-full text-[14px] font-bold ${
              p.loopDistanceKm === km ? 'bg-ink text-vanilla' : 'border-[1.5px] border-sand text-ink'
            }`}
          >
            {km} km
          </button>
        ))}
      </div>
    </>
  )
}

function ResultCard({ p, onExpand, handle, label }) {
  const gain = getElevationGainMeters(p.selectedFeature)
  return (
    <section
      aria-label="Podsumowanie trasy"
      className="pointer-events-auto mx-2.5 mb-3 space-y-3 rounded-[24px] bg-vanilla px-4 pb-4 shadow-[0_18px_44px_rgba(40,54,24,0.22)]"
    >
      <SheetHandle handle={handle} label={label} />
      <SheetMessages p={p} />
      <div className="flex items-end justify-between gap-3">
        <p className="whitespace-nowrap font-display text-[42px] leading-none text-wine">
          {formatKm(p.routeStats.distanceKm)}
          <span className="font-sans text-base font-bold normal-case text-ink"> km</span>
        </p>
        <div className="flex gap-3.5 pb-0.5 text-right">
          <p className="whitespace-nowrap">
            <strong className="block text-[15px] leading-tight">{formatDuration(p.routeStats)}</strong>
            <span className="text-[12px] text-[#4d5a2b]">czas</span>
          </p>
          {gain != null && (
            <p className="whitespace-nowrap">
              <strong className="block text-[15px] leading-tight">
                <IconTrendingUp size={15} stroke={2.4} className="mr-1 inline align-[-2px]" aria-hidden="true" />
                {Math.round(gain)} m
              </strong>
              <span className="text-[12px] text-[#4d5a2b]">podjazdy</span>
            </p>
          )}
        </div>
      </div>
      {p.routeAlternatives.length > 1 && (
        <div role="radiogroup" aria-label="Warianty trasy" className="no-scrollbar -mx-1 !-mb-1.5 !mt-1.5 flex gap-2 overflow-x-auto px-1 py-1.5">
          {p.routeAlternatives.map((alt) => (
            <button
              key={alt.index}
              type="button"
              role="radio"
              aria-checked={p.selectedRouteIndex === alt.index}
              onClick={() => p.handleSelectVariant(alt.index)}
              className={`tap h-12 shrink-0 rounded-2xl border-[1.5px] px-3 text-left text-[13px] leading-tight ${
                p.selectedRouteIndex === alt.index ? 'border-ink bg-ink text-vanilla' : 'border-sand text-ink'
              }`}
            >
              <span className="block font-semibold">{alt.names[0] || `Trasa ${alt.index + 1}`}</span>
              <span className="block whitespace-nowrap">
                {formatKm(alt.distanceKm)} km · {alt.durationLabel} · rowerowe {formatShare(alt.bikeShare)}
              </span>
            </button>
          ))}
        </div>
      )}
      <div className="grid grid-cols-[1fr_48px_48px] gap-2">
        <button
          type="button"
          onClick={p.handleStartRide}
          disabled={p.isPreparingRide}
          className="flex h-12 items-center justify-center gap-2 rounded-full bg-burnt-orange text-base font-bold text-ink disabled:opacity-60"
        >
          <IconPlayerPlayFilled size={18} />
          {p.isPreparingRide ? 'Przygotowuję…' : 'Jedź'}
        </button>
        <button
          type="button"
          aria-label="Zapisz trasę"
          onClick={p.handleSaveRouteClick}
          disabled={p.isSavingRoute || p.isLoadingRoute}
          className="grid h-12 place-items-center rounded-full border-[1.5px] border-ink/20 bg-cream text-ink disabled:opacity-60"
        >
          <IconBookmark size={22} />
        </button>
        <button type="button" aria-label="Szczegóły trasy" onClick={onExpand} className="grid h-12 place-items-center rounded-full border-[1.5px] border-ink/20 bg-cream text-ink">
          <IconChevronUp size={22} stroke={2.2} />
        </button>
      </div>
    </section>
  )
}

function DetailsSheet({ p, onCollapse, handle, label }) {
  const gain = getElevationGainMeters(p.selectedFeature)
  const surfaces = (p.selectedRouteSurfaces?.known || []).slice(0, 4)
  const surfaceColors = ['#606c38', '#dda15e', '#7ecefd', '#b5cf6b']
  const title = p.loadedSavedRouteName || (p.routeMode === 'Loop' ? 'Pętla' : 'Trasa z A do B')
  return (
    <section
      aria-label="Szczegóły trasy"
      className="pointer-events-auto flex max-h-[72dvh] flex-col rounded-t-[24px] bg-vanilla shadow-[0_-14px_40px_rgba(40,54,24,0.16)]"
    >
      <div className="shrink-0 space-y-2 px-[18px]">
        <SheetHandle handle={handle} label={label} />
        <div className="flex items-center justify-between gap-3">
          <h2 className="truncate font-display text-[25px] leading-[1.25] text-ink">{title}</h2>
          <RoundButton label="Zwiń" onClick={onCollapse}>
            <IconChevronDown size={20} stroke={2.4} />
          </RoundButton>
        </div>
      </div>
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-[18px] py-3">
        <div className="grid grid-cols-3 gap-2">
          {[
            ['Dystans', `${formatKm(p.routeStats.distanceKm)} km`],
            ['Czas', formatDuration(p.routeStats)],
            ['W górę', gain != null ? `${Math.round(gain)} m` : '—'],
          ].map(([label, value]) => (
            <div key={label} className="rounded-2xl bg-cream p-2.5">
              <p className="text-[13px] font-semibold text-[#4d5a2b]">{label}</p>
              <p className="font-display text-[21px] normal-case leading-[1.25] text-wine">{value}</p>
            </div>
          ))}
        </div>
        <div className="rounded-[20px] bg-cream px-3.5 py-3">
          <p className="mb-1 text-[13px] font-bold text-ink">Profil wysokości</p>
          <div className="h-36">
            <Suspense fallback={<ChunkFallback label="Ładowanie wykresu…" className="h-full" />}>
              <ElevationChart key={`m-elev-${p.routeDisplayKey}`} routeData={p.selectedRouteGeoJson} compact />
            </Suspense>
          </div>
        </div>
        {surfaces.length > 0 && (
          <div className="space-y-2 rounded-[20px] bg-cream px-3.5 py-3">
            <p className="text-[13px] font-bold text-ink">Nawierzchnia</p>
            <div
              role="img"
              aria-label={surfaces.map((s) => `${s.label} ${Math.round(s.percentage)}%`).join(', ')}
              className="flex h-2.5 overflow-hidden rounded-full bg-vanilla-deep"
            >
              {surfaces.map((s, i) => (
                <span key={s.label} style={{ width: `${s.percentage}%`, background: surfaceColors[i] }} />
              ))}
            </div>
            <div className="flex flex-wrap gap-x-3.5 gap-y-1 text-xs text-ink-muted">
              {surfaces.map((s, i) => (
                <span key={s.label} className="flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full" style={{ background: surfaceColors[i] }} />
                  {s.label} {Math.round(s.percentage)}%
                </span>
              ))}
            </div>
          </div>
        )}
        {p.savingMessage && <Notice>{p.savingMessage}</Notice>}
        <div className="grid grid-cols-4 gap-2">
          {[
            {
              label: 'Zapisz', icon: IconBookmark, onClick: p.handleSaveRouteClick,
              disabled: p.isSavingRoute || p.isLoadingRoute,
            },
            { label: 'GPX', icon: IconDownload, onClick: p.handleExportToGpx },
            { label: 'Google Maps', icon: IconExternalLink, onClick: p.handleExportToGoogleMaps },
            { label: 'Wyczyść', icon: IconTrash, onClick: p.clearCurrentPlan },
          ].map(({ label, icon: Icon, onClick, disabled }) => (
            <button
              key={label}
              type="button"
              onClick={onClick}
              disabled={disabled}
              className="flex h-[58px] flex-col items-center justify-center gap-1 rounded-[16px] bg-cream text-[11px] font-semibold text-ink disabled:opacity-60"
            >
              <Icon size={20} className="text-burnt-orange-dark" />
              {label}
            </button>
          ))}
        </div>
      </div>
      <div className="shrink-0 px-[18px] pb-[max(1.25rem,var(--safe-area-inset-bottom,env(safe-area-inset-bottom)))] pt-3">
        <button
          type="button"
          onClick={p.handleStartRide}
          disabled={p.isPreparingRide}
          className="flex h-12 w-full items-center justify-center gap-2 rounded-full bg-burnt-orange text-base font-bold text-ink disabled:opacity-60"
        >
          <IconPlayerPlayFilled size={18} />
          {p.isPreparingRide ? 'Przygotowuję…' : 'Jedź tą trasą'}
        </button>
      </div>
    </section>
  )
}

function BottomNav({ active, onMap, onSaved, onProfile }) {
  const items = [
    { id: 'map', label: 'Mapa', icon: IconMap, onClick: onMap },
    { id: 'saved', label: 'Zapisane', icon: IconBookmark, onClick: onSaved },
    { id: 'profile', label: 'Profil', icon: IconUser, onClick: onProfile },
  ]
  return (
    <nav aria-label="Nawigacja główna" className="grid h-[54px] grid-cols-3 items-center rounded-full bg-ink px-1.5">
      {items.map(({ id, label, icon: Icon, onClick }) =>
        active === id ? (
          <button
            key={id}
            type="button"
            aria-current="page"
            onClick={onClick}
            className="tap flex h-[42px] items-center justify-center gap-1.5 rounded-full bg-vanilla text-[13px] font-bold text-ink"
          >
            <Icon size={18} stroke={2.2} className="text-burnt-orange-dark" />
            {label}
          </button>
        ) : (
          <button key={id} type="button" aria-label={label} onClick={onClick} className="tap grid h-[42px] place-items-center text-vanilla-deep">
            <Icon size={20} />
          </button>
        ),
      )}
    </nav>
  )
}

/**
 * Collapse/expand for the bottom sheet: tap the handle, or drag it down to hide
 * the sheet and up to bring it back. `offset` follows the finger while dragging.
 */
function useSheetDrag({ collapsed, setCollapsed }) {
  const [drag, setDrag] = useState(null)
  const suppressClickRef = useRef(false)

  const props = {
    onPointerDown: (event) => {
      event.currentTarget.setPointerCapture?.(event.pointerId)
      setDrag({ startY: event.clientY, dy: 0 })
    },
    onPointerMove: (event) => {
      if (drag) setDrag({ ...drag, dy: event.clientY - drag.startY })
    },
    onPointerUp: () => {
      if (!drag) return
      const { dy } = drag
      setDrag(null)
      if (Math.abs(dy) < DRAG_TAP_PX) return
      suppressClickRef.current = true
      if (!collapsed && dy > DRAG_COLLAPSE_PX) setCollapsed(true)
      else if (collapsed && dy < -DRAG_EXPAND_PX) setCollapsed(false)
    },
    onPointerCancel: () => setDrag(null),
    // Taps (and the keyboard) toggle; a drag that just ended does not.
    onClick: () => {
      if (suppressClickRef.current) {
        suppressClickRef.current = false
        return
      }
      setCollapsed(!collapsed)
    },
  }
  const dy = drag?.dy ?? 0
  return { collapsed, dragging: Boolean(drag), offset: collapsed ? Math.min(0, dy) : Math.max(0, dy), props }
}

function SheetHandle({ handle, label }) {
  return (
    <button
      type="button"
      aria-expanded={!handle.collapsed}
      aria-label={handle.collapsed ? `Pokaż panel: ${label}` : 'Zwiń panel'}
      {...handle.props}
      className={`relative flex w-full touch-none select-none flex-col items-center justify-start gap-1.5 pt-2 after:absolute after:inset-x-0 after:bottom-0 after:h-11 after:content-[''] ${handle.collapsed ? 'h-12' : 'h-6'}`}
    >
      <span className="h-1 w-10 shrink-0 rounded-full bg-sand" />
      {handle.collapsed && <span className="text-[13px] font-semibold text-ink">{label}</span>}
    </button>
  )
}

/**
 * Android app planner: the map is the full-screen background, controls float on
 * top and every step lives in a bottom sheet (home → plan → result → details).
 * All state and actions come from App (`p`), so behaviour matches the web planner.
 */
function MobilePlanner({ p, sheet, setSheet }) {
  const bottomPad = 'pb-[max(1rem,var(--safe-area-inset-bottom,env(safe-area-inset-bottom)))]'
  const hasRoute = Boolean(p.routeStats && p.selectedRouteGeoJson)
  const openPlan = (mode) => {
    if (mode && mode !== p.routeMode) p.handleRouteModeChange(mode)
    setSheet('plan')
  }
  const openProfile = () => (p.isAuthenticated ? p.openProfile() : p.openAuth())
  const initials = (p.userEmail || '').slice(0, 2).toUpperCase()
  const [prefsOpen, setPrefsOpen] = useState(false)
  // The bushes load only after the map, so they never slow it down.
  const [mapReady, setMapReady] = useState(false)
  const handleMapReady = useCallback(() => setMapReady(true), [])
  // Collapsing belongs to one sheet: moving to another sheet shows it expanded.
  const [collapsedSheet, setCollapsedSheet] = useState(null)
  const handle = useSheetDrag({
    collapsed: collapsedSheet === sheet,
    setCollapsed: (value) => setCollapsedSheet(value ? sheet : null),
  })
  const sheetRef = useRef(null)
  const [sheetHeight, setSheetHeight] = useState(260)

  useEffect(() => {
    const node = sheetRef.current
    if (!node || typeof ResizeObserver === 'undefined') return undefined
    const observer = new ResizeObserver(([entry]) => setSheetHeight(Math.round(entry.contentRect.height)))
    observer.observe(node)
    return () => observer.disconnect()
  }, [])

  const visibleSheet = handle.collapsed ? SHEET_PEEK_PX : sheetHeight
  const mapPadding = useMemo(() => ({ top: MAP_TOP_INSET, bottom: visibleSheet + 20 }), [visibleSheet])
  const routeSummary = hasRoute ? `${formatKm(p.routeStats.distanceKm)} km · ${formatDuration(p.routeStats)}` : 'Trasa'
  const sheetLabel = {
    home: 'Gdzie jedziemy?',
    plan: p.routeMode === 'Loop' ? `Pętla · ${p.loopDistanceKm} km` : 'Trasa z A do B',
    result: routeSummary,
    details: routeSummary,
    saved: 'Zapisane',
  }[sheet]
  const sheetTransform = handle.collapsed
    ? `translateY(calc(100% - ${SHEET_PEEK} + ${handle.offset}px))`
    : `translateY(${handle.offset}px)`

  return (
    <div className="fixed inset-0 overflow-hidden bg-[#eef0cf] font-sans text-ink">
      <div className="absolute inset-0">
        <Suspense fallback={<ChunkFallback label="Ładowanie mapy…" className="h-full bg-[#eef0cf]" />}>
          <PlannerMap
            fullscreen
            fitPadding={mapPadding}
            onMapClick={p.handleMapClick}
            lockedPoint={p.lockedPoint}
            userLocation={p.userLocation}
            selectedRouteGeoJson={p.selectedRouteGeoJson}
            startPoint={p.startPoint}
            endPoint={p.endPoint}
            viaStops={p.viaStops}
            routeMode={p.routeMode}
            routeGeoJson={p.routeGeoJson}
            routeDisplayKey={p.routeDisplayKey}
            selectedRouteIndex={p.selectedRouteIndex}
            onStartDrag={p.handleStartDrag}
            onEndDrag={p.handleEndDrag}
            onViaDrag={p.handleViaDrag}
            allowPointSelection={!p.routeGeoJson}
            onReady={handleMapReady}
          />
        </Suspense>
      </div>

      <header
        className="pointer-events-none absolute inset-x-4 z-[1100] flex items-center gap-2.5"
        style={{ top: 'calc(var(--safe-area-inset-top,env(safe-area-inset-top)) + 12px)' }}
      >
        <div className="pointer-events-auto flex w-full items-center gap-2.5">
          {sheet === 'home' || sheet === 'saved' ? (
            <>
              {p.onGoHome && (
                <button
                  type="button"
                  aria-label="Strona główna"
                  onClick={p.onGoHome}
                  className="press grid h-11 w-11 shrink-0 place-items-center rounded-full bg-cream shadow-[0_8px_22px_rgba(40,54,24,0.14)]"
                >
                  <BrandMark size={24} />
                </button>
              )}
              <button
                type="button"
                aria-label={p.isAuthenticated ? 'Profil' : 'Zaloguj się'}
                onClick={openProfile}
                className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-ink text-sm font-bold text-vanilla shadow-[0_8px_22px_rgba(40,54,24,0.18)]"
              >
                {p.isAuthenticated && initials ? initials : <IconUser size={20} />}
              </button>
              <button
                type="button"
                onClick={() => openPlan('AtoB')}
                className="flex h-11 min-w-0 flex-1 items-center gap-2 rounded-full bg-cream px-3.5 text-left text-[15px] text-[#4d5a2b] shadow-[0_8px_22px_rgba(40,54,24,0.14)]"
              >
                <IconSearch size={18} className="shrink-0 text-ink" />
                <span className="truncate">Dokąd dziś jedziesz?</span>
              </button>
            </>
          ) : (
            <>
              <RoundButton
                label="Wstecz"
                onClick={() => setSheet(sheet === 'details' ? 'result' : sheet === 'result' ? 'plan' : 'home')}
              >
                <IconArrowLeft size={20} stroke={2.2} />
              </RoundButton>
              {hasRoute && (sheet === 'result' || sheet === 'details') && (
                <span className="flex h-9 items-center gap-2 rounded-full bg-cream px-3.5 text-sm font-semibold shadow-[0_8px_22px_rgba(40,54,24,0.14)]">
                  <span className="h-2 w-2 rounded-full bg-poppy" />
                  {p.routeMode === 'Loop' ? 'Pętla' : 'A → B'} ·{' '}
                  {RIDE_STYLES.find((s) => s.id === p.rideStyle)?.label || 'Trasa'}
                </span>
              )}
              <span className="flex-1" />
            </>
          )}
          <RoundButton label="Pokaż moją lokalizację" onClick={p.handleUseMyLocation} disabled={p.isLocating} dark>
            <IconCurrentLocation size={20} stroke={2.2} />
          </RoundButton>
        </div>
      </header>

      <div
        ref={sheetRef}
        className={`pointer-events-none absolute inset-x-0 bottom-0 z-[1100] ${sheet === 'result' ? bottomPad : ''}`}
        style={{
          transform: sheetTransform,
          transition: handle.dragging ? 'none' : 'transform 260ms cubic-bezier(0.2, 0.8, 0.2, 1)',
        }}
      >
        {sheet === 'home' && (
          <section
            aria-label="Nowa trasa"
            className={`pointer-events-auto relative space-y-2.5 rounded-t-[24px] bg-vanilla px-3.5 shadow-[0_-10px_30px_rgba(40,54,24,0.14)] ${bottomPad}`}
          >
            {mapReady && <Bush kind="trawa" delay={380} className="bottom-[calc(100%-16px)] left-[-22px] z-[-1] !mt-0 w-[104px]" />}
            {mapReady && <Bush kind="jagody" delay={260} className="bottom-[calc(100%-20px)] right-[-34px] z-[-1] !mt-0 w-[132px]" />}
            <SheetHandle handle={handle} label={sheetLabel} />
            <h1 className="sr-only">Gdzie jedziemy?</h1>
            <SheetMessages p={p} />
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => openPlan('AtoB')}
                className="press flex h-[72px] items-center gap-2 rounded-[20px] bg-[#b4e1fb] pl-2 pr-3 text-left"
              >
                <img src={STICKERS.mapa} alt="" className="h-[54px] w-[54px] shrink-0 -rotate-6 object-contain" />
                <span className="min-w-0 leading-tight">
                  <strong className="block text-[17px]">Z A do B</strong>
                  <span className="text-[13px] text-ink">do celu</span>
                </span>
              </button>
              <button
                type="button"
                onClick={() => openPlan('Loop')}
                className="press flex h-[72px] items-center gap-2 rounded-[20px] bg-[#f3cf98] pl-2 pr-3 text-left"
              >
                <img src={STICKERS.kask} alt="" className="h-[54px] w-[54px] shrink-0 rotate-6 object-contain" />
                <span className="min-w-0 leading-tight">
                  <strong className="block text-[17px]">Pętla</strong>
                  <span className="whitespace-nowrap text-[13px] text-ink">wróć do startu</span>
                </span>
              </button>
            </div>
            {hasRoute && (
              <button
                type="button"
                onClick={() => setSheet('result')}
                className="tap flex h-9 w-full items-center gap-2 rounded-full border border-[#e6dfb4] bg-cream px-3.5 text-[13px] font-semibold"
              >
                <span className="h-2 w-2 rounded-full bg-poppy" />
                Wróć do trasy · {formatKm(p.routeStats.distanceKm)} km
                <IconArrowRight size={15} className="ml-auto text-rust" />
              </button>
            )}
            <BottomNav active="map" onMap={() => setSheet('home')} onSaved={() => setSheet('saved')} onProfile={openProfile} />
          </section>
        )}

        {sheet === 'plan' && (
          <section
            aria-label={p.routeMode === 'Loop' ? 'Planowanie pętli' : 'Planowanie trasy z A do B'}
            className="pointer-events-auto flex max-h-[66dvh] flex-col rounded-t-[24px] bg-vanilla shadow-[0_-10px_30px_rgba(40,54,24,0.14)]"
          >
            <div className="shrink-0 space-y-2 px-4">
              <SheetHandle handle={handle} label={sheetLabel} />
              <ModeTabs routeMode={p.routeMode} onChange={(mode) => p.handleRouteModeChange(mode)} />
            </div>
            <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 pb-1 pt-3">
              {p.routeMode === 'Loop' ? <PlanLoop p={p} /> : <PlanAtoB p={p} />}
              <div>
                <button
                  type="button"
                  aria-expanded={prefsOpen}
                  aria-controls="m-preferences"
                  onClick={() => setPrefsOpen((open) => !open)}
                  className="tap flex h-10 w-full items-center gap-2 rounded-[14px] border border-[#e6dfb4] bg-cream px-3 text-left"
                >
                  <IconAdjustmentsHorizontal size={16} className="shrink-0 text-burnt-orange-dark" />
                  <strong className="text-[13px]">Preferencje</strong>
                  <span className="min-w-0 flex-1 truncate text-xs text-[#4d5a2b]">{preferencesSummary(p)}</span>
                  <IconChevronDown size={16} stroke={2.4} className={`shrink-0 transition ${prefsOpen ? 'rotate-180' : ''}`} />
                </button>
                {prefsOpen && (
                  <div id="m-preferences" className="pt-2">
                    <Preferences p={p} />
                  </div>
                )}
              </div>
            </div>
            <div className={`shrink-0 px-4 pt-2 ${bottomPad}`}>
              <PlanSubmit p={p} />
            </div>
          </section>
        )}

        {sheet === 'result' && hasRoute && (
          <ResultCard p={p} onExpand={() => setSheet('details')} handle={handle} label={sheetLabel} />
        )}

        {sheet === 'details' && hasRoute && (
          <DetailsSheet p={p} onCollapse={() => setSheet('result')} handle={handle} label={sheetLabel} />
        )}

        {sheet === 'saved' && (
          <section
            aria-label="Zapisane trasy"
            className={`pointer-events-auto relative flex max-h-[82dvh] flex-col rounded-t-[24px] bg-vanilla shadow-[0_-14px_40px_rgba(40,54,24,0.16)] ${bottomPad}`}
          >
            {mapReady && <Bush kind="jalowiec" delay={260} className="bottom-[calc(100%-18px)] left-[-40px] z-[-1] w-[140px]" />}
            <div className="shrink-0 px-[18px]">
              <SheetHandle handle={handle} label={sheetLabel} />
              <div className="flex items-center justify-between">
                <h1 className="font-display text-[27px] leading-[1.2] text-ink">Zapisane</h1>
                <img src={STICKERS.kubek} alt="" className="-my-3 h-14 w-14 rotate-6 object-contain" />
              </div>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto px-[18px] py-3">
              <SheetMessages p={p} />
              {p.isAuthenticated ? (
                <SavedRoutes
                  onLoadRoute={p.handleLoadSavedRoute}
                  onRideRoute={p.handleRideSavedRoute}
                  onOpenOnPhone={p.handleOpenSavedRouteOnPhone}
                  refreshKey={p.savedRoutesRefreshKey}
                  activeRouteId={p.loadedSavedRouteId}
                  isPreparingRide={p.isPreparingRide}
                  detailMode={false}
                  onBackToList={() => undefined}
                  onRouteRemoved={(routeId) => {
                    if (p.loadedSavedRouteId === routeId) p.clearCurrentPlan()
                  }}
                />
              ) : (
                <div className="space-y-3 rounded-[22px] bg-cream p-5">
                  <p className="text-[15px] text-ink-muted">Zaloguj się, aby zapisywać trasy i wracać do nich na każdym urządzeniu.</p>
                  <PrimaryAction onClick={p.openAuth}>Zaloguj się</PrimaryAction>
                </div>
              )}
            </div>
            <div className="shrink-0 px-[18px] pt-2">
              <BottomNav active="saved" onMap={() => setSheet('home')} onSaved={() => setSheet('saved')} onProfile={openProfile} />
            </div>
          </section>
        )}
      </div>
    </div>
  )
}

export default MobilePlanner
