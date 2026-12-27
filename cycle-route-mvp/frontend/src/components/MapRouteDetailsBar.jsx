import { lazy, Suspense } from 'react'
import { getElevationGainMeters } from '../lib/routeStats'
import ChunkFallback from './ChunkFallback'
import CountUp from './CountUp'

const ElevationChart = lazy(() => import('../ElevationChart'))

const comma = (value) => String(value).replace('.', ',')

function MapRouteDetailsBar({
  routeStats,
  selectedFeature,
  selectedRouteGeoJson,
  routeDisplayKey,
  surfaces = { known: [], unknownPercent: null },
  steepness = { climbs: [], totalClimbPercent: null },
  preferAsphalt = false,
  asphaltSharePercent = null,
}) {
  if (!routeStats || !selectedRouteGeoJson) return null

  const elevationGain = getElevationGainMeters(selectedFeature)
  const knownSurfaces = Array.isArray(surfaces) ? surfaces : surfaces.known || []
  const unknownPercent = Array.isArray(surfaces)
    ? null
    : surfaces.unknownPercent
  const climbs = steepness?.climbs || []
  const hasSurfaceInfo = knownSurfaces.length > 0 || unknownPercent != null
  const hasSteepness = climbs.length > 0
  const showAsphaltWarning =
    preferAsphalt &&
    asphaltSharePercent != null &&
    asphaltSharePercent < 85

  const timeLabel =
    routeStats.hours > 0
      ? `${routeStats.hours} h ${routeStats.minutes} min`
      : `${routeStats.minutes} min`

  return (
    <div className="shrink-0 border-t border-sand bg-[#f1eac4] backdrop-blur-sm">
      {showAsphaltWarning && (
        <p className="border-b border-amber-100 bg-amber-50 px-3 py-1.5 text-xs text-amber-900 md:px-4">
          Preferujesz asfalt, a wybrana trasa ma ok. {asphaltSharePercent}% asfaltu
          w danych mapy. Reszta to inna nawierzchnia albo brak tagu w OSM.
        </p>
      )}
      {preferAsphalt && asphaltSharePercent != null && asphaltSharePercent >= 85 && (
        <p className="border-b border-orange-100 bg-orange-50 px-3 py-1.5 text-xs text-orange-950 md:px-4">
          Asfalt według mapy: ok. {asphaltSharePercent}% trasy.
        </p>
      )}

      {/* Mobile: stacked and readable. Wide desktop: fixed-height row with scrollable surfaces. */}
      <div className="grid max-h-[65vh] gap-3 overflow-y-auto p-3 md:max-h-[44vh] xl:max-h-none xl:grid-cols-[minmax(0,13.5rem)_minmax(0,1fr)_minmax(0,15rem)] xl:items-stretch xl:overflow-visible xl:p-3.5">
        <div className="grid grid-cols-2 gap-2 rounded-2xl border border-sand bg-cream px-3 py-3 sm:grid-cols-4 md:grid-cols-2 lg:grid-cols-4 xl:flex xl:h-[192px] xl:flex-col xl:justify-between xl:gap-1 xl:overflow-visible">
          <div className="min-w-0">
            <p className="text-[10px] font-semibold uppercase leading-none tracking-wide text-[#4d5a2b]">
              Dystans
            </p>
            <p className="mt-1 font-display text-[22px] leading-none tabular-nums text-wine normal-case md:text-[21px]">
              <CountUp
                key={routeDisplayKey}
                to={routeStats.distanceKm}
                decimals={Number.isInteger(Number(routeStats.distanceKm)) ? 0 : 1}
              />{' '}
              km
            </p>
          </div>
          <div className="min-w-0">
            <p className="text-[10px] font-semibold uppercase leading-none tracking-wide text-[#4d5a2b]">
              Czas
            </p>
            <p className="mt-1 font-display text-[22px] leading-none tabular-nums text-wine normal-case md:text-[21px]">
              {timeLabel}
            </p>
          </div>
          <div className="min-w-0">
            <p className="text-[10px] font-semibold uppercase leading-none tracking-wide text-[#4d5a2b]">
              Wznios
            </p>
            <p className="mt-1 font-display text-[22px] leading-none tabular-nums text-wine normal-case md:text-[21px]">
              {elevationGain == null ? '—' : `${Math.round(elevationGain)} m`}
            </p>
          </div>
          {steepness?.totalClimbPercent != null && (
            <div className="min-w-0">
              <p className="text-[10px] font-semibold uppercase leading-none tracking-wide text-[#4d5a2b]">
                Podjazdy
              </p>
              <p className="mt-1 font-display text-[22px] leading-none tabular-nums text-wine normal-case md:text-[21px]">
                {comma(steepness.totalClimbPercent)}%
              </p>
            </div>
          )}
        </div>

        <div className="h-[234px] overflow-hidden rounded-2xl border border-sand bg-cream md:h-[192px]">
          <Suspense
            fallback={
              <ChunkFallback
                label="Profil wysokości…"
                className="h-full bg-transparent"
              />
            }
          >
            <ElevationChart
              key={`elevation-bar-${routeDisplayKey}`}
              routeData={selectedRouteGeoJson}
              compact
            />
          </Suspense>
        </div>

        <div className="max-h-none space-y-2 md:pb-9 xl:h-[192px] xl:overflow-y-auto xl:pr-1">
          {hasSurfaceInfo ? (
            <div className="rounded-2xl border border-sand bg-cream px-3 py-3">
              <p className="text-[10px] font-semibold uppercase leading-none tracking-wide text-[#4d5a2b]">
                Nawierzchnia
              </p>
              <div className="mt-2.5 space-y-2">
                {knownSurfaces.map((surface) => (
                  <div key={`${surface.code}-${surface.label}`}>
                    <div className="mb-0.5 flex justify-between gap-2 text-xs leading-4 text-stone-700 md:text-[11px]">
                      <span className="truncate font-medium">{surface.label}</span>
                      <span className="shrink-0 tabular-nums font-semibold text-wine">
                        {comma(surface.percentage)}%
                      </span>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-[#f1eac4]">
                      <div
                        className={`h-1.5 rounded-full ${surface.colorClass}`}
                        style={{ width: `${surface.percentage}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
              {unknownPercent != null && unknownPercent > 0 && (
                <p className="mt-2 border-t border-[#e6dfb4] pt-2 text-[10px] leading-4 text-stone-500">
                  {comma(unknownPercent)}% trasy bez tagu nawierzchni w OSM.
                </p>
              )}
            </div>
          ) : null}

          {hasSteepness ? (
            <div className="rounded-2xl border border-sand bg-cream px-3 py-3">
              <p className="text-[10px] font-semibold uppercase leading-none tracking-wide text-[#4d5a2b]">
                Stromizny
              </p>
              <ul className="mt-2.5 space-y-1.5">
                {climbs.map((climb) => (
                  <li
                    key={`${climb.code}-${climb.label}`}
                    className="flex justify-between gap-2 text-xs leading-4 text-stone-700 md:text-[11px]"
                  >
                    <span className="truncate font-medium">{climb.label}</span>
                    <span className="shrink-0 tabular-nums text-wine">
                      {comma(climb.percentage)}% · {comma(climb.distanceKm)} km
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ) : !hasSurfaceInfo ? (
            <div className="hidden rounded-xl border border-dashed border-[#e6dfb4] bg-[#fefae0]/30 p-3 text-xs text-stone-500 md:flex md:h-full md:items-center">
              Brak danych o nawierzchni / stromiźnie dla tej trasy.
            </div>
          ) : null}
        </div>
      </div>
    </div>
  )
}

export default MapRouteDetailsBar
