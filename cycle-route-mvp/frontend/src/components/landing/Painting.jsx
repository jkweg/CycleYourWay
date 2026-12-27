import cloudOne from '../../assets/landing/cloud-1.avif'
import cloudTwo from '../../assets/landing/cloud-2.avif'
import cyclist from '../../assets/landing/cyclist.avif'
import cyclistSmall from '../../assets/landing/cyclist-small.avif'
import evening from '../../assets/landing/evening.avif'
import eveningTall from '../../assets/landing/evening-tall.avif'
import forest from '../../assets/landing/forest.avif'
import forestSmall from '../../assets/landing/forest-small.avif'
import meadow from '../../assets/landing/meadow.avif'
import meadowTall from '../../assets/landing/meadow-tall.avif'
import { OPENING_PICTURE, UPRIGHT } from './opening'

const PHONE = '(max-width: 600px)'
const wide = { width: 2200, height: 1238 }
const tall = { media: UPRIGHT, width: 1100, height: 1238 }

const PAINTINGS = {
  mountains: { src: OPENING_PICTURE.wide, ...wide, small: { src: OPENING_PICTURE.tall, ...tall } },
  meadow: { src: meadow, ...wide, small: { src: meadowTall, ...tall } },
  evening: { src: evening, ...wide, small: { src: eveningTall, ...tall } },
  forest: {
    src: forest,
    width: 3600,
    height: 900,
    small: { src: forestSmall, media: PHONE, width: 2880, height: 720 },
  },
  cyclist: {
    src: cyclist,
    width: 836,
    height: 766,
    small: { src: cyclistSmall, media: PHONE, width: 480, height: 440 },
  },
  cloudOne: { src: cloudOne, width: 653, height: 278 },
  cloudTwo: { src: cloudTwo, width: 494, height: 236 },
}

/**
 * One painted layer.
 * @param {{
 *   name: keyof typeof PAINTINGS,
 *   alt?: string,
 *   className?: string,
 *   load?: 'first' | 'now' | 'later',
 * }} props `first` is for the largest picture of the opening view, `later` for all below it.
 */
export default function Painting({ name, alt = '', className, load = 'later' }) {
  const { src, width, height, small } = PAINTINGS[name]
  const image = (
    <img
      loading={load === 'later' ? 'lazy' : 'eager'}
      fetchPriority={load === 'first' ? 'high' : 'auto'}
      decoding="async"
      className={className}
      src={src}
      width={width}
      height={height}
      alt={alt}
      draggable={false}
    />
  )
  if (!small) return image
  return (
    <picture>
      <source media={small.media} srcSet={small.src} width={small.width} height={small.height} />
      {image}
    </picture>
  )
}
