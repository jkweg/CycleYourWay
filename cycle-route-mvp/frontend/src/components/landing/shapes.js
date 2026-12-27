// Drawings of the landing page that are computed instead of stored: the loop map,
// the sample routes, the height profile, contour lines, stamp edges and the phone map.

export const clamp = (value, min = 0, max = 1) => (value < min ? min : value > max ? max : value)
export const mix = (a, b, t) => a + (b - a) * t
export const progress = (value, from, to) => clamp((value - from) / (to - from))
export const smooth = (t) => t * t * (3 - 2 * t)

const line = (points) => `M${points.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join('L')}`
const tree = (x, y, size = 1) => `M${x} ${y - 17 * size}l${11 * size} ${27 * size}h${-22 * size}z`

/* ---- Loop map: a grid of crossroads. A loop is always the outline of neighbouring
   blocks, so it follows the roads at every length. ---- */

const CROSSROADS = [
  [[75, 85], [190, 60], [300, 88], [420, 52], [530, 92]],
  [[62, 195], [165, 172], [272, 188], [452, 165], [542, 212]],
  [[48, 312], [182, 296], [288, 326], [474, 312], [556, 330]],
  [[78, 432], [188, 402], [312, 428], [428, 408], [552, 446]],
  [[58, 545], [176, 518], [305, 548], [420, 518], [528, 552]],
]
const LAST_ROAD = CROSSROADS.length - 1
const ROAD_WIDTHS = { h1: 9, h3: 8, v2: 9, v0: 5, h0: 5, v4: 5 }
const DEFAULT_ROAD_WIDTH = 7

const beyond = (a, b) => [a[0] * 2 - b[0], a[1] * 2 - b[1]]
const extended = (points) => [beyond(points[0], points[1]), ...points, beyond(points[4], points[3])]
const mapRows = CROSSROADS.map(extended)
const mapColumns = CROSSROADS[0].map((_, column) => extended(CROSSROADS.map((row) => row[column])))

/** Smooth piece of a road between crossroads `i` and `i + 1` (Catmull-Rom spline). */
function roadPiece(road, i) {
  const a = road[i - 1]
  const b = road[i]
  const c = road[i + 1]
  const d = road[i + 2]
  return Array.from({ length: 13 }, (_, step) => {
    const t = step / 12
    const at = (axis) =>
      0.5 *
      (2 * b[axis] +
        (c[axis] - a[axis]) * t +
        (2 * a[axis] - 5 * b[axis] + 4 * c[axis] - d[axis]) * t * t +
        (3 * b[axis] - a[axis] - 3 * c[axis] + d[axis]) * t * t * t)
    return [at(0), at(1)]
  })
}

// Keys: h<row><column> runs right from a crossroads, v<row><column> runs down from it.
const pieces = {}
for (let road = 0; road <= LAST_ROAD; road++) {
  for (let i = 0; i < LAST_ROAD; i++) {
    pieces[`h${road}${i}`] = roadPiece(mapRows[road], i + 1)
    pieces[`v${i}${road}`] = roadPiece(mapColumns[road], i + 1)
  }
}

function roadsByWidth() {
  const byWidth = {}
  const add = (road, d) => {
    const width = ROAD_WIDTHS[road] || DEFAULT_ROAD_WIDTH
    byWidth[width] = (byWidth[width] || '') + d
  }
  for (const [key, points] of Object.entries(pieces)) {
    add(key[0] === 'h' ? key.slice(0, 2) : `v${key[2]}`, line(points))
  }
  const ends = (road, points) => add(road, `M${points[1]}L${points[0]}M${points[5]}L${points[6]}`)
  mapRows.forEach((points, i) => ends(`h${i}`, points))
  mapColumns.forEach((points, i) => ends(`v${i}`, points))
  return Object.entries(byWidth).map(([width, d]) => ({ width, d }))
}

