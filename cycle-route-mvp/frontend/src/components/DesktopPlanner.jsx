import { lazy, Suspense } from 'react'
import SavedRoutes from '../SavedRoutes'
import AddressAutocomplete from './AddressAutocomplete'
import PlannerSidebar from './PlannerSidebar'
import ChunkFallback from './ChunkFallback'
import RouteAlternativesCompare from './RouteAlternativesCompare'
import MapRouteDetailsBar from './MapRouteDetailsBar'
import LoopDistanceControl from './LoopDistanceControl'
import RoutePreferencesPanel from './RoutePreferencesPanel'
import CollapsibleSection from './CollapsibleSection'
import { Notice } from './ui/controls'
import { SERVER_START_MESSAGE } from '../lib/userMessages'
import { useWaitedFor } from '../lib/useWaitedFor'

const PlannerMap = lazy(() => import('../PlannerMap'))

// Planner for wide screens: sidebar, form and results on the left, map on the right.
// State and handlers live in App; the prop names match the names used there.
export default function DesktopPlanner({
  isAuthenticated,
  user,
  setShowProfileModal,
  logout,
  setShowAuthModal,
  plannerSectionRef,
  sidebarOpen,
  setSidebarOpen,
  goToHome,
  routeMode,
  handleRouteModeChange,
  openSavedPanel,
  plannerPanel,
  saveSuccessMessage,
  handleLoadSavedRoute,
  handleRideSavedRoute,
  handleOpenSavedRouteOnPhone,
  savedRoutesRefreshKey,
  loadedSavedRouteId,
  isPreparingRide,
  setPlannerPanel,
  clearCurrentPlan,
  loadedSavedRouteName,
  startPoint,
  startInput,
  handlePointInputChange,
  applyGeocodeResult,
  geocodeAddress,
  isSearchingStart,
  handleUseMyLocation,
  isLocating,
  endPoint,
  endInput,
  isSearchingEnd,
  searchingViaId,
  viaStops,
  routeExtrasOpen,
  setRouteExtrasOpen,
  handleRemoveViaStop,
  handleViaInputChange,
  handleAddViaStop,
  handleReverseRoute,
  rideStyle,
  climbPreference,
  preferAsphalt,
  avoidMainRoads,
  setRideStyle,
  setClimbPreference,
  setPreferAsphalt,
  setAvoidMainRoads,
  handleRouteSubmit,
  isLoadingRoute,
  loopDistanceKm,
  setLoopDistanceKm,
  handleLoopSubmit,
  routeAlternatives,
  selectedRouteIndex,
  handleSelectVariant,
  routeStats,
  handleStartRide,
  moreActionsOpen,
  setMoreActionsOpen,
  handleSaveRouteClick,
  isSavingRoute,
  handleOpenOnPhone,
  handleExportToGpx,
  handleExportToGoogleMaps,
  error,
  canRetryRoute,
  handleMapClick,
  lockedPoint,
  userLocation,
  selectedRouteGeoJson,
  routeGeoJson,
  routeDisplayKey,
  handleStartDrag,
  handleEndDrag,
  handleViaDrag,
  selectedFeature,
  selectedRouteSurfaces,
  selectedRouteSteepness,
  asphaltSharePercent,
}) {
  const isSearching = isSearchingStart || isSearchingEnd || Boolean(searchingViaId)
  const isSlow = useWaitedFor(isLoadingRoute || isSearching, 8000, isLoadingRoute ? 'route' : 'address')
  const isLoop = routeMode === 'Loop'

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

  return (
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
                          disabled={searchingViaId === stop.id}
                          className="soft-button shrink-0 rounded-xl bg-ink px-3.5 py-2.5 text-sm font-semibold text-white disabled:bg-sand"
                        >
                          {searchingViaId === stop.id ? '...' : 'Szukaj'}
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
                onSelect={handleSelectVariant}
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
                    disabled={isSavingRoute || isLoadingRoute}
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
                      disabled={isSavingRoute || isLoadingRoute}
                      className="rounded-xl border border-sand bg-cream px-3 py-2.5 text-sm font-semibold text-[#4a3226] disabled:opacity-60"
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
          {(isLoadingRoute || isSlow || error || (!startPoint && !endPoint)) && (
            <div className="px-0.5 text-sm text-stone-600">
              {isLoadingRoute && (
                <p className="font-medium text-[#4a3226]">{isLoop ? 'Wyznaczanie pętli…' : 'Wyznaczanie trasy…'}</p>
              )}
              {isSlow && <Notice className="mt-2">{SERVER_START_MESSAGE}</Notice>}
              {!isLoadingRoute && !startPoint && routeMode === 'AtoB' && (
                <p>Uzupełnij skąd i dokąd — albo zaznacz na mapie.</p>
              )}
              {!isLoadingRoute && startPoint && !endPoint && routeMode === 'AtoB' && (
                <p>Pozostał punkt docelowy.</p>
              )}
              {!isLoadingRoute && routeMode === 'Loop' && !startPoint && (
                <p>Ustaw start pętli i dystans.</p>
              )}
              {error && (
                <Notice
                  tone="error"
                  className="mt-2"
                  onRetry={canRetryRoute ? (isLoop ? handleLoopSubmit : handleRouteSubmit) : undefined}
                >
                  {error}
                </Notice>
              )}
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
  )
}
