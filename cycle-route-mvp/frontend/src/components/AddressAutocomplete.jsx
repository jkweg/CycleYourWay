import { useEffect, useRef, useState } from 'react'
import { IconRefresh } from '@tabler/icons-react'
import { API_BASE, fetchApi } from '../api'
import { Spinner } from './ui/controls'
import { pushAddressHistory, readAddressHistory } from '../lib/addressHistory'
import { SERVER_START_MESSAGE, toUserMessage } from '../lib/userMessages'
import { useWaitedFor } from '../lib/useWaitedFor'
import { ADDRESS_TIMEOUT_MS, withTimeout } from '../lib/withTimeout'

const SEARCH_ERROR = 'Nie udało się wyszukać adresu. Spróbuj ponownie albo wskaż miejsce na mapie.'
const NO_RESULTS = 'Nie znaleziono takiego miejsca. Sprawdź pisownię albo dopisz miejscowość.'

// On a phone the message sits under the field. In the side panel it floats like the suggestions
// while the field has focus, so the search button next to it keeps its height.
const MESSAGE_CLASS =
  'py-1.5 text-[13px] md:absolute md:z-40 md:mt-1.5 md:hidden md:w-full md:rounded-xl md:border md:border-sand ' +
  'md:bg-cream md:px-3.5 md:shadow-lg md:group-focus-within:block'

const numbersIn = (text) => text.toLowerCase().replace(/\b\d{2}-\d{3}\b/g, ' ').match(/\d+\p{L}?/gu) || []

/** "Rynek Główny" for "Rynek Główny 12": the full search may still know the house. */
const lacksNumber = (name, query) => {
  const known = numbersIn(name)
  return numbersIn(query).some((number) => !known.includes(number))
}

