import {
  AlertCircleIcon,
  AlertTriangleIcon,
  CheckCircle2Icon,
  ExternalLinkIcon,
  HelpCircleIcon,
  InfoIcon,
  PauseCircleIcon,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/popover";
import { useI18n } from "@/context/i18n-context";
import { docUrl, getPlatformDoc } from "@/lib/docs-catalog";
import { cn } from "@/lib/utils";
import { PlatformIcon } from "./platform-icon";

export function DocsLinkButton({
  slug,
  label,
  variant = "outline",
  size = "default",
  className,
}: {
  slug: string;
  label?: string;
  variant?: "outline" | "ghost" | "link" | "secondary";
  size?: "xs" | "sm" | "default" | "lg";
  className?: string;
}) {
  const { lang, t } = useI18n();
  return (
    <Button asChild variant={variant} size={size} className={className}>
      <a href={docUrl(lang, slug)} target="_blank" rel="noopener noreferrer">
        {label ?? t("openDocs")}
        <ExternalLinkIcon data-icon="inline-end" />
      </a>
    </Button>
  );
}

export function ConfigHelpPopover({
  title,
  description,
  defaultValue,
  example,
  docSlug,
}: {
  title: string;
  description: string;
  defaultValue?: string;
  example?: string;
  docSlug?: string;
}) {
  const { t } = useI18n();
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          className="size-6 text-muted-foreground hover:text-foreground"
          aria-label={title}
        >
          <HelpCircleIcon />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-80 max-w-[calc(100vw-2rem)] max-h-(--radix-popover-content-available-height) overflow-y-auto">
        <PopoverHeader>
          <PopoverTitle className="font-mono text-xs">{title}</PopoverTitle>
          <PopoverDescription className="leading-relaxed">
            {description}
          </PopoverDescription>
        </PopoverHeader>
        {(defaultValue || example) && (
          <div className="mt-2 flex flex-col gap-1 rounded-md border bg-muted/50 px-2.5 py-2 font-mono text-xs">
            {defaultValue && (
              <div className="flex items-center justify-between gap-2">
                <span className="text-muted-foreground">{t("defaultPrefix")}</span>
                <span className="truncate text-foreground">{defaultValue}</span>
              </div>
            )}
            {example && (
              <div className="flex items-center justify-between gap-2">
                <span className="text-muted-foreground">{t("examplePrefix")}</span>
                <span className="truncate text-foreground">{example}</span>
              </div>
            )}
          </div>
        )}
        {docSlug && (
          <div className="flex justify-end">
            <DocsLinkButton slug={docSlug} variant="ghost" size="sm" />
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}

export function PlatformTag({
  platform,
  className,
}: {
  platform: string;
  className?: string;
}) {
  const meta = getPlatformDoc(platform);
  const short = meta?.short ?? (platform ? platform.slice(0, 2).toUpperCase() : "?");
  return (
    <Badge variant="outline" className={cn("gap-1.5 font-mono text-[11px]", className)}>
      <PlatformIcon platform={platform} className="size-3.5" />
      {short}
    </Badge>
  );
}

export function HealthBadge({ health }: { health: string }) {
  const { t } = useI18n();
  if (health === "healthy") {
    return (
      <Badge variant="secondary" className="gap-1.5">
        <span className="size-1.5 rounded-full bg-status-healthy" />
        {t("stateHealthy")}
      </Badge>
    );
  }
  if (health === "starting" || health === "degraded") {
    return (
      <Badge variant="outline" className="gap-1.5">
        <span className="size-1.5 rounded-full bg-status-warning" />
        {t(health === "starting" ? "stateStarting" : "stateDegraded")}
      </Badge>
    );
  }
  if (health === "unhealthy" || health === "error") {
    return (
      <Badge variant="destructive" className="gap-1">
        <AlertCircleIcon data-icon="inline-start" />
        {t("stateUnhealthy")}
      </Badge>
    );
  }
  if (health === "stopped") {
    return (
      <Badge variant="outline" className="gap-1 text-muted-foreground">
        <PauseCircleIcon data-icon="inline-start" />
        {t("stateStopped")}
      </Badge>
    );
  }
  return (
    <Badge variant="outline" className="gap-1 text-muted-foreground">
      <InfoIcon data-icon="inline-start" />
      {t("stateUnknown")}
    </Badge>
  );
}

export function PluginStateBadge({ state }: { state: string }) {
  const { t } = useI18n();
  if (state === "ENABLED") {
    return (
      <Badge variant="secondary" className="gap-1">
        <CheckCircle2Icon data-icon="inline-start" className="text-status-healthy" />
        {t("stateEnabled")}
      </Badge>
    );
  }
  if (state === "ERROR") {
    return (
      <Badge variant="destructive" className="gap-1">
        <AlertTriangleIcon data-icon="inline-start" />
        {t("stateError")}
      </Badge>
    );
  }
  if (state === "LOADED") {
    return (
      <Badge variant="outline" className="gap-1">
        <InfoIcon data-icon="inline-start" />
        {t("stateLoaded")}
      </Badge>
    );
  }
  if (state === "DISABLED") {
    return (
      <Badge variant="outline" className="gap-1 text-muted-foreground">
        <PauseCircleIcon data-icon="inline-start" />
        {t("stateDisabled")}
      </Badge>
    );
  }
  return <Badge variant="outline">{state}</Badge>;
}
