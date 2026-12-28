import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  elevationDomain,
  elevationTicks,
  fitLabels,
  indexToX,
  monotonePath,
  pointAt,
  tooltipPosition,
} from './lib/elevationChart'
import { buildElevationProfile, getLineCoordinates } from './lib/routeStats'

const TICK_SIZE = 6
const LABEL_OFFSET = 8
const LINE_HEIGHT = 1.5
/** Siatka jest rzadsza niż opisy: odstępy liczymy jak dla tekstu 16 px. */
const GRID_FONT_SIZE = 16
const LABEL_COLOR = '#3f4a2a'
const LINE_COLOR = '#606c38'

const LAYOUT = {
  compact: { fontSize: 10, top: 4, right: 4, bottom: 0, xAxisHeight: 22, yAxisWidth: 38 },
  full: { fontSize: 12, top: 8, right: 8, bottom: 8, xAxisHeight: 30, yAxisWidth: 52 },
}

let measureContext

function textWidth(text, fontSize, fontFamily) {
  measureContext ??= document.createElement('canvas').getContext('2d')
  if (!measureContext) return text.length * fontSize * 0.55
  measureContext.font = `${fontSize}px ${fontFamily}`
  return measureContext.measureText(text).width
}

/** Rozmiar i krój pisma pojemnika; nowy obiekt po zmianie rozmiaru i po doczytaniu fontów. */
function useMeasuredBox(ref) {
  const [box, setBox] = useState(null)

  useLayoutEffect(() => {
    const node = ref.current
    let active = true
    const measure = () => {
      if (!active) return
      const width = Math.round(node.clientWidth)
      const height = Math.round(node.clientHeight)
      setBox({ width, height, fontFamily: getComputedStyle(node).fontFamily })
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(node)
    document.fonts?.ready.then(measure)
    return () => {
      active = false
      observer.disconnect()
    }
  }, [ref])

  return box
}

function buildGeometry(profile, { width, height, fontFamily }, layout) {
  const { fontSize, top, right, bottom, xAxisHeight, yAxisWidth } = layout
  const domain = elevationDomain(profile)
  const yValues = elevationTicks(domain).map((value) => ({ value, label: `${value} m` }))
  const yLabelWidth = Math.max(...yValues.map(({ label }) => textWidth(label, fontSize, fontFamily)))
  // Oś poszerza się, gdy opis typu „1740 m” nie mieści się w jednej linii.
  const left = Math.max(yAxisWidth, Math.ceil(yLabelWidth) + LABEL_OFFSET + 2)
  const plot = { left, top, width: width - left - right, height: height - top - bottom - xAxisHeight }
  if (plot.width <= 0 || plot.height <= 0) return null

  const toY = (value) => top + ((domain[1] - value) / (domain[1] - domain[0])) * plot.height
  const points = profile.map((point, index) => ({
    x: indexToX(index, profile.length, plot),
    y: toY(point.elevation),
  }))
  const xTicks = profile.map((point, index) => ({ at: points[index].x, label: `${String(point.distance).replace('.', ',')} km` }))
  const yTicks = yValues.map((tick) => ({ ...tick, at: toY(tick.value) })).reverse()
  const fitX = (size) => fitLabels(xTicks, (tick) => textWidth(tick.label, size, fontFamily), width, true)
  const fitY = (size) => fitLabels(yTicks, () => size * LINE_HEIGHT, height)
  const withEdges = (ticks, start, end) => [...new Set([start, ...ticks.map((tick) => tick.at), end])]

  const baseline = top + plot.height
  const line = monotonePath(points)
  return {
    plot,
    points,
    line,
    area: `${line}L${points[points.length - 1].x},${baseline}L${points[0].x},${baseline}Z`,
    xLabels: fitX(fontSize),
    yLabels: fitY(fontSize),
    gridX: withEdges(fitX(GRID_FONT_SIZE), left, left + plot.width),
    gridY: withEdges(fitY(GRID_FONT_SIZE), top, baseline),
  }
}

function ChartBody({ geometry, fontSize, gradientId }) {
  const { plot, line, area, xLabels, yLabels, gridX, gridY } = geometry
  const right = plot.left + plot.width
  const baseline = plot.top + plot.height

  return (
    <>
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="5%" stopColor="#b5cf6b" stopOpacity={0.85} />
          <stop offset="95%" stopColor="#b5cf6b" stopOpacity={0.2} />
        </linearGradient>
      </defs>
      <g stroke="#d9ddcf" strokeDasharray="3 3">
        {gridY.map((y) => <line key={y} x1={plot.left} x2={right} y1={y} y2={y} />)}
        {gridX.map((x) => <line key={x} x1={x} x2={x} y1={plot.top} y2={baseline} />)}
      </g>
      <path d={area} fill={`url(#${gradientId})`} fillOpacity={0.6} />
      <path d={line} fill="none" stroke={LINE_COLOR} strokeWidth={2} />
      <g stroke="#666">
        <line x1={plot.left} x2={right} y1={baseline} y2={baseline} />
        {xLabels.map(({ at }) => <line key={at} x1={at} x2={at} y1={baseline + TICK_SIZE} y2={baseline} />)}
        <line x1={plot.left} x2={plot.left} y1={plot.top} y2={baseline} />
        {yLabels.map(({ at }) => <line key={at} x1={plot.left - TICK_SIZE} x2={plot.left} y1={at} y2={at} />)}
      </g>
      <g fontSize={fontSize} fill={LABEL_COLOR}>
        {xLabels.map(({ at, labelAt, label }) => (
          <text key={at} x={labelAt} y={baseline + LABEL_OFFSET} dy="0.71em" textAnchor="middle">
            {label}
          </text>
        ))}
        {yLabels.map(({ at, labelAt, label }) => (
          <text key={at} x={plot.left - LABEL_OFFSET} y={labelAt} dy="0.355em" textAnchor="end">
            {label}
          </text>
        ))}
      </g>
    </>
  )
}

/** Zawsze w drzewie, żeby czytnik ekranu ogłaszał zmianę treści. */
function Tooltip({ point, at, plot }) {
  const ref = useRef(null)

  useLayoutEffect(() => {
    if (!point) return
    const node = ref.current
    const { x, y } = tooltipPosition(at, { width: node.offsetWidth, height: node.offsetHeight }, plot)
    node.style.transform = `translate(${x}px, ${y}px)`
  })

  return (
    <div
      ref={ref}
      role="status"
      aria-live="assertive"
      className="pointer-events-none absolute left-0 top-0 whitespace-nowrap rounded-lg border border-sand bg-cream p-2.5"
      style={{ visibility: point ? 'visible' : 'hidden' }}
    >
      {point && (
        <>
          <p>{`Dystans: ${String(point.distance).replace('.', ',')} km`}</p>
          <p className="py-1" style={{ color: LINE_COLOR }}>{`Wysokość : ${point.elevation} m n.p.m.`}</p>
        </>
      )}
    </div>
  )
}

function InteractiveChart({ profile, compact }) {
  const containerRef = useRef(null)
  const keyboardIndexRef = useRef(null)
  const box = useMeasuredBox(containerRef)
  const layout = compact ? LAYOUT.compact : LAYOUT.full
  const geometry = useMemo(() => box && buildGeometry(profile, box, layout), [profile, box, layout])
  // `y` to wysokość wskazania; przy klawiaturze jej brak oznacza środek wykresu.
  const [active, setActive] = useState(null)
  const isActive = active !== null

  useEffect(() => {
    if (!isActive) return undefined
    const hideOnEscape = (event) => {
      if (event.key === 'Escape') setActive((current) => current && { ...current, hidden: true })
    }
    document.addEventListener('keydown', hideOnEscape)
    return () => document.removeEventListener('keydown', hideOnEscape)
  }, [isActive])

  const locate = ({ clientX, clientY }) => {
    const rect = containerRef.current.getBoundingClientRect()
    const x = Math.round(((clientX - rect.left) * box.width) / rect.width)
    const y = Math.round(((clientY - rect.top) * box.height) / rect.height)
    const index = geometry && pointAt(x, y, profile.length, geometry.plot)
    return index == null ? null : { index, y }
  }

  const showFromKeyboard = (index) => {
    keyboardIndexRef.current = index
    setActive({ index, keyboard: true })
  }

  const onKeyDown = ({ key }) => {
    const stored = keyboardIndexRef.current
    // Nowa trasa może mieć mniej punktów niż poprzednia.
    const index = stored === null ? null : Math.min(stored, profile.length - 1)
    if (key === 'Enter' && index !== null) {
      setActive((current) => (current?.keyboard ? null : { index, keyboard: true }))
    }
    if (key !== 'ArrowRight' && key !== 'ArrowLeft') return
    const forward = key === 'ArrowRight'
    const next = index === null ? (forward ? 0 : profile.length - 1) : index + (forward ? 1 : -1)
    if (next >= 0 && next < profile.length) showFromKeyboard(next)
  }

  const onFocus = (event) => {
    if (keyboardIndexRef.current !== null) return
    keyboardIndexRef.current = 0
    if (!event.target.matches(':focus-visible')) return
    // Dotknięcie po wpisaniu adresu też daje widoczny fokus: punkt wskazany palcem ma pierwszeństwo.
    setActive((current) => current ?? { index: 0, keyboard: true })
  }

  const onTouchMove = (event) => {
    const located = locate(event.touches[0])
    if (located) setActive(located)
  }

  const plot = geometry?.plot
  const activePoint = geometry && active ? geometry.points[active.index] : null

  return (
    <div
      ref={containerRef}
      className="relative h-full w-full cursor-default"
      onMouseEnter={(event) => setActive(locate(event))}
      onMouseMove={(event) => setActive(locate(event))}
      onMouseLeave={() => setActive(null)}
      onTouchMove={onTouchMove}
    >
      {geometry && (
        <svg
          role="application"
          tabIndex={0}
          viewBox={`0 0 ${box.width} ${box.height}`}
          className="absolute inset-0 block h-full w-full"
          onFocus={onFocus}
          onBlur={() => setActive((current) => (current?.keyboard ? null : current))}
          onKeyDown={onKeyDown}
        >
          <ChartBody
            geometry={geometry}
            fontSize={layout.fontSize}
            gradientId={compact ? 'elevationGradientCompact' : 'elevationGradient'}
          />
          {activePoint && (
            <g pointerEvents="none">
              <path d={`M${activePoint.x},${plot.top}V${plot.top + plot.height}`} stroke="#ccc" />
              <circle cx={activePoint.x} cy={activePoint.y} r={3} fill={LINE_COLOR} stroke="#fff" strokeWidth={2} />
            </g>
          )}
        </svg>
      )}
      <Tooltip
        point={activePoint && !active.hidden ? profile[active.index] : null}
        at={activePoint && { x: activePoint.x, y: active.y ?? plot.top + plot.height / 2 }}
        plot={plot}
      />
    </div>
  )
}

function ElevationChart({ routeData, compact = false }) {
  const profile = useMemo(
    () => buildElevationProfile(getLineCoordinates(routeData?.features?.[0])),
    [routeData],
  )

  if (profile.length === 0) return null

  return (
    <div
      className={
        compact
          ? 'flex h-full min-h-0 flex-col px-3 pt-3 pb-2'
          : 'soft-panel rounded-xl border border-orange-100 bg-vanilla p-4'
      }
    >
      <p
        className={`shrink-0 font-semibold uppercase leading-none tracking-wide text-[#4d5a2b] ${
          compact ? 'mb-1.5 text-[10px]' : 'text-xs'
        }`}
      >
        Profil wysokościowy
      </p>
      <div className={compact ? 'h-full min-h-0 w-full flex-1' : 'mt-3 h-48 w-full'}>
        <InteractiveChart profile={profile} compact={compact} />
      </div>
    </div>
  )
}

export default ElevationChart