function AddressAutocomplete({
  id,
  value,
  onChange,
  onSelect,
  onSubmit,
  placeholder = 'np. Rynek 1, Krosno',
  disabled = false,
  hasBusyButton = false,
}) {
  const [suggestions, setSuggestions] = useState([])
  const [suggestedFor, setSuggestedFor] = useState('')
  const [history, setHistory] = useState(() => readAddressHistory())
  const [isOpen, setIsOpen] = useState(false)
  const [isFetching, setIsFetching] = useState(false)
  const [activeIndex, setActiveIndex] = useState(-1)
  const [showHistory, setShowHistory] = useState(false)
  const [problem, setProblem] = useState(null)
  const [attempt, setAttempt] = useState(0)
  // Search problems matter only for text typed here, not for values set by the
  // map, GPS or a picked suggestion.
  const [typedValue, setTypedValue] = useState(null)
  // The text of the full search that is still running.
  const [submitted, setSubmitted] = useState(null)
  const submitCountRef = useRef(0)
  const wrapperRef = useRef(null)
  const inputRef = useRef(null)
  const debounceRef = useRef(null)
  const isTyped = typedValue === value

  useEffect(() => {
    const query = value.trim()

    if (query.length < 2 || !isTyped) {
      return undefined
    }

    const controller = new AbortController()
    clearTimeout(debounceRef.current)
    debounceRef.current = setTimeout(async () => {
      setIsFetching(true)
      setShowHistory(false)
      setProblem(null)
      try {
        const search = async () => {
          const response = await fetchApi(
            `${API_BASE}/api/geocode?address=${encodeURIComponent(query)}&limit=6&autocomplete=true`,
            { signal: controller.signal },
          )
          const body = await response.json()
          if (!response.ok) throw new Error(body?.error || '')
          return body
        }
        const data = await withTimeout(search(), ADDRESS_TIMEOUT_MS)
        if (controller.signal.aborted) return

        const nextSuggestions = data.results || []
        setSuggestions(nextSuggestions)
        setSuggestedFor(query)
        setIsOpen(nextSuggestions.length > 0)
        setActiveIndex(-1)
        if (nextSuggestions.length === 0) setProblem({ message: NO_RESULTS })
      } catch (searchError) {
        if (controller.signal.aborted) return
        controller.abort()
        setSuggestions([])
        setIsOpen(false)
        setProblem({ message: toUserMessage(searchError, SEARCH_ERROR), canRetry: true })
        setIsFetching(false)
      } finally {
        if (!controller.signal.aborted) setIsFetching(false)
      }
    }, 320)

    return () => {
      clearTimeout(debounceRef.current)
      controller.abort()
    }
  }, [value, attempt, isTyped])

  useEffect(() => {
    const handleClickOutside = (event) => {
      if (wrapperRef.current && !wrapperRef.current.contains(event.target)) {
        setIsOpen(false)
        setShowHistory(false)
        setActiveIndex(-1)
      }
    }

    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  const handleSelect = (result) => {
    const nextHistory = pushAddressHistory(result)
    setHistory(nextHistory)
    onSelect(result)
    setTypedValue(null)
    setSubmitted(null)
    setSuggestions([])
    setIsOpen(false)
    setShowHistory(false)
    setActiveIndex(-1)
  }

  const showRemoteDropdown =
    value.trim().length >= 2 && isOpen && suggestions.length > 0
  const showHistoryDropdown =
    showHistory && history.length > 0 && value.trim().length < 2
  const showDropdown = showRemoteDropdown || showHistoryDropdown
  const dropdownItems = showHistoryDropdown ? history : suggestions
  // While the next answer is on its way, the list still belongs to the previous text.
  const isUpToDate = showHistoryDropdown || suggestedFor === value.trim()

  const handleSubmit = async () => {
    // From now on a late list must not open over the result of the search.
    setTypedValue(null)
    setIsOpen(false)
    setShowHistory(false)
    setActiveIndex(-1)
    submitCountRef.current += 1
    const count = submitCountRef.current
    setSubmitted(value)
    try {
      await onSubmit?.()
    } finally {
      if (count === submitCountRef.current) setSubmitted(null)
    }
  }

  const handleKeyDown = (event) => {
    if (event.key === 'Enter') {
      event.preventDefault()
      const chosen = showDropdown && isUpToDate ? dropdownItems[activeIndex] : null
      const first = showRemoteDropdown && isUpToDate ? suggestions[0] : null
      if (chosen) handleSelect(chosen)
      else if (first && !lacksNumber(first.name, value)) handleSelect(first)
      else handleSubmit()
      return
    }

    if (!showDropdown) return

    if (event.key === 'Escape') {
      setIsOpen(false)
      setShowHistory(false)
      setActiveIndex(-1)
      return
    }

    if (!isUpToDate) return

    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setActiveIndex((current) => (current + 1) % dropdownItems.length)
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      setActiveIndex((current) =>
        current <= 0 ? dropdownItems.length - 1 : current - 1,
      )
    }
  }

  const handleChange = (nextValue) => {
    onChange(nextValue)
    setTypedValue(nextValue)
    setSubmitted(null)
    setProblem(null)
    setActiveIndex(-1)
    if (nextValue.trim().length < 2) {
      setSuggestions([])
      setIsOpen(false)
    }
  }

  const isSearching = isFetching && isTyped && value.trim().length >= 2
  // A point set in the meantime from the map or GPS changes the text and ends the waiting too.
  const isSubmitting = submitted === value && value.trim() !== ''
  const isSlow = useWaitedFor(isSearching || isSubmitting, 5000, isSubmitting ? 'submit' : attempt)
  const typedHere = isTyped && value.trim().length >= 2

  return (
    <div ref={wrapperRef} className="group relative min-w-0 flex-1">
      <input
        ref={inputRef}
        id={id}
        type="text"
        autoComplete="off"
        value={value}
        disabled={disabled}
        onChange={(event) => handleChange(event.target.value)}
        onFocus={() => {
          if (value.trim().length < 2 && history.length > 0) {
            setHistory(readAddressHistory())
            setShowHistory(true)
            setActiveIndex(-1)
          } else if (showRemoteDropdown) {
            setIsOpen(true)
          }
        }}
        onKeyDown={handleKeyDown}
        placeholder={placeholder}
        className="w-full rounded-2xl border-2 border-sand bg-cream px-3.5 py-3 text-base font-medium text-[#283618] outline-none transition placeholder:font-normal placeholder:text-stone-400 hover:border-[#dda15e] focus:border-sage focus:ring-4 focus:ring-sage/20 disabled:bg-[#f1eac4]"
        aria-autocomplete="list"
        aria-expanded={showDropdown}
        aria-controls={showDropdown ? `${id}-suggestions` : undefined}
      />

      {(isSearching || (isSubmitting && !hasBusyButton)) && (
        <span className="pointer-events-none absolute right-3 top-4 text-stone-500">
          <Spinner />
        </span>
      )}

      {isSlow && (
        <p role="status" className={`${MESSAGE_CLASS} text-ink-muted`}>
          {SERVER_START_MESSAGE}
        </p>
      )}
      {typedHere && !isSearching && problem && (
        <div role={problem.canRetry ? 'alert' : 'status'} className={`${MESSAGE_CLASS} font-medium`}>
          <p className={problem.canRetry ? 'text-[#9a2212]' : 'text-ink-muted'}>{problem.message}</p>
          {problem.canRetry && (
            <button
              type="button"
              onClick={() => {
                inputRef.current?.focus()
                setIsFetching(true)
                setAttempt((current) => current + 1)
              }}
              className="press inline-flex h-11 items-center gap-1.5 text-sm font-bold text-ink underline-offset-4 hover:underline"
            >
              <IconRefresh size={16} stroke={2.2} aria-hidden="true" />
              Szukaj ponownie
            </button>
          )}
        </div>
      )}

      {showDropdown && (
        <ul
          id={`${id}-suggestions`}
          role="listbox"
          className="absolute z-50 mt-1.5 max-h-56 w-full overflow-y-auto rounded-xl border border-sand bg-cream py-1.5 shadow-[0_18px_45px_-18px_rgba(40,54,24,0.45)] backdrop-blur"
        >
          {showHistoryDropdown && (
            <li className="px-3 py-1 text-[10px] font-semibold uppercase tracking-wide text-ink-muted">
              Ostatnie
            </li>
          )}
          {dropdownItems.map((suggestion, index) => (
            <li
              key={`${suggestion.name}-${suggestion.lat}-${suggestion.lon}`}
              role="option"
            >
              <button
                type="button"
                aria-selected={index === activeIndex}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => handleSelect(suggestion)}
                className={`block min-h-11 w-full px-3.5 py-2.5 text-left text-sm transition ${
                  index === activeIndex
                    ? 'bg-[#e0eabb] font-semibold text-ink'
                    : 'text-stone-700 hover:bg-[#f1eac4]/80'
                }`}
              >
                {suggestion.name}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

export default AddressAutocomplete
