// Czysta geometria wykresu wysokości: opisy osi, kształt linii i wskazany punkt.

const LABEL_GAP = 5
const TOOLTIP_OFFSET = 10

const round = (value) => Math.round(value * 1000) / 1000

/** Zakres osi wysokości: zapas z obu stron, ale zapas nie schodzi poniżej poziomu morza. */
export function elevationDomain(profile) {
  const elevations = profile.map((point) => point.elevation)
  const min = Math.min(...elevations)
  const max = Math.max(...elevations)
  const padding = Math.max(5, (max - min) * 0.08)
  const bottom = Math.min(Math.max(0, Math.floor(min - padding)), Math.floor(min))
  return [bottom, Math.ceil(max + padding)]
}

/** Do pięciu opisów co okrągły krok od dołu zakresu; górna granica jest zawsze ostatnia. */
export function elevationTicks([min, max]) {
  if (!(max > min)) return [min]
  const rough = (max - min) / 4
  const unit = rough < 10 ? 1 : 10 ** (Math.floor(Math.log10(rough)) + 1) / 20
  const step = Math.ceil(rough / unit) * unit
  const ticks = []
  for (let value = min; value < max; value += step) ticks.push(value)
  return [...ticks, max]
}

/** Punkty leżą w równych odstępach (według kolejności, nie kilometrów). */
export function indexToX(index, count, { left, width }) {
  return count > 1 ? left + (index / (count - 1)) * width : left + width / 2
}

/** Punkt najbliższy wskazaniu albo null, gdy wskazanie jest poza polem wykresu. */
export function pointAt(x, y, count, plot) {
  const inside = x >= plot.left && x <= plot.left + plot.width && y >= plot.top && y <= plot.top + plot.height
  if (!inside || count < 1) return null
  const position = ((x - plot.left) / plot.width) * (count - 1)
  return Math.max(0, Math.ceil(position - 0.5))
}

/**
 * Wybiera opisy, które mieszczą się między 0 a `end` bez nachodzenia na siebie.
 * `ticks` rosną według `at`; skrajne opisy są dosuwane do środka (`labelAt`), żeby nic ich nie ucięło.
 */
export function fitLabels(ticks, sizeOf, end, keepLast = false) {
  const shown = []
  let from = 0
  let to = end
  let tail = null
  if (keepLast && ticks.length > 1) {
    const tick = ticks[ticks.length - 1]
    const half = sizeOf(tick) / 2
    const labelAt = Math.min(tick.at, to - half)
    if (labelAt - half >= from) {
      tail = { ...tick, labelAt }
      to = labelAt - half - LABEL_GAP
    }
  }
  const rest = keepLast && ticks.length > 1 ? ticks.slice(0, -1) : ticks
  rest.forEach((tick, index) => {
    if (tick.at < from || tick.at > to) return
    const half = sizeOf(tick) / 2
    const labelAt = index === 0 ? Math.max(tick.at, from + half) : tick.at
    if (labelAt - half < from || labelAt + half > to) return
    shown.push({ ...tick, labelAt })
    from = labelAt + half + LABEL_GAP
  })
  return tail ? [...shown, tail] : shown
}

const sign = (value) => (value < 0 ? -1 : 1)

/** Gładka linia, która nie wychodzi ponad ani poniżej punktów (monotoniczna, metoda Steffena). */
export function monotonePath(points) {
  if (points.length === 0) return ''
  const [first] = points
  const start = `M${round(first.x)},${round(first.y)}`
  if (points.length === 1) return start
  if (points.length === 2) return `${start}L${round(points[1].x)},${round(points[1].y)}`

  const slope = (i) => (points[i + 1].y - points[i].y) / (points[i + 1].x - points[i].x)
  const last = points.length - 1
  const tangents = points.map((point, i) => {
    if (i === 0 || i === last) return 0
    const before = point.x - points[i - 1].x
    const after = points[i + 1].x - point.x
    const s0 = slope(i - 1)
    const s1 = slope(i)
    const mean = (s0 * after + s1 * before) / (before + after)
    return (sign(s0) + sign(s1)) * Math.min(Math.abs(s0), Math.abs(s1), 0.5 * Math.abs(mean))
  })
  tangents[0] = (3 * slope(0) - tangents[1]) / 2
  tangents[last] = (3 * slope(last - 1) - tangents[last - 1]) / 2

  return points.slice(1).reduce((path, end, i) => {
    const begin = points[i]
    const third = (end.x - begin.x) / 3
    const c1 = `${round(begin.x + third)},${round(begin.y + third * tangents[i])}`
    const c2 = `${round(end.x - third)},${round(end.y - third * tangents[i + 1])}`
    return `${path}C${c1},${c2},${round(end.x)},${round(end.y)}`
  }, start)
}

function placeAlong(at, size, start, length) {
  const after = at + TOOLTIP_OFFSET
  return Math.max(after + size > start + length ? at - size - TOOLTIP_OFFSET : after, start)
}

/** Dymek po prawej i poniżej wskazania; gdy brakuje miejsca, po drugiej stronie, zawsze w polu wykresu. */
export function tooltipPosition(at, box, plot) {
  return {
    x: placeAlong(at.x, box.width, plot.left, plot.width),
    y: placeAlong(at.y, box.height, plot.top, plot.height),
  }
}
