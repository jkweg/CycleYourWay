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

function AddressAutocomplete({
  id,
  value,
  onChange,
  onSelect,
  onSubmit,
  placeholder = 'np. Rynek 1, Krosno',
  disabled = false,
}) {
  const [suggestions, setSuggestions] = useState([])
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
  const wrapperRef = useRef(null)
  const inputRef = useRef(null)
  const debounceRef = useRef(null)

  useEffect(() => {
    const query = value.trim()

    if (query.length < 2) {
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
  }, [value, attempt])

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
    setSuggestions([])
    setIsOpen(false)
    setShowHistory(false)
    setActiveIndex(-1)
  }

  const dropdownItems = showHistory ? history : suggestions

  const handleKeyDown = (event) => {
    if (event.key === 'Enter') {
      event.preventDefault()
      if ((isOpen || showHistory) && dropdownItems.length > 0) {
        handleSelect(dropdownItems[activeIndex >= 0 ? activeIndex : 0])
      } else if (onSubmit) {
        onSubmit()
      }
      return
    }

    if ((!isOpen && !showHistory) || dropdownItems.length === 0) return

    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setActiveIndex((current) => (current + 1) % dropdownItems.length)
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      setActiveIndex((current) =>
        current <= 0 ? dropdownItems.length - 1 : current - 1,
      )
    } else if (event.key === 'Escape') {
      setIsOpen(false)
      setShowHistory(false)
      setActiveIndex(-1)
    }
  }

  const handleChange = (nextValue) => {
    onChange(nextValue)
    setTypedValue(nextValue)
    setProblem(null)
    if (nextValue.trim().length < 2) {
      setSuggestions([])
      setIsOpen(false)
      setActiveIndex(-1)
    }
  }

  const showRemoteDropdown =
    value.trim().length >= 2 && isOpen && suggestions.length > 0
  const showHistoryDropdown =
    showHistory && history.length > 0 && value.trim().length < 2
  const showDropdown = showRemoteDropdown || showHistoryDropdown
  const isSearching = isFetching && value.trim().length >= 2
  const isSlow = useWaitedFor(isSearching, 5000, attempt)
  const typedHere = typedValue === value && value.trim().length >= 2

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
        className="w-full rounded-xl border-2 border-sand bg-cream px-3.5 py-3 text-[15px] font-medium text-[#4a3226] outline-none transition placeholder:font-normal placeholder:text-stone-400 hover:border-[#E08A50] focus:border-[#FC6C26] focus:ring-2 focus:ring-[#FC6C26]/25 disabled:bg-[#F5E6C0]"
        aria-autocomplete="list"
        aria-expanded={showDropdown}
        aria-controls={showDropdown ? `${id}-suggestions` : undefined}
      />

      {isSearching && (
        <span className="pointer-events-none absolute right-3 top-4 text-stone-500">
          <Spinner />
        </span>
      )}

      {typedHere && isSearching && isSlow && (
        <p role="status" className={`${MESSAGE_CLASS} text-ink-muted`}>
          {SERVER_START_MESSAGE}
        </p>
      )}
      {typedHere && !isSearching && problem && (
        <div role={problem.canRetry ? 'alert' : 'status'} className={`${MESSAGE_CLASS} font-medium`}>
          <p className={problem.canRetry ? 'text-[#9A2A12]' : 'text-ink-muted'}>{problem.message}</p>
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
          className="absolute z-50 mt-1.5 max-h-56 w-full overflow-y-auto rounded-xl border border-sand bg-cream py-1.5 shadow-[0_18px_45px_-18px_rgba(74,43,32,0.45)] backdrop-blur"
        >
          {showHistoryDropdown && (
            <li className="px-3 py-1 text-[10px] font-semibold uppercase tracking-wide text-stone-400">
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
                className={`block w-full px-3.5 py-2.5 text-left text-sm transition ${
                  index === activeIndex
                    ? 'bg-[#FFE8D6] font-medium text-[#E05518]'
                    : 'text-stone-700 hover:bg-[#F5E6C0]/80'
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
