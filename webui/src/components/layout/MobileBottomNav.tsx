import { useCallback, useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from "react";
import { LayoutGridIcon, XIcon } from "lucide-react";
import { BrandLogo } from "@/components/brand-logo";
import { NavigationGroups } from "./NavigationGroups";
import { SidebarDocsLink, SidebarRepoLink } from "./SidebarRepoLink";
import { pinnedItems, type NavigateTarget } from "@/lib/navigation";
import { SidebarUserMenu } from "./SidebarUserMenu";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { SidebarSeparator, useSidebar } from "@/components/ui/sidebar";
import { useI18n } from "@/context/i18n-context";
import type { NavTarget } from "@/lib/types";
import { cn } from "@/lib/utils";

const WIDE_MOBILE = "(min-width: 390px)";
const compactItems = pinnedItems.slice(0, 3);

interface NavigationProps {
  activeNav: NavTarget;
  onNavigateTarget: NavigateTarget;
}

interface RectBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

interface DockSlot extends RectBox {
  center: number;
}

interface LensState extends RectBox {
  phase: "dragging" | "settling" | "spring-back";
  target?: number;
  fadeOut?: boolean;
}

interface Gesture {
  id: number;
  startX: number;
  startY: number;
  dock: DOMRect;
  slots: DockSlot[];
  boundaries: number[];
  origin: number;
  target: number;
  dragging: boolean;
}

const LENS_MAGNET_STRENGTH = 0.16;
const LENS_EDGE_RUBBER_FACTOR = 0.18;
const TARGET_HYSTERESIS_PX = 5;

// The final slot is the separate menu button. Blend the lens width across
// the gap, ease it towards each center and damp overdrag at either end.
function computeLensBox(slots: DockSlot[], x: number): RectBox {
  const right = slots.findIndex((slot) => x < slot.center);
  if (right <= 0) {
    const edge = right < 0 ? slots[slots.length - 1] : slots[0];
    return { ...edge, left: edge.left + (x - edge.center) * LENS_EDGE_RUBBER_FACTOR };
  }
  const a = slots[right - 1];
  const b = slots[right];
  const span = b.center - a.center;
  const t = (x - a.center) / span;
  const smoothT = t * t * (3 - 2 * t);
  const magnetT = t - (LENS_MAGNET_STRENGTH / (2 * Math.PI)) * Math.sin(2 * Math.PI * t);
  const width = a.width + (b.width - a.width) * smoothT;
  return { left: a.center + span * magnetT - width / 2, width, height: a.height, top: a.top };
}

function resolveTarget(gesture: Gesture, x: number, y: number) {
  const { boundaries, target, dock } = gesture;
  if (y < -90 || y > dock.height + 90) return -1;
  // Keep the previous target near a boundary to avoid rapid haptics.
  if (
    target >= 0 &&
    (target === 0 || x >= boundaries[target - 1] - TARGET_HYSTERESIS_PX) &&
    (target === boundaries.length || x <= boundaries[target] + TARGET_HYSTERESIS_PX)
  ) {
    return target;
  }
  const index = boundaries.findIndex((boundary) => x < boundary);
  return index < 0 ? boundaries.length : index;
}

function triggerHaptic(durationMs: number) {
  try {
    navigator.vibrate?.(durationMs);
  } catch {
    // Some browsers expose vibration but block it in embedded contexts.
  }
}

export function MobileBottomNav(props: NavigationProps) {
  const { isMobile, openMobile, setOpenMobile } = useSidebar();
  useEffect(() => {
    if (!isMobile && openMobile) setOpenMobile(false);
  }, [isMobile, openMobile, setOpenMobile]);
  return isMobile ? <MobileDock {...props} /> : null;
}

function MobileDock({ activeNav, onNavigateTarget }: NavigationProps) {
  const { t } = useI18n();
  const { openMobile: menuOpen, setOpenMobile: setMenuOpen } = useSidebar();
  const [wide, setWide] = useState(() => window.matchMedia(WIDE_MOBILE).matches);
  const dockItems = wide ? pinnedItems : compactItems;
  const activeIndex = dockItems.findIndex((item) => item.id === activeNav);
  const dockRowRef = useRef<HTMLDivElement>(null);
  const navRef = useRef<HTMLElement>(null);
  const menuBtnRef = useRef<HTMLButtonElement>(null);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const gestureRef = useRef<Gesture | null>(null);
  const suppressClick = useRef(false);
  const holdTimer = useRef<number>(undefined);
  const settleTimer = useRef<number>(undefined);
  const openTimer = useRef<number>(undefined);
  const [lens, setLens] = useState<LensState | null>(null);
  const [restingPill, setRestingPill] = useState<{ left: number; width: number } | null>(null);
  const [restingReady, setRestingReady] = useState(false);

  const clearGesture = useCallback(() => {
    gestureRef.current = null;
    window.clearTimeout(holdTimer.current);
    window.clearTimeout(settleTimer.current);
    window.clearTimeout(openTimer.current);
  }, []);

  useEffect(() => {
    const media = window.matchMedia(WIDE_MOBILE);
    const onChange = () => {
      clearGesture();
      setLens(null);
      setWide(media.matches);
    };
    media.addEventListener("change", onChange);
    return () => {
      media.removeEventListener("change", onChange);
      clearGesture();
    };
  }, [clearGesture]);

  useLayoutEffect(() => {
    const nav = navRef.current;
    const tab = tabRefs.current[activeIndex];
    if (!nav || !tab) {
      setRestingPill(null);
      return;
    }
    const measure = () => setRestingPill({ left: tab.offsetLeft, width: tab.offsetWidth });
    measure();
    const frame = requestAnimationFrame(() => setRestingReady(true));
    const observer = new ResizeObserver(measure);
    observer.observe(nav);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [activeIndex, dockItems]);

  function go(target: NavTarget) {
    setMenuOpen(false);
    if (target !== activeNav) onNavigateTarget(target);
  }

  function updateLens(gesture: Gesture, clientX: number, clientY: number) {
    if (!gesture.dragging) {
      gesture.dragging = true;
      window.clearTimeout(holdTimer.current);
      triggerHaptic(10);
    }
    const x = clientX - gesture.dock.left;
    const target = resolveTarget(gesture, x, clientY - gesture.dock.top);
    if (target >= 0 && target !== gesture.target) triggerHaptic(5);
    gesture.target = target;
    setLens({ phase: "dragging", ...computeLensBox(gesture.slots, x), target });
  }

  function handleDockPointerDown(event: PointerEvent<HTMLButtonElement>, origin: number) {
    if (!event.isPrimary || event.button !== 0) return;
    const row = dockRowRef.current;
    const nav = navRef.current;
    const menu = menuBtnRef.current;
    if (!row || !nav || !menu) return;
    clearGesture();
    setLens(null);
    suppressClick.current = false;
    event.currentTarget.setPointerCapture(event.pointerId);

    // Measure untransformed positions once, before any hover scaling.
    const slots = dockItems.map((_, index) => {
      const tab = tabRefs.current[index]!;
      const left = nav.offsetLeft + nav.clientLeft + tab.offsetLeft;
      const top = nav.offsetTop + nav.clientTop + tab.offsetTop;
      return { left, top, width: tab.offsetWidth, height: tab.offsetHeight, center: left + tab.offsetWidth / 2 };
    });
    const boundaries = slots.slice(1).map((slot, i) => (slots[i].center + slot.center) / 2);
    boundaries.push((nav.offsetLeft + nav.offsetWidth + menu.offsetLeft) / 2);
    slots.push({
      left: menu.offsetLeft + 4,
      width: menu.offsetWidth - 8,
      center: menu.offsetLeft + menu.offsetWidth / 2,
      top: slots[0].top,
      height: slots[0].height,
    });
    const gesture: Gesture = {
      id: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      dock: row.getBoundingClientRect(),
      slots,
      boundaries,
      origin,
      target: origin,
      dragging: false,
    };
    gestureRef.current = gesture;
    holdTimer.current = window.setTimeout(() => updateLens(gesture, gesture.startX, gesture.startY), 180);
  }

  function move(event: PointerEvent) {
    const gesture = gestureRef.current;
    if (!gesture || event.pointerId !== gesture.id) return;
    const dx = Math.abs(event.clientX - gesture.startX);
    const dy = Math.abs(event.clientY - gesture.startY);
    if (gesture.dragging || (dx >= 10 && dx >= dy)) {
      updateLens(gesture, event.clientX, event.clientY);
    } else if (dy > 16) {
      clearGesture();
      suppressClick.current = true;
    }
  }

  function release(event: PointerEvent) {
    const gesture = gestureRef.current;
    if (!gesture || event.pointerId !== gesture.id) return;
    clearGesture();
    if (!gesture.dragging) return;
    suppressClick.current = true;
    const target = event.type === "pointerup"
      ? resolveTarget(gesture, event.clientX - gesture.dock.left, event.clientY - gesture.dock.top)
      : -1;
    if (dockItems[target]) {
      setLens({ ...gesture.slots[target], phase: "settling" });
      go(dockItems[target].id);
      settleTimer.current = window.setTimeout(() => setLens(null), 210);
      return;
    }
    setLens({
      ...gesture.slots[activeIndex < 0 ? gesture.origin : activeIndex],
      phase: "spring-back",
      fadeOut: activeIndex < 0,
    });
    if (target === dockItems.length) {
      triggerHaptic(12);
      openTimer.current = window.setTimeout(() => setMenuOpen(true), 170);
    }
    settleTimer.current = window.setTimeout(() => setLens(null), 300);
  }

  const isDragging = lens?.phase === "dragging";
  const hoveredTabIndex = isDragging ? lens.target : -1;
  const hoveredMenu = hoveredTabIndex === dockItems.length;

  return (
    <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
      <div className="pointer-events-none fixed inset-x-0 bottom-0 z-30 flex justify-center px-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] md:hidden">
        <div
          ref={dockRowRef}
          onPointerMove={move}
          onPointerUp={release}
          onPointerCancel={release}
          onLostPointerCapture={release}
          onClickCapture={(event) => {
            // A captured pointer still dispatches a click on its original button.
            if (suppressClick.current && event.detail !== 0) {
              event.preventDefault();
              event.stopPropagation();
            }
          }}
          onContextMenu={(e) => e.preventDefault()}
          className="pointer-events-auto relative flex w-full max-w-md touch-none select-none items-center gap-2.5"
        >
          <nav
            ref={navRef}
            aria-label={t("dockNav")}
            className="app-glass-dock relative flex h-[4.75rem] min-h-[68px] min-w-0 flex-1 items-center justify-around gap-1 rounded-full p-1.5 backdrop-blur-2xl backdrop-saturate-150"
          >
            <span
              aria-hidden="true"
              style={{
                width: restingPill ? `${restingPill.width}px` : undefined,
                transform: restingPill
                  ? `translate3d(${restingPill.left}px, 0, 0)`
                  : undefined,
              }}
              className={cn(
                "app-glass-pill pointer-events-none absolute inset-y-1.5 left-0 z-0 rounded-full",
                restingReady &&
                  "transition-[transform,width,opacity] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none",
                !restingPill || activeIndex < 0 || lens !== null
                  ? "opacity-0"
                  : "opacity-100",
              )}
            />

            {dockItems.map((item, index) => {
              const active = index === activeIndex;
              const emphasized = hoveredTabIndex === index || (active && lens === null);
              return (
                <button
                  key={item.id}
                  ref={(el) => {
                    tabRefs.current[index] = el;
                  }}
                  type="button"
                  data-dock-item=""
                  aria-current={active ? "page" : undefined}
                  onPointerDown={(event) => handleDockPointerDown(event, index)}
                  onClick={() => go(item.id)}
                  className={cn(
                    "relative z-10 flex h-full min-w-0 flex-1 cursor-pointer select-none flex-col items-center justify-center gap-1.5 rounded-full px-0.5 py-1.5 outline-none focus-visible:ring-2 focus-visible:ring-ring transition-[color,transform] duration-200 ease-out motion-reduce:transition-none",
                    emphasized
                      ? "text-foreground"
                      : "text-muted-foreground hover:text-foreground",
                    hoveredTabIndex === index && "motion-safe:scale-[1.06]",
                  )}
                >
                  <span className="relative flex size-5 shrink-0 items-center justify-center">
                    <item.icon aria-hidden="true" className="size-[1.15rem] shrink-0" />
                  </span>
                  <span className="max-w-full shrink-0 truncate text-xs leading-[1.25] font-medium">
                    {t(item.labelKey)}
                  </span>
                </button>
              );
            })}
          </nav>

          <SheetTrigger asChild>
            <button
              ref={menuBtnRef}
              type="button"
              data-dock-item=""
              aria-label={menuOpen ? t("close") : t("dockOpenMenu")}
              onPointerDown={(event) => handleDockPointerDown(event, dockItems.length)}
              className={cn(
                "app-glass-dock relative z-10 flex h-[4.75rem] min-h-[68px] w-[4.75rem] min-[440px]:w-[5.75rem] shrink-0 cursor-pointer select-none flex-col items-center justify-center gap-1.5 rounded-full px-2 py-1.5 text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring backdrop-blur-2xl backdrop-saturate-150 transition-[background-color,transform] duration-200 ease-out hover:bg-accent/60 motion-reduce:transition-none",
                hoveredMenu && "motion-safe:scale-[1.06]",
              )}
            >
              <span className="relative flex size-5 shrink-0 items-center justify-center">
                {menuOpen ? (
                  <XIcon className="size-[1.15rem] shrink-0" />
                ) : (
                  <LayoutGridIcon className="size-[1.15rem] shrink-0" />
                )}
                {!menuOpen && activeIndex < 0 && (
                  <span
                    aria-hidden="true"
                    className="absolute -top-0.5 -right-1.5 size-1.5 rounded-full bg-info"
                  />
                )}
              </span>
              <span className="shrink-0 text-xs leading-[1.25] font-medium">
                {t("dockMenu")}
              </span>
            </button>
          </SheetTrigger>

          {lens && (
            <div
              aria-hidden="true"
              style={{
                width: `${lens.width}px`,
                height: `${lens.height}px`,
                transform: `translate3d(${lens.left}px, ${lens.top}px, 0)`,
                opacity: lens.fadeOut ? 0 : 1,
              }}
              className={cn(
                "pointer-events-none absolute top-0 left-0 z-20",
                lens.phase === "dragging" && "app-glass-lens-drag",
                lens.phase === "spring-back" && "app-glass-lens-spring",
                lens.phase === "settling" && "app-glass-lens-settle",
              )}
            >
              <div
                data-lifted={isDragging ? "true" : "false"}
                className="app-glass-lens app-glass-lens-surface size-full rounded-full"
              />
            </div>
          )}
        </div>
      </div>

      <SheetContent
        side="bottom"
        showCloseButton={false}
        className="flex max-h-[82svh] flex-col gap-0 rounded-t-3xl border-t border-sidebar-border bg-sidebar/94 p-0 text-sidebar-foreground backdrop-blur-2xl"
      >
        <div
          aria-hidden="true"
          className="mx-auto mt-2.5 h-1 w-10 shrink-0 rounded-full bg-muted-foreground/30"
        />
        <SheetHeader className="flex flex-row items-center gap-2.5 px-4 pt-3 pb-2">
          <BrandLogo />
          <SheetTitle className="min-w-0 flex-1 truncate text-sm font-semibold">
            {t("appName")}
          </SheetTitle>
          <SheetDescription className="sr-only">{t("dockOpenMenu")}</SheetDescription>
          <SheetClose asChild>
            <Button size="icon" variant="ghost" className="size-11" aria-label={t("close")}>
              <XIcon />
            </Button>
          </SheetClose>
        </SheetHeader>
        <SidebarSeparator className="mx-0" />
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain py-1">
          <NavigationGroups activeNav={activeNav} />
          <SidebarDocsLink onNavigate={() => setMenuOpen(false)} />
          <SidebarRepoLink onNavigate={() => setMenuOpen(false)} />
        </div>
        <SidebarSeparator className="mx-0" />
        <div className="p-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))]">
          <SidebarUserMenu />
        </div>
      </SheetContent>
    </Sheet>
  );
}
