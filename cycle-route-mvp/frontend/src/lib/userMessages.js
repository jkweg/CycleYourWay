// Turns low-level browser/network errors into Polish messages for the UI.
// Polish server and app messages pass through; English or technical ones give the fallback.
export const NETWORK_ERROR_MESSAGE =
  'Brak połączenia z serwerem. Sprawdź internet i spróbuj ponownie.'
export const BAD_RESPONSE_MESSAGE =
  'Serwer odpowiedział nieprawidłowo. Spróbuj ponownie za chwilę.'
export const RATE_LIMIT_MESSAGE = 'Zbyt wiele prób w krótkim czasie. Odczekaj chwilę i spróbuj ponownie.'
export const TIMEOUT_MESSAGE = 'Serwer nie odpowiada. Sprawdź internet i spróbuj ponownie.'
export const ROUTE_TIMEOUT_MESSAGE =
  'Serwer nie odpowiada. Punkty zostały na mapie. Sprawdź internet i spróbuj ponownie.'
export const SESSION_MESSAGE = 'Sesja wygasła. Zaloguj się ponownie.'
export const UNCONFIRMED_MESSAGE =
  'Serwer nie potwierdził zmiany. Mogła się zapisać: odśwież i sprawdź, zanim spróbujesz ponownie.'
export const SLOW_MESSAGE = 'To trwa dłużej niż zwykle. Jeszcze próbujemy…'
export const SERVER_START_MESSAGE =
  'To trwa dłużej niż zwykle. Serwer mógł się uśpić, a jego start zajmuje nawet minutę. Jeszcze próbujemy…'
// True only for writes that can be repeated safely (see lib/routeSave.js).
export const SAVE_UNCONFIRMED_MESSAGE =
  'Serwer nie potwierdził zapisu, więc nie wiemy, czy trasa się zapisała. Spróbuj ponownie: druga kopia nie powstanie.'

const NETWORK_PATTERN = /Failed to fetch|NetworkError when attempting|Load failed|Network request failed|ERR_INTERNET_DISCONNECTED/i
const BAD_JSON_PATTERN = /Unexpected token|is not valid JSON|JSON\.parse|Unexpected end of JSON/i
const RATE_LIMIT_PATTERN = /too many requests|rate limit/i
const SESSION_PATTERN = /jwt|refresh token|session (missing|expired|not found)/i
const TECHNICAL_PATTERN =
  /supabase|schema|\.sql\b|^\W*$|\b(the|is|not|for|failed|error|request|server|invalid|unable|missing|column|policy|permission|statement|timeout|unexpected)\b/i

export function isNetworkError(error) {
  return NETWORK_PATTERN.test(String(error?.message || ''))
}

export function toUserMessage(error, fallback) {
  const message = String(error?.message || '')
  if (isNetworkError(error)) return NETWORK_ERROR_MESSAGE
  if (error?.name === 'SyntaxError' || BAD_JSON_PATTERN.test(message)) return BAD_RESPONSE_MESSAGE
  if (RATE_LIMIT_PATTERN.test(message)) return RATE_LIMIT_MESSAGE
  if (SESSION_PATTERN.test(message)) return SESSION_MESSAGE
  return TECHNICAL_PATTERN.test(message) ? fallback : message
}