const MAP_TREES = [
  [100, 258], [122, 276], [84, 284], [112, 346], [136, 362], [232, 498], [256, 512], [486, 372], [510, 388],
  [466, 390], [355, 124], [378, 136], [226, 122], [368, 472], [240, 250], [500, 258], [120, 478],
]
const treesWhere = (dark) =>
  MAP_TREES.filter((_, i) => (i % 3 === 0) === dark)
    .map(([x, y]) => tree(x, y))
    .join('')

export const LOOP_MAP = {
  roads: roadsByWidth(),
  trees: [
    { fill: '#606c38', d: treesWhere(false) },
    { fill: '#4c5a2b', d: treesWhere(true) },
  ],
  start: CROSSROADS[4][2],
}

/* Each next loop takes in one more block; the start stays on its outline. */
const START_CROSSROADS = '4,2'
const BLOCK_ORDER = ['32', '31', '21', '22', '23', '33', '12', '11', '20', '30', '10', '13', '01', '02', '03', '00']
const loops = []
{
  const outline = new Map()
  for (const [row, column] of BLOCK_ORDER.map((block) => [...block].map(Number))) {
    const sides = [
      { key: `h${row}${column}`, forward: true, from: [row, column], to: [row, column + 1] },
      { key: `v${row}${column + 1}`, forward: true, from: [row, column + 1], to: [row + 1, column + 1] },
      { key: `h${row + 1}${column}`, forward: false, from: [row + 1, column + 1], to: [row + 1, column] },
      { key: `v${row}${column}`, forward: false, from: [row + 1, column], to: [row, column] },
    ]
    for (const side of sides) {
      // A side shared by two blocks is inside the loop, not on its outline.
      if (outline.has(side.key)) outline.delete(side.key)
      else outline.set(side.key, side)
    }
    const nextFrom = new Map([...outline.values()].map((side) => [String(side.from), side]))
    const loop = []
    let at = START_CROSSROADS
    do {
      const side = nextFrom.get(at)
      loop.push(side.key + (side.forward ? '+' : '-'))
      at = String(side.to)
    } while (at !== START_CROSSROADS)
    loops.push(loop)
  }
}

const pointsOf = (loop) =>
  loop.flatMap((step) => {
    const points = pieces[step.slice(0, 3)]
    return step[3] === '+' ? points : [...points].reverse()
  })

function resample(points, count) {
  return Array.from({ length: count }, (_, i) => {
    const position = (i / (count - 1)) * (points.length - 1)
    const index = Math.min(points.length - 2, Math.floor(position))
    const a = points[index]
    const b = points[index + 1]
    return [mix(a[0], b[0], position - index), mix(a[1], b[1], position - index)]
  })
}

/** Which loop (0-15) shows the given distance. */
export const loopLevel = (km) => Math.round(((km - 5) / 195) ** 0.6 * (loops.length - 1))

