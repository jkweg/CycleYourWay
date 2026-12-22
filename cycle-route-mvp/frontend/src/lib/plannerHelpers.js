import { isNetworkError, NETWORK_ERROR_MESSAGE } from './userMessages'

let viaStopSequentialId = 0

// Middle of a route's bounding box, to re-frame the map once the route is gone.
export function routeCenter(geojson) {
  let minLat = Infinity
  let maxLat = -Infinity
  let minLng = Infinity
  let maxLng = -Infinity
  const visit = (coords) => {
    if (!Array.isArray(coords)) return
    if (typeof coords[0] === 'number') {
      const [lng, lat] = coords
      if (Number.isFinite(lat) && Number.isFinite(lng)) {
        minLat = Math.min(minLat, lat)
        maxLat = Math.max(maxLat, lat)
        minLng = Math.min(minLng, lng)
        maxLng = Math.max(maxLng, lng)
      }
      return
    }
    coords.forEach(visit)
  }
  geojson?.features?.forEach((feature) => visit(feature?.geometry?.coordinates))
  if (!Number.isFinite(minLat)) return null
  return { lat: (minLat + maxLat) / 2, lng: (minLng + maxLng) / 2 }
}

export function createViaStop(point = null, input = '') {
  viaStopSequentialId += 1
  const id =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `via-${viaStopSequentialId}`
  return { id, point, input }
}

export function isMissingColumnError(message) {
  const text = String(message || '').toLowerCase()
  return (
    text.includes('is_public') ||
    text.includes('schema cache') ||
    (text.includes('column') && text.includes('does not exist'))
  )
}

export function polishSaveError(message) {
  const text = String(message || '')
  if (isNetworkError({ message: text })) return NETWORK_ERROR_MESSAGE
  if (/check constraint/i.test(text)) {
    return 'Trasa przekracza limity zapisu (długość nazwy, tagi lub rozmiar trasy).'
  }
  if (/policy|permission|rls/i.test(text)) {
    return 'Brak uprawnień do zapisu trasy — uruchom supabase/schema.sql (polityki INSERT/SELECT).'
  }
  if (/is_public/i.test(text) || isMissingColumnError(text)) {
    return 'Schemat bazy jest nieaktualny — uruchom supabase/schema.sql w SQL Editor.'
  }
  if (/jwt|session|auth/i.test(text)) {
    return 'Sesja wygasła. Zaloguj się ponownie i spróbuj zapisać trasę.'
  }
  return text || 'Nie udało się zapisać trasy.'
}
