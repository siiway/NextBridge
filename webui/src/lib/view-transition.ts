import { flushSync } from 'react-dom'

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

export interface ThemeTransitionOptions {
  nextIsDark: boolean
  origin?: { x: number; y: number }
  durationMs?: number
  onFinished?: () => void
}

interface ActiveViewTransition {
  ready: Promise<void>
  finished: Promise<void>
  skipTransition?: () => void
}

let activeThemeTransition: ActiveViewTransition | null = null
let activeThemeAnimations: Animation[] = []
let themeTransitionSeq = 0

function cancelThemeAnimations(): void {
  for (const anim of activeThemeAnimations) {
    try {
      anim.cancel()
    } catch {
      // Ignore already-cancelled animations
    }
  }
  activeThemeAnimations = []
}

function syncDomTheme(isDark: boolean): void {
  const root = document.documentElement
  root.classList.remove('light', 'dark')
  root.classList.add(isDark ? 'dark' : 'light')
  root.style.colorScheme = isDark ? 'dark' : 'light'
}

export function runThemeTransition(
  applyTheme: () => void,
  options: ThemeTransitionOptions,
): void {
  const doc = typeof document !== 'undefined' ? document : null
  const startVT = doc?.startViewTransition

  if (!doc) {
    applyTheme()
    options.onFinished?.()
    return
  }

  const root = doc.documentElement
  const currentIsDark = root.classList.contains('dark')

  if (
    typeof startVT !== 'function' ||
    prefersReducedMotion() ||
    currentIsDark === options.nextIsDark
  ) {
    syncDomTheme(options.nextIsDark)
    applyTheme()
    options.onFinished?.()
    return
  }

  if (activeThemeTransition) {
    try {
      activeThemeTransition.skipTransition?.()
    } catch {
      // Ignore already-finished transitions
    }
    activeThemeTransition = null
  }
  cancelThemeAnimations()

  const seq = ++themeTransitionSeq
  root.classList.remove('app-theme-transition')
  root.style.setProperty('--vt-old-z', options.nextIsDark ? '1' : '2')
  root.style.setProperty('--vt-new-z', options.nextIsDark ? '2' : '1')
  root.classList.add('app-theme-transition')

  try {
    const transition = startVT.call(doc, () => {
      syncDomTheme(options.nextIsDark)
      flushSync(applyTheme)
    }) as ActiveViewTransition

    activeThemeTransition = transition

    transition.ready
      .then(() => {
        if (seq !== themeTransitionSeq) return
        const x = options.origin?.x ?? window.innerWidth / 2
        const y = options.origin?.y ?? window.innerHeight / 2
        const maxRadius = Math.hypot(
          Math.max(x, window.innerWidth - x),
          Math.max(y, window.innerHeight - y),
        )
        const duration = options.durationMs ?? 520
        const clipPath = [
          `circle(0px at ${x}px ${y}px)`,
          `circle(${maxRadius}px at ${x}px ${y}px)`,
        ]
        const anim = root.animate(
          {
            clipPath: options.nextIsDark ? clipPath : [...clipPath].reverse(),
          },
          {
            duration,
            easing: 'cubic-bezier(0.4, 0, 0.2, 1)',
            fill: 'both',
            pseudoElement: options.nextIsDark
              ? '::view-transition-new(root)'
              : '::view-transition-old(root)',
          },
        )
        activeThemeAnimations.push(anim)
      })
      .catch(() => undefined)

    transition.finished
      .catch(() => undefined)
      .finally(() => {
        if (seq !== themeTransitionSeq) return
        activeThemeTransition = null
        cancelThemeAnimations()
        root.classList.remove('app-theme-transition')
        root.style.removeProperty('--vt-old-z')
        root.style.removeProperty('--vt-new-z')
        options.onFinished?.()
      })
  } catch {
    if (seq === themeTransitionSeq) {
      activeThemeTransition = null
      cancelThemeAnimations()
      root.classList.remove('app-theme-transition')
      root.style.removeProperty('--vt-old-z')
      root.style.removeProperty('--vt-new-z')
    }
    syncDomTheme(options.nextIsDark)
    applyTheme()
    options.onFinished?.()
  }
}
