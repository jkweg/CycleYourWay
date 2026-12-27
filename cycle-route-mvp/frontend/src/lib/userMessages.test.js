import { describe, expect, it } from 'vitest'
import {
  BAD_RESPONSE_MESSAGE,
  NETWORK_ERROR_MESSAGE,
  RATE_LIMIT_MESSAGE,
  SESSION_MESSAGE,
  toUserMessage,
} from './userMessages'

describe('user-facing error messages (R28)', () => {
  it('translates browser network failures (Chrome, Firefox, Safari)', () => {
    expect(toUserMessage(new TypeError('Failed to fetch'), 'x')).toBe(NETWORK_ERROR_MESSAGE)
    expect(toUserMessage(new TypeError('NetworkError when attempting to fetch resource.'), 'x')).toBe(NETWORK_ERROR_MESSAGE)
    expect(toUserMessage(new TypeError('Load failed'), 'x')).toBe(NETWORK_ERROR_MESSAGE)
  })

  it('hides HTML error pages parsed as JSON', () => {
    expect(toUserMessage(new SyntaxError("Unexpected token '<', \"<!DOCTYPE \"... is not valid JSON"), 'x'))
      .toBe(BAD_RESPONSE_MESSAGE)
  })

  it('names rate limits and expired sessions in Polish', () => {
    expect(toUserMessage(new Error('Request rate limit reached'), 'x')).toBe(RATE_LIMIT_MESSAGE)
    expect(toUserMessage(new Error('Too Many Requests'), 'x')).toBe(RATE_LIMIT_MESSAGE)
    expect(toUserMessage(new Error('JWT expired'), 'x')).toBe(SESSION_MESSAGE)
  })

  it.each([
    'Failed to geocode address.',
    'Route request failed.',
    'Internal Server Error',
    'canceling statement due to statement timeout',
    'new row violates row-level security policy for table "saved_routes"',
    'Brak kolumny tags — uruchom zaktualizowany supabase/schema.sql.',
    '{}',
  ])('replaces technical text: %s', (message) => {
    expect(toUserMessage(new Error(message), 'Nie udało się.')).toBe('Nie udało się.')
  })

  it.each([
    'Zbyt wiele zapytań. Spróbuj ponownie za chwilę.',
    'Nieprawidłowy e-mail lub hasło.',
    'Nazwa jest za krótka.',
    'Limit usługi mapowej został osiągnięty. Spróbuj ponownie później.',
  ])('keeps Polish text: %s', (message) => {
    expect(toUserMessage(new Error(message), 'x')).toBe(message)
  })

  it('keeps server/app messages and falls back when empty', () => {
    expect(toUserMessage(new Error('Trasa jest zbyt długa dla tego trybu.'), 'x')).toBe('Trasa jest zbyt długa dla tego trybu.')
    expect(toUserMessage(new Error(''), 'Nie udało się.')).toBe('Nie udało się.')
    expect(toUserMessage(null, 'Nie udało się.')).toBe('Nie udało się.')
  })
})
