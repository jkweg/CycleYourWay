// Shared form pieces in the app's style (cream surfaces, wine main action).
import { IconRefresh } from '@tabler/icons-react'

const BUTTON_TONES = {
  ink: 'bg-wine text-vanilla hover:bg-wine-light disabled:bg-[#e2dbaf] disabled:text-stone-500',
  orange: 'bg-burnt-orange text-ink hover:bg-[#a9c65c] disabled:opacity-60',
  outline: 'border-[1.5px] border-ink/20 bg-transparent text-ink hover:border-ink/50 disabled:opacity-50',
  white: 'bg-cream text-ink shadow-[0_4px_14px_rgba(40,54,24,0.08)] hover:bg-cream disabled:opacity-50',
  danger: 'bg-[#a31f1f] text-vanilla hover:bg-[#861616] disabled:opacity-60',
  ghost: 'bg-transparent text-ink hover:bg-ink/5 disabled:opacity-50',
}

export function Button({ tone = 'ink', size = 'md', className = '', children, ...props }) {
  const height = size === 'sm' ? 'h-11 px-4 text-sm' : 'h-12 px-5 text-[15px]'
  return (
    <button
      type="button"
      {...props}
      className={`press inline-flex items-center justify-center gap-2 rounded-full font-bold disabled:cursor-not-allowed ${height} ${BUTTON_TONES[tone]} ${className}`}
    >
      {children}
    </button>
  )
}

export function Spinner({ className = '' }) {
  return (
    <span
      aria-hidden="true"
      className={`inline-block h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent opacity-80 [animation-duration:0.65s] ${className}`}
    />
  )
}

export function Field({ id, label, hint, error, className = '', ...inputProps }) {
  return (
    <div className={className}>
      <label htmlFor={id} className="mb-1.5 block text-[13px] font-bold text-ink">
        {label}
      </label>
      <input
        id={id}
        {...inputProps}
        aria-invalid={error ? true : undefined}
        className="h-12 w-full rounded-2xl border border-[#e6dfb4] bg-cream px-4 text-[16px] text-ink outline-none transition-[border-color,box-shadow] duration-150 placeholder:text-[#6f764c] focus:border-sage focus:shadow-[0_0_0_4px_rgba(96,108,56,0.18)]"
      />
      {hint && !error && <p className="mt-1.5 text-xs text-[#4d5a2b]">{hint}</p>}
      {error && <p className="mt-1.5 text-xs font-semibold text-[#9a2212]">{error}</p>}
    </div>
  )
}

/**
 * @param {{ tone?: 'info' | 'success' | 'error' | 'warning', children?: any, className?: string,
 *   onRetry?: () => void, retryLabel?: string }} props
 */
export function Notice({ tone = 'info', children, className = '', onRetry, retryLabel = 'Spróbuj ponownie' }) {
  const tones = {
    info: 'border-[#e6dfb4] bg-cream text-ink',
    success: 'border-[#b5cf6b] bg-sage-soft text-[#3f4a1f]',
    error: 'border-[#eba391] bg-[#fbe0d8] text-[#731414]',
    warning: 'border-[#ebca98] bg-[#fbeed3] text-[#64350d]',
  }
  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={`rounded-2xl border px-4 py-3 text-sm font-medium leading-relaxed ${tones[tone]} ${className}`}
    >
      {children}
      {onRetry && (
        <Button tone="outline" className="mt-3 w-full whitespace-nowrap !px-3" onClick={() => onRetry()}>
          <IconRefresh size={18} stroke={2.2} aria-hidden="true" />
          {retryLabel}
        </Button>
      )}
    </div>
  )
}

/** Segmented control: two or three mutually exclusive options. */
export function Segmented({ value, onChange, options, label }) {
  return (
    <div role="tablist" aria-label={label} className="grid grid-flow-col auto-cols-fr gap-1 rounded-full bg-vanilla-deep p-1">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="tab"
          aria-selected={value === option.value}
          onClick={() => onChange(option.value)}
          className={`press h-11 rounded-full text-sm font-semibold transition-colors duration-200 ${
            value === option.value ? 'bg-ink text-vanilla' : 'text-ink-muted hover:text-ink'
          }`}
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}

export function SectionTitle({ children, action }) {
  return (
    <div className="mb-2.5 flex items-baseline justify-between gap-3">
      <h3 className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#4d5a2b]">{children}</h3>
      {action}
    </div>
  )
}

export function Card({ className = '', children }) {
  return <div className={`rounded-[22px] border border-[#e6dfb4] bg-cream p-4 ${className}`}>{children}</div>
}
