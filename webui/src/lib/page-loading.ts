export interface PageLoadingSnapshot {
  visible: boolean
  progress: number
  active: boolean
}

type Listener = () => void

const listeners = new Set<Listener>()
let pendingCount = 0
let snapshot: PageLoadingSnapshot = {
  visible: false,
  progress: 0,
  active: false,
}

let trickleTimer: number | null = null
let hideTimer: number | null = null
let resetTimer: number | null = null
let pulseTimer: number | null = null

function emit(next: PageLoadingSnapshot) {
  snapshot = next
  for (const listener of listeners) {
    listener()
  }
}

function clearTimers(includePulse = false) {
  if (trickleTimer !== null) {
    window.clearInterval(trickleTimer)
    trickleTimer = null
  }
  if (hideTimer !== null) {
    window.clearTimeout(hideTimer)
    hideTimer = null
  }
  if (resetTimer !== null) {
    window.clearTimeout(resetTimer)
    resetTimer = null
  }
  if (includePulse && pulseTimer !== null) {
    window.clearTimeout(pulseTimer)
    pulseTimer = null
  }
}

function start() {
  if (typeof window === 'undefined') return
  pendingCount += 1
  if (pendingCount > 1) return

  clearTimers()
  emit({ visible: true, progress: 14, active: true })

  trickleTimer = window.setInterval(() => {
    const current = snapshot.progress
    if (current >= 94) return
    const delta =
      current < 40 ? 9 : current < 70 ? 5 : current < 86 ? 2 : 0.5
    emit({
      visible: true,
      progress: Math.min(94, Number((current + delta).toFixed(1))),
      active: true,
    })
  }, 160)
}

function done() {
  if (typeof window === 'undefined') return
  if (pendingCount === 0) return
  pendingCount = Math.max(0, pendingCount - 1)
  if (pendingCount > 0) return

  if (trickleTimer !== null) {
    window.clearInterval(trickleTimer)
    trickleTimer = null
  }

  emit({ visible: true, progress: 100, active: false })

  hideTimer = window.setTimeout(() => {
    hideTimer = null
    emit({ visible: false, progress: 100, active: false })
    resetTimer = window.setTimeout(() => {
      resetTimer = null
      if (!snapshot.active && !snapshot.visible) {
        emit({ visible: false, progress: 0, active: false })
      }
    }, 220)
  }, 220)
}

function pulse(durationMs = 260) {
  if (typeof window === 'undefined') return
  if (pulseTimer !== null) {
    window.clearTimeout(pulseTimer)
    pulseTimer = null
  } else {
    start()
  }
  pulseTimer = window.setTimeout(() => {
    pulseTimer = null
    done()
  }, durationMs)
}

async function track<T>(promise: Promise<T>): Promise<T> {
  start()
  try {
    return await promise
  } finally {
    done()
  }
}

export const pageLoading = {
  subscribe(listener: Listener) {
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
    }
  },
  getSnapshot(): PageLoadingSnapshot {
    return snapshot
  },
  start,
  done,
  pulse,
  track,
}
