import { useState } from 'react'

const MIN_KM = 5
const MAX_KM = 200

function clampNaturalKm(value) {
  const n = Number.parseInt(String(value), 10)
  if (!Number.isFinite(n)) return null
  return Math.min(MAX_KM, Math.max(MIN_KM, n))
}

function LoopDistanceControl({ value, onChange }) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')

  const commitDraft = () => {
    const next = clampNaturalKm(draft)
    setEditing(false)
    if (next == null) return
    if (next !== value) onChange(next)
  }

  return (
    <div>
      <div className="mb-1.5 flex items-center justify-between gap-3">
        <label htmlFor="loop-distance-range" className="text-[15px] font-bold text-[#283618]">
          Dystans
        </label>
        <div className="flex items-center gap-1 rounded-2xl border-2 border-sand bg-cream px-3 py-1.5 focus-within:border-sage focus-within:ring-4 focus-within:ring-sage/20">
          <input
            id="loop-distance-input"
            type="text"
            inputMode="numeric"
            pattern="[0-9]*"
            aria-label="Dystans pętli w kilometrach"
            value={editing ? draft : String(value)}
            onFocus={() => {
              setEditing(true)
              setDraft(String(value))
            }}
            onChange={(event) => {
              const raw = event.target.value.replace(/\D/g, '')
              setDraft(raw)
            }}
            onBlur={commitDraft}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault()
                event.currentTarget.blur()
              }
            }}
            className="w-[62px] bg-transparent text-right font-display text-[34px] leading-none tabular-nums text-wine outline-none"
          />
          <span className="self-end pb-1 text-sm font-bold text-ink">km</span>
        </div>
      </div>
      <input
        id="loop-distance-range"
        type="range"
        min={MIN_KM}
        max={MAX_KM}
        step={1}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
        style={{ '--f': `${((value - MIN_KM) / (MAX_KM - MIN_KM)) * 100}%` }}
        className="loop-distance-range w-full"
      />
      <div className="-mt-1 flex justify-between text-xs text-stone-500">
        <span>{MIN_KM} km</span>
        <span>{MAX_KM} km</span>
      </div>
    </div>
  )
}

export default LoopDistanceControl
