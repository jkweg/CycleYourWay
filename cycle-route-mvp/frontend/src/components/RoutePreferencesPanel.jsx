import {
  CLIMB_PREFERENCES,
  RIDE_STYLES,
} from '../lib/routePreferences'
import CollapsibleSection from './CollapsibleSection'
import { RIDE_STYLE_COLORS } from '../lib/ornaments'

function PreferenceSegment({ label, options, value, onChange, name }) {
  const columnsClass =
    options.length <= 3
      ? 'grid-cols-3'
      : options.length === 4
        ? 'grid-cols-2'
        : 'grid-cols-3'

  return (
    <div>
      <p className="mb-1.5 text-sm font-semibold text-stone-800">{label}</p>
      <div
        className={`grid gap-1.5 ${columnsClass}`}
        role="radiogroup"
        aria-label={label}
      >
        {options.map((option) => {
          const selected = value === option.id
          return (
            <button
              key={option.id}
              type="button"
              role="radio"
              aria-checked={selected}
              title={option.hint}
              onClick={() => onChange(option.id)}
              style={selected ? { background: RIDE_STYLE_COLORS[option.id] || '#b5cf6b' } : undefined}
              className={`tap min-h-9 rounded-full px-2 py-2 text-center text-[13px] font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sage/40 ${
                selected
                  ? 'text-ink shadow-[inset_0_0_0_2px_#283618]'
                  : 'bg-vanilla-deep/70 text-stone-700 hover:bg-vanilla-deep'
              }`}
            >
              {option.label}
            </button>
          )
        })}
      </div>
      <input type="hidden" name={name} value={value} readOnly />
    </div>
  )
}

function RoutePreferencesPanel({
  rideStyle,
  climbPreference,
  preferAsphalt,
  avoidMainRoads,
  onRideStyleChange,
  onClimbPreferenceChange,
  onPreferAsphaltChange,
  onAvoidMainRoadsChange,
  defaultOpen = false,
}) {
  const styleLabel = RIDE_STYLES.find((s) => s.id === rideStyle)?.label || '—'
  const climbLabel =
    CLIMB_PREFERENCES.find((c) => c.id === climbPreference)?.label || '—'
  const extras = [
    preferAsphalt ? 'asfalt' : null,
    avoidMainRoads ? 'bez głównych' : null,
  ].filter(Boolean)

  const summary = [styleLabel, climbLabel, ...extras].join(' · ')

  return (
    <CollapsibleSection title="Preferencje trasy" summary={summary} defaultOpen={defaultOpen}>
      <PreferenceSegment
        name="rideStyle"
        label="Styl jazdy"
        options={RIDE_STYLES}
        value={rideStyle}
        onChange={onRideStyleChange}
      />

      <PreferenceSegment
        name="climbPreference"
        label="Podjazdy"
        options={CLIMB_PREFERENCES}
        value={climbPreference}
        onChange={onClimbPreferenceChange}
      />

      <label className="tap flex cursor-pointer items-center gap-3 text-sm font-medium text-stone-800">
        <input
          type="checkbox"
          checked={preferAsphalt}
          onChange={(event) => onPreferAsphaltChange(event.target.checked)}
          className="h-4 w-4 accent-wine"
        />
        Preferuj asfalt
      </label>

      <label className="tap flex cursor-pointer items-center gap-3 text-sm font-medium text-stone-800">
        <input
          type="checkbox"
          checked={avoidMainRoads}
          onChange={(event) => onAvoidMainRoadsChange(event.target.checked)}
          className="h-4 w-4 accent-wine"
        />
        Unikaj dróg głównych
      </label>
    </CollapsibleSection>
  )
}

export default RoutePreferencesPanel
