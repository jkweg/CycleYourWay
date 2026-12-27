// Pictures and colours of the painted look: stickers, postage stamps, postcards and bushes.
import kask from '../assets/planer/s-kask.webp'
import mapa from '../assets/planer/s-mapa.webp'
import kubek from '../assets/planer/s-kubek.webp'
import dzwonek from '../assets/planer/s-dzwonek.webp'
import mak from '../assets/planer/s-mak.webp'
import jablko from '../assets/planer/s-jablko.webp'
import motyl from '../assets/planer/s-motyl.webp'
import krzakJagody from '../assets/planer/k-jagody.webp'
import krzakJalowiec from '../assets/planer/k-jalowiec.webp'
import krzakKwiat from '../assets/planer/k-kwiat.webp'
import trawa from '../assets/planer/k-trawa.webp'
import brzozy from '../assets/planer/w-brzozy.webp'
import droga from '../assets/planer/w-droga.webp'
import hala from '../assets/planer/w-hala.webp'
import jezioro from '../assets/planer/w-jezioro.webp'
import maki from '../assets/planer/w-maki.webp'
import mostek from '../assets/planer/w-mostek.webp'
import swierki from '../assets/planer/w-swierki.webp'
import wies from '../assets/planer/w-wies.webp'

/** Pictures in the coloured headers. */
export const STICKERS = { kask, mapa, kubek }
/** Stamp pictures with their paper colour, for favourite routes. */
export const STAMPS = [
  [kask, '#b5cf6b'],
  [dzwonek, '#7ecefd'],
  [kubek, '#f6b8b0'],
  [mak, '#b9e4fb'],
  [jablko, '#f0cf8e'],
  [motyl, '#cfe08f'],
]
const VIEWS = [droga, mostek, jezioro, brzozy, wies, swierki, maki, hala]
export const RIDE_STYLE_COLORS = { road: '#7ecefd', gravel: '#dda15e', mtb: '#b5cf6b', city: '#f6b8b0', trekking: '#f08a72' }

// The same route always gets the same picture and stamp.
function hash(value) {
  let h = 2166136261
  for (const c of String(value)) h = Math.imul(h ^ c.charCodeAt(0), 16777619)
  h ^= h >>> 13
  h = Math.imul(h, 0x5bd1e995)
  return (h ^ (h >>> 15)) >>> 0
}
const spread = (ids, count, shift) =>
  ids.reduce((list, id) => {
    const n = (hash(id) >>> shift) % count
    return [...list, n === list.at(-1) ? (n + 1) % count : n] // no twins next to each other
  }, [])
export const viewsFor = (ids) => spread(ids, VIEWS.length, 0).map((n) => VIEWS[n])
export const stampsFor = (ids) => spread(ids, STAMPS.length, 5)

export const BUSHES = { jagody: krzakJagody, jalowiec: krzakJalowiec, kwiat: krzakKwiat, trawa }
