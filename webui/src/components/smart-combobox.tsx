import * as React from "react";
import { ChevronsUpDownIcon, PlusIcon, XIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useI18n } from "@/context/i18n-context";
import { cn } from "@/lib/utils";

export interface SmartComboOption {
  value: string;
  label: string;
  description?: string;
  badge?: string;
  dotColorClass?: string;
  icon?: React.ReactNode;
  keywords?: string;
}

// The template combobox is a fixed option list. Compose the same primitives for rich and custom entries.
export function SmartCombobox({
  options,
  value,
  onValueChange,
  placeholder,
  emptyText,
  allowCustom = false,
  customLabelPrefix = "Use",
  showClear = false,
  disabled = false,
  id,
  className,
  contentClassName,
  ariaLabel,
}: {
  options: SmartComboOption[];
  value: string;
  onValueChange: (next: string) => void;
  placeholder?: string;
  emptyText?: string;
  allowCustom?: boolean;
  customLabelPrefix?: string;
  showClear?: boolean;
  disabled?: boolean;
  id?: string;
  className?: string;
  contentClassName?: string;
  ariaLabel?: string;
}) {
  const { t } = useI18n();
  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState("");
  const selected = options.find((option) => option.value === value);
  const choices: SmartComboOption[] = allowCustom && value && !selected
    ? [{ value, label: value }, ...options]
    : options;
  const trimmed = query.trim();
  const search = trimmed.toLowerCase();
  const matches = !search ? choices : choices.filter((item) =>
    [item.value, item.label, item.description, item.badge, item.keywords]
      .some((term) => term?.toLowerCase().includes(search)),
  );
  const canCreate = allowCustom && trimmed !== "" &&
    !choices.some((option) => option.value.toLowerCase() === search);

  function select(next: string) {
    onValueChange(next);
    setOpen(false);
    setQuery("");
  }

  return (
    <div className={cn("flex w-full min-w-0 items-center gap-1", className)}>
      <Popover
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) setQuery("");
        }}
      >
        <PopoverTrigger asChild>
          <Button
            id={id}
            type="button"
            variant="outline"
            role="combobox"
            aria-expanded={open}
            aria-label={ariaLabel ?? (id ? undefined : placeholder)}
            disabled={disabled}
            className="min-w-0 flex-1 justify-between"
          >
            {selected?.icon}
            <span className="truncate">{selected?.label ?? (value || placeholder)}</span>
            <ChevronsUpDownIcon data-icon="inline-end" />
          </Button>
        </PopoverTrigger>
        <PopoverContent
          align="start"
          collisionPadding={12}
          className={cn(
            "w-(--radix-popover-trigger-width) min-w-60 max-w-[calc(100vw-1.5rem)] p-0",
            contentClassName,
          )}
        >
          <Command
            shouldFilter={false}
            label={ariaLabel ?? placeholder}
            className="max-h-(--radix-popover-content-available-height)"
          >
            <CommandInput value={query} onValueChange={setQuery} placeholder={placeholder} />
            <CommandList onWheel={(event) => event.stopPropagation()}>
              <CommandEmpty>{emptyText ?? t("commandEmpty")}</CommandEmpty>
              <CommandGroup>
                {matches.map((item) => (
                  <CommandItem
                    key={item.value}
                    value={`option:${item.value}`}
                    data-checked={item.value === value}
                    onSelect={() => select(item.value)}
                  >
                    {item.icon}
                    {item.dotColorClass && (
                      <span className={cn("size-2 shrink-0 rounded-full", item.dotColorClass)} />
                    )}
                    <div className="flex min-w-0 flex-1 flex-col">
                      <span className="truncate">{item.label}</span>
                      {item.description && (
                        <span className="truncate text-xs text-muted-foreground">
                          {item.description}
                        </span>
                      )}
                    </div>
                    {item.badge && <Badge variant="outline">{item.badge}</Badge>}
                  </CommandItem>
                ))}
                {canCreate && (
                  <CommandItem value="create" onSelect={() => select(trimmed)}>
                    <PlusIcon />
                    <span className="truncate">{customLabelPrefix}: {trimmed}</span>
                  </CommandItem>
                )}
              </CommandGroup>
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
      {showClear && value && (
        <Button
          type="button"
          size="icon"
          variant="ghost"
          disabled={disabled}
          aria-label={t("topologyClear")}
          onClick={() => select("")}
        >
          <XIcon />
        </Button>
      )}
    </div>
  );
}
