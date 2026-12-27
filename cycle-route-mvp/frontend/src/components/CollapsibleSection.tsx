import { useState, type ReactNode } from 'react'
import { IconChevronDown } from '@tabler/icons-react'

type CollapsibleSectionProps = {
  title: ReactNode
  summary?: ReactNode
  defaultOpen?: boolean
  open?: boolean
  onOpenChange?: (open: boolean) => void
  children?: ReactNode
  className?: string
}

/**
 * Lightweight disclose/collapse for secondary planner options.
 */
function CollapsibleSection({
  title,
  summary,
  defaultOpen = false,
  open: openControlled,
  onOpenChange,
  children,
  className = '',
}: CollapsibleSectionProps) {
  const isControlled = openControlled !== undefined
  const [internalOpen, setInternalOpen] = useState(defaultOpen)
  const open = isControlled ? openControlled : internalOpen

  const toggle = () => {
    const next = !open
    if (!isControlled) setInternalOpen(next)
    onOpenChange?.(next)
  }

  return (
    <div className={`overflow-hidden rounded-2xl border border-sand bg-cream/70 ${className}`}>
      <button
        type="button"
        onClick={toggle}
        aria-expanded={open}
        className={`flex min-h-11 w-full items-center gap-2 px-3 py-2.5 text-left transition hover:bg-cream ${
          open ? 'rounded-none' : 'rounded-2xl'
        }`}
      >
        <IconChevronDown
          className={`h-4 w-4 shrink-0 text-[#9b4d16] transition-transform duration-200 ${
            open ? 'rotate-0' : '-rotate-90'
          }`}
          stroke={2.25}
          aria-hidden
        />
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold text-[#283618]">{title}</span>
          {!open && summary ? (
            <span className="mt-0.5 block truncate text-xs text-stone-500">{summary}</span>
          ) : null}
        </span>
      </button>
      {open ? <div className="space-y-3 border-t border-[#d5c98f]/40 px-3 py-3">{children}</div> : null}
    </div>
  )
}

export default CollapsibleSection
