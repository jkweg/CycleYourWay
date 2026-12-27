// Painted decorations shared by the planner and the app's windows. None of them takes clicks.
import { IconArrowRight, IconPlus } from '@tabler/icons-react'
import { BUSHES, STAMPS, STICKERS } from '../../lib/ornaments'

const EDGE = (() => {
  let d = 'M0 0'
  for (let i = 0; i < 6; i += 1) d += 'h2a1.5 1.5 0 0 0 3 0h2'
  for (let i = 0; i < 7; i += 1) d += 'v2a1.5 1.5 0 0 0 0 3v2'
  for (let i = 0; i < 6; i += 1) d += 'h-2a1.5 1.5 0 0 0-3 0h-2'
  for (let i = 0; i < 7; i += 1) d += 'v-2a1.5 1.5 0 0 0 0-3v-2'
  return `path("${d}Z")`
})()

/** Favourite mark: a postage stamp when on, an empty place for one when off. */
export function Stamp({ kind = 0, on }) {
  const [image, color] = STAMPS[kind]
  return (
    <span aria-hidden="true" className="cyw-stamp" data-on={on}>
      <span className="cyw-stamp__slot">
        <IconPlus size={15} stroke={2.2} />
      </span>
      <span className="cyw-stamp__mark">
        <span className="cyw-stamp__paper" style={{ clipPath: EDGE }}>
          <span className="cyw-stamp__tile" style={{ background: color }}>
            <img src={image} alt="" width="30" height="32" draggable="false" />
          </span>
        </span>
      </span>
    </span>
  )
}

const CONTOURS = (() => {
  let d = ''
  ;[[330, 36, 0.62], [60, 130, 0.7], [205, -14, 0.42]].forEach(([x, y, z], j) => {
    for (let q = 1; q <= 5; q += 1) {
      const n = 9
      const p = []
      for (let i = 0; i < n; i += 1) {
        const a = (i / n) * 6.283
        const r = z * q * 27 * (1 + 0.2 * Math.sin(i * 2.1 + j * 1.7) + 0.09 * Math.sin(i * 3.7 + q * 0.35))
        p.push([x + Math.cos(a) * r * 1.35, y + Math.sin(a) * r])
      }
      const mid = (a, b) => `${((a[0] + b[0]) / 2).toFixed(1)} ${((a[1] + b[1]) / 2).toFixed(1)}`
      d += `M${mid(p[0], p[n - 1])}`
      for (let i = 0; i < n; i += 1) d += `Q${p[i][0].toFixed(1)} ${p[i][1].toFixed(1)} ${mid(p[i], p[(i + 1) % n])}`
    }
  })
  return d
})()

/** Contour lines like on a map. `dark` draws them light and thin over a dark full-screen background. */
export function Contours({ className = '', dark = false }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 416 150"
      preserveAspectRatio="xMidYMid slice"
      className={`pointer-events-none absolute inset-0 h-full w-full ${className}`}
    >
      <path
        d={CONTOURS}
        fill="none"
        stroke={dark ? '#fefae0' : '#283618'}
        strokeOpacity={dark ? '.09' : '.13'}
        strokeWidth="1.5"
        vectorEffect={dark ? 'non-scaling-stroke' : undefined}
      />
    </svg>
  )
}

/** Lower edge of the coloured header: the same soft wave as between homepage chapters. */
export function Wave({ color }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 416 18"
      preserveAspectRatio="none"
      className="pointer-events-none absolute inset-x-0 -bottom-px h-[18px] w-full"
    >
      <path d="M0 10C52 1 98 1 150 8S256 19 312 11 386 3 416 7V18H0Z" fill={color} />
    </svg>
  )
}

/**
 * Decoration of a coloured header: contour lines, the wavy lower edge and one sticker.
 *
 * @param {{ edge?: string, sticker?: 'kask' | 'mapa' | 'kubek', stickerClassName?: string }} props
 */
export function HeaderArt({ edge = '#fefae0', sticker, stickerClassName = '' }) {
  return (
    <>
      <Contours />
      <Wave color={edge} />
      {sticker && (
        <img
          src={STICKERS[sticker]}
          alt=""
          draggable="false"
          className={`pointer-events-none absolute object-contain ${stickerClassName}`}
        />
      )}
    </>
  )
}

/** The round arrow at the end of the main button. */
export function GoCircle({ busy = false }) {
  return (
    <span aria-hidden="true" className="cyw-main__go">
      {busy ? (
        <span className="h-4 w-4 animate-spin rounded-full border-2 border-wine/25 border-t-wine [animation-duration:0.65s]" />
      ) : (
        <IconArrowRight size={20} stroke={2.4} />
      )}
    </span>
  )
}

/** A small painted bush that pops out from behind an edge. Decoration only: never takes clicks. */
export function Bush({ kind, className = '', delay = 0, flip = false }) {
  return (
    <span
      aria-hidden="true"
      className={`cyw-bush ${className}`}
      style={{ '--d': `${delay}ms`, scale: flip ? '-1 1' : undefined }}
    >
      <img src={BUSHES[kind]} alt="" draggable="false" />
    </span>
  )
}

/** Both lower corners of the desktop planner. */
export function CornerBushes() {
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-[31] hidden overflow-hidden md:block">
      <Bush kind="trawa" delay={420} className="bottom-[-34px] left-[74px] w-[104px] min-[1800px]:left-[140px] min-[1800px]:w-[116px]" />
      <Bush kind="jagody" delay={250} className="bottom-[-22px] left-[-66px] w-[172px] min-[1800px]:left-[-106px] min-[1800px]:w-[264px]" />
      <Bush kind="kwiat" delay={470} className="bottom-[-30px] right-[70px] w-[96px] min-[1800px]:right-[132px] min-[1800px]:w-[112px]" />
      <Bush kind="jalowiec" delay={320} className="bottom-[-18px] right-[-82px] w-[176px] min-[1800px]:right-[-104px] min-[1800px]:w-[272px]" />
    </div>
  )
}
