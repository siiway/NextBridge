import * as React from "react";
import { PlusIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxGroup,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from "@/components/ui/combobox";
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

/**
 * Searchable single-select Combobox built strictly on shadcn/ui + @base-ui/react.
 * Renders its popup inside a Portal so it never gets clipped or squeezes forms inside Sheets/Dialogs.
 */
export function SmartCombobox({
  options,
  value,
  onValueChange,
  placeholder,
  emptyText = "No matches",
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
  const [query, setQuery] = React.useState("");
  const [isFiltering, setIsFiltering] = React.useState(false);

  const normalizedOptions = React.useMemo(() => {
    const exists = options.some((o) => o.value === value);
    if (allowCustom && value && !exists) {
      return [{ value, label: value, description: undefined, badge: "custom" }, ...options];
    }
    return options;
  }, [options, value, allowCustom]);

  const filteredOptions = React.useMemo(() => {
    if (!isFiltering) return normalizedOptions;
    const q = query.trim().toLowerCase();
    if (!q) return normalizedOptions;
    return normalizedOptions.filter((o) => {
      const hay = `${o.value} ${o.label} ${o.description ?? ""} ${o.badge ?? ""} ${o.keywords ?? ""}`.toLowerCase();
      return hay.includes(q);
    });
  }, [normalizedOptions, isFiltering, query]);

  const showCreateOption = React.useMemo(() => {
    if (!allowCustom || !isFiltering) return false;
    const trimmed = query.trim();
    if (!trimmed) return false;
    return !normalizedOptions.some(
      (o) => o.value.toLowerCase() === trimmed.toLowerCase(),
    );
  }, [allowCustom, isFiltering, query, normalizedOptions]);

  const selectedOption = React.useMemo(
    () => normalizedOptions.find((o) => o.value === value) ?? null,
    [normalizedOptions, value],
  );

  const itemsForDisplay = React.useMemo(() => {
    const list: Array<SmartComboOption & { isCustomCreate?: boolean }> = [
      ...filteredOptions,
    ];
    if (showCreateOption) {
      const trimmed = query.trim();
      list.push({
        value: trimmed,
        label: trimmed,
        isCustomCreate: true,
      });
    }
    return list;
  }, [filteredOptions, showCreateOption, query]);

  return (
    <Combobox
      items={itemsForDisplay}
      value={selectedOption}
      onValueChange={(next: (SmartComboOption & { isCustomCreate?: boolean }) | null) => {
        onValueChange(next ? next.value : "");
        setQuery("");
        setIsFiltering(false);
      }}
      onInputValueChange={(nextInput: string, details) => {
        setQuery(nextInput);
        if (details?.reason === "input-change") {
          setIsFiltering(true);
        } else if (details?.reason === "input-clear") {
          setIsFiltering(false);
        }
      }}
      onOpenChange={(open: boolean) => {
        if (!open) {
          setQuery("");
          setIsFiltering(false);
        }
      }}
      itemToStringLabel={(item: SmartComboOption | null) => (item ? item.label : "")}
      itemToStringValue={(item: SmartComboOption | null) => (item ? item.value : "")}
      isItemEqualToValue={(a: SmartComboOption, b: SmartComboOption) => a.value === b.value}
      disabled={disabled}
      filter={null}
    >
      <ComboboxInput
        id={id}
        aria-label={ariaLabel}
        placeholder={placeholder}
        showClear={showClear && Boolean(value)}
        disabled={disabled}
        className={cn("w-full", className)}
      />
      <ComboboxContent className={cn("min-w-64", contentClassName)}>
        {itemsForDisplay.length === 0 ? (
          <ComboboxEmpty>{emptyText}</ComboboxEmpty>
        ) : (
          <ComboboxList>
            <ComboboxGroup>
              {itemsForDisplay.map((item) => (
                <ComboboxItem
                  key={item.isCustomCreate ? `__create__:${item.value}` : item.value}
                  value={item}
                >
                  {item.isCustomCreate ? (
                    <div className="flex min-w-0 items-center gap-2">
                      <PlusIcon className="shrink-0 text-muted-foreground" />
                      <span className="truncate">
                        {customLabelPrefix}:{" "}
                        <span className="font-mono font-medium">{item.value}</span>
                      </span>
                    </div>
                  ) : (
                    <div className="flex min-w-0 flex-1 items-center gap-2">
                      {item.icon && (
                        <span className="flex shrink-0 items-center">{item.icon}</span>
                      )}
                      {item.dotColorClass && (
                        <span
                          className={cn("size-2 shrink-0 rounded-full", item.dotColorClass)}
                        />
                      )}
                      <div className="flex min-w-0 flex-1 flex-col">
                        <span className="truncate font-medium leading-tight">
                          {item.label}
                        </span>
                        {item.description && (
                          <span className="truncate text-xs text-muted-foreground">
                            {item.description}
                          </span>
                        )}
                      </div>
                      {item.badge && (
                        <Badge
                          variant="outline"
                          className="ml-auto shrink-0 px-1.5 py-0 font-mono text-[10px]"
                        >
                          {item.badge}
                        </Badge>
                      )}
                    </div>
                  )}
                </ComboboxItem>
              ))}
            </ComboboxGroup>
          </ComboboxList>
        )}
      </ComboboxContent>
    </Combobox>
  );
}