/** Outline of the loop; a fractional level is a shape between two loops. */
export function loopPath(level) {
  const index = Math.min(loops.length - 1, Math.floor(level))
  const t = level - index
  if (t < 0.001) return `${line(pointsOf(loops[index]))}Z`
  const a = loops[index]
  const b = loops[index + 1]
  let head = 0
  let tail = 0
  while (head < a.length && a[head] === b[head]) head++
  while (tail < a.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++
  const from = resample(pointsOf(a.slice(head, a.length - tail)), 40)
  const to = resample(pointsOf(b.slice(head, b.length - tail)), 40)
  return `${line([
    ...pointsOf(a.slice(0, head)),
    ...from.map((point, i) => [mix(point[0], to[i][0], t), mix(point[1], to[i][1], t)]),
    ...pointsOf(a.slice(a.length - tail)),
  ])}Z`
}

/* ---- Sample routes painted on the opening view, from the shortest ---- */

export const SAMPLE_ROUTES = [
  {
    km: 8,
    points: [
      [940, 690], [1030, 673], [1130, 668], [1215, 664], [1262, 680], [1190, 700], [1070, 708], [950, 718],
      [830, 722], [762, 712], [840, 697],
    ],
  },
  {
    km: 42,
    points: [
      [940, 690], [820, 676], [700, 672], [628, 640], [608, 607], [690, 597], [790, 585], [860, 574], [1000, 570],
      [1110, 586], [1240, 602], [1300, 622], [1250, 652], [1120, 672], [1030, 680],
    ],
  },
  {
    km: 78,
    points: [
      [940, 690], [1060, 682], [1200, 664], [1310, 628], [1290, 578], [1190, 548], [1080, 520], [1000, 470],
      [930, 400], [868, 446], [800, 496], [690, 532], [560, 552], [560, 600], [640, 652], [790, 684],
    ],
  },
]

/** Closed smooth curve through all points. */
export function routePath(points) {
  const at = (i) => points[(i + points.length) % points.length]
  return points.reduce((d, b, i) => {
    const a = at(i - 1)
    const c = at(i + 1)
    const e = at(i + 2)
    const first = `${b[0] + (c[0] - a[0]) / 6} ${b[1] + (c[1] - a[1]) / 6}`
    const second = `${c[0] - (e[0] - b[0]) / 6} ${c[1] - (e[1] - b[1]) / 6}`
    return `${d}C${first} ${second} ${c[0]} ${c[1]}`
  }, `M${points[0]}`)
}

/* ---- Height profile in the forest (viewBox 400 x 110) ---- */

const HEIGHTS = [70, 64, 58, 60, 50, 42, 46, 38, 30, 34, 28, 22, 24, 20, 26, 38, 52, 60, 56, 46]

export function profileY(t) {
  const position = clamp(t) * (HEIGHTS.length - 1)
  const index = Math.min(HEIGHTS.length - 2, Math.floor(position))
  return 104 - mix(HEIGHTS[index], HEIGHTS[index + 1], smooth(position - index)) * 1.35
}

export const PROFILE_LINE = Array.from(
  { length: 101 },
  (_, i) => `${i ? 'L' : 'M'}${i * 4} ${profileY(i / 100).toFixed(1)}`,
).join('')
export const PROFILE_AREA = `${PROFILE_LINE}V110H0Z`

/* ---- Contour lines on the coloured backgrounds (viewBox 1440 x 810) ---- */

export function contourLines(variant) {
  const hills = [
    [180 + variant * 90, 150, 1],
    [1240 - variant * 110, 640, 1.25],
    [260, 760 - variant * 60, 0.8],
    [1130, 90 + variant * 40, 0.75],
  ]
  const corners = 9
  let d = ''
  hills.forEach(([x, y, size], hill) => {
    for (let ring = 1; ring <= 6; ring++) {
      const points = Array.from({ length: corners }, (_, i) => {
        const angle = (i / corners) * 6.283
        const wobble =
          1 + 0.2 * Math.sin(i * 2.1 + hill * 1.7 + variant) + 0.09 * Math.sin(i * 3.7 + ring * 0.35)
        const radius = size * ring * 36 * wobble
        return [x + Math.cos(angle) * radius * 1.35, y + Math.sin(angle) * radius]
      })
      const middle = (a, b) => `${((a[0] + b[0]) / 2).toFixed(1)} ${((a[1] + b[1]) / 2).toFixed(1)}`
      d += `M${middle(points[0], points[corners - 1])}`
      points.forEach((point, i) => {
        d += `Q${point[0].toFixed(1)} ${point[1].toFixed(1)} ${middle(point, points[(i + 1) % corners])}`
      })
    }
  })
  return d
}

/* ---- Perforated edge of a stamp, 88 x 99 px ---- */

export const STAMP_EDGE = `path("M0 0${'h3a2.5 2.5 0 0 0 5 0h3'.repeat(8)}${'v3a2.5 2.5 0 0 0 0 5v3'.repeat(9)}${
  'h-3a2.5 2.5 0 0 0-5 0h-3'.repeat(8)}${'v-3a2.5 2.5 0 0 0 0-5v-3'.repeat(9)}Z")`

/* ---- Map on the phone ---- */

const WOOD = '#b5cf6b'
const FIELD = '#c6da82'
const LAKE = '#a8dcf5'
const PHONE_BLOCKS = [
  [-260, -250, 200, 190, WOOD], [70, -280, 230, 240, FIELD], [-300, -620, 270, 220, FIELD],
  [60, -690, 230, 290, WOOD], [390, -800, 260, 330, LAKE], [390, -420, 240, 260, FIELD],
  [40, -1060, 250, 300, FIELD], [410, -1060, 140, 120, WOOD], [650, -1080, 260, 260, WOOD],
  [380, -1460, 180, 300, WOOD], [650, -1500, 240, 320, FIELD], [60, -1480, 240, 330, WOOD],
  [-260, -20, 220, 240, FIELD], [70, 20, 230, 240, WOOD],
]

export const PHONE_MAP = {
  blocks: PHONE_BLOCKS.map(([x, y, width, height, fill]) => ({ x, y, width, height, fill })),
  trees: PHONE_BLOCKS.filter((block) => block[4] === WOOD)
    .flatMap(([x, y, width, height]) =>
      Array.from({ length: 5 }, (_, i) =>
        tree(x + 40 + ((i * 53) % (width - 70)), y + 50 + ((i * 71) % (height - 80)), 1.3),
      ),
    )
    .join(''),
  roads: 'M-900-340H1500M0 700V-1900M340 500V-2100M-900-900H1500M600 200V-2100M-900-1100H1500M-900-720H340',
  planned: 'M0 60V-300Q0-340 40-340H300Q340-340 340-380V-860Q340-900 380-900H560Q600-900 600-940V-1700',
  detour: 'M340-900V-1060Q340-1100 380-1100H560Q600-1100 600-1140V-1200',
  /** The way really ridden: the planned route, then past the missed turn and back. */
  ridden: 'M0 60V-300Q0-340 40-340H300Q340-340 340-380V-1060Q340-1100 380-1100H560Q600-1100 600-1140V-1700',
}

/* ---- Altimeter (viewBox 30 x 272), always going down ---- */

export const DESCENT_LINE =
  'M5 0 9 22 7 40 15 70 12 92 20 124 17 150 24 186 20 206 27 236 25 272'

/* ---- Positions along a line ---- */

const CURVE_PARTS = 24

/**
 * Length of a path and the point at any distance along it. The browser can tell this too,
 * but it measures the whole path again for each point, which stops a slow phone for 0.4 s.
 * @param {string} d path of absolute M, L, H, V and Q commands
 */
export function measurePath(d) {
  const points = []
  const lineTo = (x, y) => {
    const last = points.at(-1)
    points.push({ x, y, distance: last ? last.distance + Math.hypot(x - last.x, y - last.y) : 0 })
  }
  for (const [, command, list] of d.matchAll(/([A-Z])([^A-Z]*)/g)) {
    const numbers = (list.match(/-?[\d.]+/g) || []).map(Number)
    const from = points.at(-1)
    if (command === 'H') lineTo(numbers[0], from.y)
    else if (command === 'V') lineTo(from.x, numbers[0])
    else if (command === 'Q') {
      const [cx, cy, x, y] = numbers
      for (let i = 1; i <= CURVE_PARTS; i++) {
        const t = i / CURVE_PARTS
        lineTo(mix(mix(from.x, cx, t), mix(cx, x, t), t), mix(mix(from.y, cy, t), mix(cy, y, t), t))
      }
    } else if (command === 'M' || command === 'L') {
      for (let i = 0; i < numbers.length; i += 2) lineTo(numbers[i], numbers[i + 1])
    } else throw new Error(`measurePath: ${command}`)
  }
  const { distance: length } = points.at(-1)
  return {
    length,
    at(distance) {
      const next = Math.max(1, points.findIndex((point) => point.distance >= Math.min(distance, length)))
      const a = points[next - 1]
      const b = points[next]
      const t = progress(distance, a.distance, b.distance)
      return { x: mix(a.x, b.x, t), y: mix(a.y, b.y, t) }
    },
  }
}
