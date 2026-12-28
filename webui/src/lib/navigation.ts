import {
  ArrowLeftRightIcon,
  CpuIcon,
  HistoryIcon,
  LayoutDashboardIcon,
  Link2Icon,
  PuzzleIcon,
  SettingsIcon,
  TerminalIcon,
  type LucideIcon,
} from "lucide-react";
import type { NavTarget } from "@/lib/types";

interface NavItem {
  id: NavTarget;
  labelKey: string;
  icon: LucideIcon;
  mobilePin?: boolean;
}

export const NAV_GROUPS: { labelKey: string; items: NavItem[] }[] = [
  {
    labelKey: "groupWorkspace",
    items: [
      { id: "overview", labelKey: "navOverview", icon: LayoutDashboardIcon, mobilePin: true },
      { id: "rules", labelKey: "navRules", icon: ArrowLeftRightIcon, mobilePin: true },
    ],
  },
  {
    labelKey: "groupRuntime",
    items: [
      { id: "runtime:drivers", labelKey: "tabDrivers", icon: CpuIcon, mobilePin: true },
      { id: "runtime:plugins", labelKey: "tabPlugins", icon: PuzzleIcon },
    ],
  },
  {
    labelKey: "groupTelemetry",
    items: [
      { id: "activity:logs", labelKey: "tabLogs", icon: TerminalIcon, mobilePin: true },
      { id: "activity:audit", labelKey: "tabAudit", icon: HistoryIcon },
      { id: "activity:bindings", labelKey: "tabBindings", icon: Link2Icon },
    ],
  },
  {
    labelKey: "groupSystem",
    items: [{ id: "settings", labelKey: "navSettings", icon: SettingsIcon }],
  },
];

export const pinnedItems = NAV_GROUPS.flatMap((group) => group.items).filter((item) => item.mobilePin);

export const navigationItems = NAV_GROUPS.flatMap((group) => group.items);

export function pathFor(target: NavTarget): string {
  return `/${target.replace(":", "/")}`;
}

export function targetFor(path: string): NavTarget {
  const normalized = path.replace(/\/+$/, "");
  return navigationItems.find(({ id }) => pathFor(id) === normalized)?.id ?? "overview";
}

export type EditorIntent = { editor: "rule" | "driver"; id?: string } | { editor: "simulate" };
export type NavigateTarget = (target: NavTarget, intent?: EditorIntent) => void;
