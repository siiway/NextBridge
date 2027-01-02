import { useEffect, useRef, useState } from 'react'

interface AnimatedNumberProps {
  value: number
  format?: (value: number) => string
  durationMs?: number
  className?: string
}

const defaultFormat = (n: number) => Math.round(n).toLocaleString()

export function AnimatedNumber({
  value,
  format = defaultFormat,
  durationMs = 420,
  className,
}: AnimatedNumberProps) {
  const target = Number.isFinite(value) ? value : 0
  const [display, setDisplay] = useState(target)
  const prevRef = useRef(target)

  useEffect(() => {
    const reduce =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches

    const from = prevRef.current
    prevRef.current = target

    if (reduce || from === target || !Number.isFinite(from)) {
      setDisplay(target)
      return
    }

    let rafId = 0
    const start = performance.now()
    const delta = target - from

    const tick = (now: number) => {
      const elapsed = now - start
      const progress = Math.min(1, elapsed / durationMs)
      const eased = 1 - Math.pow(1 - progress, 3)
      setDisplay(from + delta * eased)
      if (progress < 1) {
        rafId = requestAnimationFrame(tick)
      } else {
        setDisplay(target)
      }
    }

    rafId = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(rafId)
  }, [target, durationMs])

  return <span className={className}>{format(display)}</span>
}
