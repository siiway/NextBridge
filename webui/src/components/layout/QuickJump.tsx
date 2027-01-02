import * as React from "react";
import {
  ArrowLeftRightIcon,
  BookOpenIcon,
  FlaskConicalIcon,
  LanguagesIcon,
  MoonIcon,
  PlusIcon,
  RefreshCwIcon,
  SunIcon,
} from "lucide-react";
import {
  Command,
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
import { NAV_GROUPS, type NavigateTarget } from "@/lib/navigation";
import { PlatformIcon } from "@/components/platform-icon";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";

export function QuickJump({
  cmdOpen,
  setCmdOpen,
  go,
}: {
  cmdOpen: boolean;
  setCmdOpen: (open: boolean) => void;
  go: NavigateTarget;
}) {
  const { lang, t, toggleLang } = useI18n();
  const { resolvedScheme, toggleQuick } = useTheme();
  const { data, reloadAll } = useAppData();
  const driverEntries = Object.entries(data.drivers);
  const selected = React.useRef(false);
  function run(action: () => void) {
    selected.current = true;
    setCmdOpen(false);
    action();
  }

  return (
    <Sheet open={cmdOpen} onOpenChange={setCmdOpen}>
      <SheetContent
        size="md"
        className="flex flex-col p-0"
        onCloseAutoFocus={(event) => {
          // A new page or editor owns focus. Never block actions on animation completion.
          if (selected.current) event.preventDefault();
          selected.current = false;
        }}
      >
        <SheetHeader className="border-b px-4 py-3">
          <SheetTitle>{t("commandTitle")}</SheetTitle>
          <SheetDescription>{t("commandDesc")}</SheetDescription>
        </SheetHeader>
        <Command className="min-h-0 flex-1 rounded-none!">
          <CommandInput autoFocus placeholder={t("commandTrigger")} />
          <CommandList className="min-h-0 max-h-none flex-1">
            <CommandEmpty>{t("commandEmpty")}</CommandEmpty>
            {NAV_GROUPS.map((group) => (
              <CommandGroup key={group.labelKey} heading={t(group.labelKey)}>
                {group.items.map(({ id, icon: Icon, labelKey }) => (
                  <CommandItem
                    key={id}
                    value={[id, t(labelKey), t(group.labelKey)].join(" ")}
                    onSelect={() => run(() => go(id))}
                  >
                    <Icon />
                    {t(labelKey)}
                  </CommandItem>
                ))}
              </CommandGroup>
            ))}
            <CommandSeparator />
            <CommandGroup heading={t("commandActions")}>
              <CommandItem onSelect={() => run(() => go("rules", { editor: "rule" }))}>
                <PlusIcon />
                <span>{t("newRule")}</span>
              </CommandItem>
              <CommandItem onSelect={() => run(() => go("rules", { editor: "simulate" }))}>
                <FlaskConicalIcon />
                <span>{t("simulatorBtn")}</span>
              </CommandItem>
              <CommandItem onSelect={() => run(() => go("runtime:drivers", { editor: "driver" }))}>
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
                  run(() =>
                    window.open(docUrl(lang, "getting-started"), "_blank", "noopener,noreferrer"),
                  )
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
                  {data.rules.map((rule, idx) => {
                    const id = String(rule.id || `rule-${idx + 1}`);
                    return (
                      <CommandItem
                        key={id}
                        value={`rule ${id} ${rule.type || "forward"}`}
                        onSelect={() => run(() => go("rules", { editor: "rule", id }))}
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
                      onSelect={() => run(() => go("runtime:drivers", { editor: "driver", id: instId }))}
                    >
                      <PlatformIcon platform={st.platform} className="size-4" />
                      <span className="font-mono text-xs">{instId}</span>
                      <span className="ml-auto text-xs text-muted-foreground">{st.platform}</span>
                    </CommandItem>
                  ))}
                </CommandGroup>
              </>
            )}
          </CommandList>
        </Command>
      </SheetContent>
    </Sheet>
  );
}
