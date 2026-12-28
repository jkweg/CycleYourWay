import { formatShare } from '../lib/routeStats'

/** Porównanie wariantów tras A→B. */
function RouteAlternativesCompare({ alternatives, selectedIndex, onSelect }) {
  if (!Array.isArray(alternatives) || alternatives.length <= 1) return null

  return (
    <div>
      <p className="text-[15px] font-bold text-ink">
        Porównanie wariantów
      </p>
      <p className="mt-1 text-xs text-stone-500">
        Wybierz trasę — mapa i wykres aktualizują się od razu.
      </p>
      <div className="mt-3 grid gap-2">
        {alternatives.map((option) => {
          const isSelected = selectedIndex === option.index
          const [name = `Trasa ${option.index + 1}`, ...otherNames] = option.names
          const facts = [
            ['Dystans', `${String(option.distanceKm).replace('.', ',')} km`],
            ['Wznios', option.elevationGain == null ? '—' : `${option.elevationGain} m`],
            ['Drogi rowerowe', formatShare(option.bikeShare)],
            ['Drogi przelotowe', formatShare(option.mainRoadShare)],
          ]

          return (
            <button
              key={option.index}
              type="button"
              aria-pressed={isSelected}
              onClick={() => onSelect(option.index)}
              className={`w-full rounded-2xl border-2 px-3.5 py-2.5 text-left transition ${
                isSelected
                  ? 'border-sage bg-cream text-ink'
                  : 'border-sand bg-transparent text-stone-700 hover:bg-cream'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold">{name}</span>
                <span className="shrink-0 text-xs text-stone-500">{option.durationLabel}</span>
              </div>
              <div className="mt-2 grid grid-cols-2 gap-2 text-[11px] leading-4 text-stone-600">
                {facts.map(([label, value]) => (
                  <div key={label}>
                    <p className="uppercase tracking-wide text-stone-400">{label}</p>
                    <p className="font-semibold text-stone-800">{value}</p>
                  </div>
                ))}
              </div>
              {otherNames.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1">
                  {otherNames.map((other) => (
                    <span key={other} className="rounded-full bg-[#dbe8ae] px-2 py-0.5 text-[11px] font-semibold text-ink">
                      {other}
                    </span>
                  ))}
                </div>
              )}
            </button>
          )
        })}
      </div>
      <p className="mt-2 text-xs text-stone-500">
        Drogi rowerowe nie obejmują pasów na jezdni. Drogi przelotowe to wszystkie od krajowych po lokalne, bez ulic
        osiedlowych.
      </p>
    </div>
  )
}

export default RouteAlternativesCompare
