import { useEffect, useRef, useState } from 'react'
import { CheckIcon, MonitorIcon, MoonIcon, SunIcon, type LucideIcon } from 'lucide-react'
import { useTheme } from '@/context/theme-context'
import { Button } from '@/components/ui/button'
import { useI18n } from '@/context/i18n-context'
import { cn } from '@/lib/utils'
import { runThemeTransition } from '@/lib/view-transition'

type ThemeMode = 'light' | 'dark' | 'system'

const THEME_OPTIONS: ReadonlyArray<{
  value: ThemeMode
  labelKey: string
  icon: LucideIcon
}> = [
  { value: 'light', labelKey: 'themeLight', icon: SunIcon },
  { value: 'dark', labelKey: 'themeDark', icon: MoonIcon },
  { value: 'system', labelKey: 'themeSystem', icon: MonitorIcon },
]

export function ThemeToggle() {
  const { mode: currentMode, setMode: setTheme, systemScheme } = useTheme()
  const { t } = useI18n()
  const [hovered, setHovered] = useState(false)
  const [focused, setFocused] = useState(false)
  const containerRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const closeTimerRef = useRef<number | null>(null)
  const dismissedByEscRef = useRef(false)

  const open = hovered || focused

  const clearCloseTimer = () => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current)
      closeTimerRef.current = null
    }
  }

  useEffect(() => {
    return () => {
      clearCloseTimer()
    }
  }, [])

  useEffect(() => {
    if (!open) return
    const handleOutsidePointerDown = (e: PointerEvent) => {
      if (!containerRef.current?.contains(e.target as Node)) {
        clearCloseTimer()
        dismissedByEscRef.current = false
        setFocused(false)
        setHovered(false)
      }
    }
    document.addEventListener('pointerdown', handleOutsidePointerDown, true)
    return () => {
      document.removeEventListener('pointerdown', handleOutsidePointerDown, true)
    }
  }, [open])

  const currentIndex = THEME_OPTIONS.findIndex((item) => item.value === currentMode)
  const currentOption = THEME_OPTIONS[currentIndex] ?? THEME_OPTIONS[2]
  const CurrentIcon = currentOption.icon

  const scheduleHoverClose = () => {
    clearCloseTimer()
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null
      setHovered(false)
    }, 120)
  }

  const applyTheme = (next: ThemeMode, anchorEl: HTMLElement | null) => {
    const origin = anchorEl
      ? (() => {
          const rect = anchorEl.getBoundingClientRect()
          return {
            x: rect.left + rect.width / 2,
            y: rect.top + rect.height / 2,
          }
        })()
      : undefined
    runThemeTransition(() => setTheme(next), {
      nextIsDark: (next === 'system' ? systemScheme : next) === 'dark',
      origin,
    })
  }

  const handleCycle = (e: React.MouseEvent<HTMLButtonElement>) => {
    clearCloseTimer()
    dismissedByEscRef.current = false
    setFocused(true)
    e.currentTarget.focus({ preventScroll: true })
    const nextOption = THEME_OPTIONS[(currentIndex + 1) % THEME_OPTIONS.length]
    applyTheme(nextOption.value, e.currentTarget)
  }

  const handleSelectOption = (
    e: React.MouseEvent<HTMLButtonElement>,
    value: ThemeMode,
  ) => {
    clearCloseTimer()
    dismissedByEscRef.current = false
    setFocused(true)
    e.currentTarget.focus({ preventScroll: true })
    applyTheme(value, triggerRef.current)
  }

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape' && open) {
      e.preventDefault()
      clearCloseTimer()
      dismissedByEscRef.current = true
      setFocused(false)
      setHovered(false)
      triggerRef.current?.focus({ preventScroll: true })
      return
    }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      const items = Array.from(
        containerRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]') ?? [],
      )
      if (!items.length) return
      e.preventDefault()
      clearCloseTimer()
      dismissedByEscRef.current = false
      setFocused(true)
      const focusedIndex = items.indexOf(document.activeElement as HTMLButtonElement)
      const nextIndex =
        e.key === 'ArrowDown'
          ? focusedIndex < 0
            ? 0
            : (focusedIndex + 1) % items.length
          : focusedIndex < 0
            ? items.length - 1
            : (focusedIndex - 1 + items.length) % items.length
      items[nextIndex]?.focus()
    }
  }

  return (
    <div
      ref={containerRef}
      className="relative inline-flex"
      onPointerEnter={(e) => {
        if (e.pointerType !== 'touch') {
          clearCloseTimer()
          dismissedByEscRef.current = false
          setHovered(true)
        }
      }}
      onPointerLeave={(e) => {
        if (e.pointerType !== 'touch') scheduleHoverClose()
      }}
      onFocusCapture={() => {
        if (dismissedByEscRef.current) return
        clearCloseTimer()
        setFocused(true)
      }}
      onBlurCapture={(e) => {
        if (!containerRef.current?.contains(e.relatedTarget as Node | null)) {
          clearCloseTimer()
          dismissedByEscRef.current = false
          setFocused(false)
          setHovered(false)
        }
      }}
      onKeyDown={handleKeyDown}
    >
      <Button
        ref={triggerRef}
        type="button"
        variant="ghost"
        size="icon"
        aria-label={[t('switchTheme'), t(currentOption.labelKey)].join(': ')}
        aria-haspopup="menu"
        aria-expanded={open}
        title={[t('switchTheme'), t(currentOption.labelKey)].join(': ')}
        onClick={handleCycle}
        className="relative overflow-hidden"
      >
        <CurrentIcon
          key={currentOption.value}
          className="transition-[transform,opacity] duration-200 ease-out motion-reduce:transition-none"
        />
      </Button>

      <div
        role="menu"
        aria-hidden={!open}
        aria-label={t('switchTheme')}
        className={cn(
          'absolute top-full right-0 z-30 pt-1.5 transition-[opacity,transform] duration-150 ease-out motion-reduce:transition-none',
          open
            ? 'pointer-events-auto translate-y-0 opacity-100'
            : 'pointer-events-none -translate-y-1 opacity-0',
        )}
      >
        <div className="flex min-w-32 flex-col gap-0.5 rounded-lg border bg-popover p-1 text-popover-foreground shadow-md">
          {THEME_OPTIONS.map((option) => {
            const Icon = option.icon
            const isActive = currentMode === option.value
            return (
              <button
                key={option.value}
                type="button"
                role="menuitemradio"
                aria-checked={isActive}
                tabIndex={open ? 0 : -1}
                onClick={(e) => handleSelectOption(e, option.value)}
                className={cn(
                  'flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm transition-colors outline-none hover:bg-accent hover:text-accent-foreground focus-visible:bg-accent focus-visible:text-accent-foreground',
                  isActive && 'bg-accent font-medium text-accent-foreground',
                )}
              >
                <Icon className="size-4 shrink-0" />
                <span className="flex-1 whitespace-nowrap">{t(option.labelKey)}</span>
                {isActive && <CheckIcon className="size-3.5 shrink-0 text-info" />}
              </button>
            )
          })}
        </div>
      </div>
    </div>
  )
}
