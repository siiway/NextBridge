import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { cn } from '@/lib/utils'

interface SmoothHeightBoxProps {
  children: ReactNode
  className?: string
}

/**
 * Smoothly animates vertical height changes as inner content swaps,
 * keeping extra inner padding so focus rings are never clipped.
 */
export function SmoothHeightBox({ children, className }: SmoothHeightBoxProps) {
  const innerRef = useRef<HTMLDivElement | null>(null)
  const [height, setHeight] = useState<number | null>(null)
  const [ready, setReady] = useState(false)

  useLayoutEffect(() => {
    const el = innerRef.current
    if (!el) return
    setHeight(el.offsetHeight)
  })

  useEffect(() => {
    const el = innerRef.current
    if (!el) return
    const rafId = window.requestAnimationFrame(() => setReady(true))
    if (typeof ResizeObserver === 'undefined') {
      return () => window.cancelAnimationFrame(rafId)
    }
    const observer = new ResizeObserver(() => {
      setHeight(el.offsetHeight)
    })
    observer.observe(el)
    return () => {
      window.cancelAnimationFrame(rafId)
      observer.disconnect()
    }
  }, [])

  return (
    <div
      style={{ height: height !== null ? `${height}px` : undefined }}
      className={cn(
        '-m-2 overflow-hidden',
        ready &&
          'transition-[height] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none',
        className,
      )}
    >
      <div ref={innerRef} className="p-2">
        {children}
      </div>
    </div>
  )
}
