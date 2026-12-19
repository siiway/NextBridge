import * as React from "react";
import {
  ArrowLeftRightIcon,
  BookOpenIcon,
  CpuIcon,
  FlaskConicalIcon,
  HistoryIcon,
  LanguagesIcon,
  LayoutDashboardIcon,
  Link2Icon,
  MoonIcon,
  PlusIcon,
  PuzzleIcon,
  RefreshCwIcon,
  SettingsIcon,
  SunIcon,
  TerminalIcon,
} from "lucide-react";
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from "@/components/ui/command";
import { useAppData } from "@/context/app-data-context";
import { useI18n } from "@/context/i18n-context";
import { useTheme } from "@/context/theme-context";
import { docUrl } from "@/lib/docs-catalog";
import type { NavTarget } from "@/lib/types";
import { PlatformIcon } from "./platform-icon";

export function CommandPalette({
  open,
  onOpenChange,
  onNavigateTarget,
  onOpenRule,
  onNewRule,
  onOpenSimulator,
  onOpenDriver,
  onAddDriver,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onNavigateTarget: (target: NavTarget) => void;
  onOpenRule: (ruleId: string) => void;
  onNewRule: () => void;
  onOpenSimulator: () => void;
  onOpenDriver: (instanceId: string) => void;
  onAddDriver: () => void;
}) {
  const { lang, t, toggleLang } = useI18n();
  const { resolvedScheme, toggleQuick } = useTheme();
  const { data, reloadAll } = useAppData();

  React.useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        onOpenChange(!open);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onOpenChange]);

  const run = (fn: () => void) => {
    onOpenChange(false);
    fn();
  };

  const driverEntries = Object.entries(data.drivers);

  return (
    <CommandDialog
      open={open}
      onOpenChange={onOpenChange}
      title={t("commandTitle")}
      description={t("commandDesc")}
    >
      <Command>
        <CommandInput placeholder={t("commandTrigger")} />
        <CommandList>
          <CommandEmpty>{t("commandEmpty")}</CommandEmpty>

          <CommandGroup heading={t("commandNav")}>
            <CommandItem onSelect={() => run(() => onNavigateTarget("overview"))}>
              <LayoutDashboardIcon />
              <span>{t("navOverview")}</span>
            </CommandItem>
            <CommandItem onSelect={() => run(() => onNavigateTarget("rules"))}>
              <ArrowLeftRightIcon />
              <span>{t("navRules")}</span>
            </CommandItem>
            <CommandItem onSelect={() => run(() => onNavigateTarget("runtime:drivers"))}>
              <CpuIcon />
              <span>{t("tabDrivers")}</span>
            </CommandItem>
            <CommandItem onSelect={() => run(() => onNavigateTarget("runtime:plugins"))}>
              <PuzzleIcon />
              <span>{t("tabPlugins")}</span>
            </CommandItem>
            <CommandItem onSelect={() => run(() => onNavigateTarget("activity:logs"))}>
              <TerminalIcon />
              <span>{t("tabLogs")}</span>
            </CommandItem>
            <CommandItem onSelect={() => run(() => onNavigateTarget("activity:audit"))}>
              <HistoryIcon />
              <span>{t("tabAudit")}</span>
            </CommandItem>
            <CommandItem onSelect={() => run(() => onNavigateTarget("activity:bindings"))}>
              <Link2Icon />
              <span>{t("tabBindings")}</span>
            </CommandItem>
            <CommandItem onSelect={() => run(() => onNavigateTarget("settings"))}>
              <SettingsIcon />
              <span>{t("navSettings")}</span>
            </CommandItem>
          </CommandGroup>

          <CommandSeparator />

          <CommandGroup heading={t("commandActions")}>
            <CommandItem onSelect={() => run(onNewRule)}>
              <PlusIcon />
              <span>{t("newRule")}</span>
            </CommandItem>
            <CommandItem onSelect={() => run(onOpenSimulator)}>
              <FlaskConicalIcon />
              <span>{t("simulatorBtn")}</span>
            </CommandItem>
            <CommandItem onSelect={() => run(onAddDriver)}>
              <PlusIcon />
              <span>{t("addDriver")}</span>
            </CommandItem>
            <CommandItem onSelect={() => run(() => void reloadAll())}>
              <RefreshCwIcon />
              <span>{t("reloadAll")}</span>
            </CommandItem>
            <CommandItem onSelect={() => run(toggleQuick)}>
              {resolvedScheme === "dark" ? <SunIcon /> : <MoonIcon />}
              <span>{t("switchTheme")}</span>
            </CommandItem>
            <CommandItem onSelect={() => run(toggleLang)}>
              <LanguagesIcon />
              <span>{lang === "zh" ? "Switch to English" : "切换为简体中文"}</span>
            </CommandItem>
            <CommandItem
              onSelect={() =>
                run(() => window.open(docUrl(lang, "getting-started"), "_blank", "noopener,noreferrer"))
              }
            >
              <BookOpenIcon />
              <span>{t("officialDocs")}</span>
            </CommandItem>
          </CommandGroup>

          {data.rules.length > 0 && (
            <>
              <CommandSeparator />
              <CommandGroup heading={t("commandRules")}>
                {data.rules.slice(0, 12).map((rule, idx) => {
                  const id = String(rule.id || `rule-${idx + 1}`);
                  return (
                    <CommandItem
                      key={id}
                      value={`rule ${id} ${rule.type || "forward"}`}
                      onSelect={() => run(() => onOpenRule(id))}
                    >
                      <ArrowLeftRightIcon />
                      <span className="truncate font-mono text-xs">{id}</span>
                    </CommandItem>
                  );
                })}
              </CommandGroup>
            </>
          )}

          {driverEntries.length > 0 && (
            <>
              <CommandSeparator />
              <CommandGroup heading={t("commandDrivers")}>
                {driverEntries.map(([instId, st]) => (
                  <CommandItem
                    key={instId}
                    value={`driver ${instId} ${st.platform}`}
                    onSelect={() => run(() => onOpenDriver(instId))}
                  >
                    <PlatformIcon platform={st.platform} className="size-4" />
                    <span className="font-mono text-xs">{instId}</span>
                    <span className="ml-auto text-xs text-muted-foreground">
                      {st.platform}
                    </span>
                  </CommandItem>
                ))}
              </CommandGroup>
            </>
          )}
        </CommandList>
      </Command>
    </CommandDialog>
  );
}
