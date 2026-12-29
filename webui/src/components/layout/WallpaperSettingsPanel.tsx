import { useEffect, useRef, useState } from "react";
import {
  ArrowDownIcon,
  ArrowUpIcon,
  EyeIcon,
  PlusIcon,
  RotateCcwIcon,
  Trash2Icon,
  UploadIcon,
} from "lucide-react";
import { toast } from "sonner";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
  CardFooter,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Slider } from "@/components/ui/slider";
import { Separator } from "@/components/ui/separator";
import { Spinner } from "@/components/ui/spinner";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Combobox } from "@/components/ui/combobox";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { WallpaperBackdrop } from "@/components/layout/WallpaperBackdrop";
import { DEFAULT_WALLPAPER_ITEM, TEMPLATE_WALLPAPER } from "@/config";
import { ApiError } from "@/lib/api";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { useAppSettings, validWallpaperUrl, readLegacyWallpapers } from "@/context/app-settings";
import { useI18n, type TranslateFn } from "@/context/i18n-context";
import { cn } from "@/lib/utils";
import type { AuthWallpapersConfig, WallpaperItem } from "@/types";

function clampInterval(text: string) {
  return Math.min(300, Math.max(3, Math.round(Number(text) || 8)));
}

function sourceBadgeLabel(item: WallpaperItem, t: TranslateFn): string {
  if (item.builtin || item.source === "builtin") return t("wp.sourceBuiltin");
  if (item.source === "upload" || item.url.startsWith("data:") || item.url.startsWith("blob:")) {
    return t("wp.sourceUpload");
  }
  return t("wp.sourceUrl");
}

function readFileAsDataUrl(file: File, errMsg: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error(errMsg));
    reader.readAsDataURL(file);
  });
}

export function WallpaperSettingsPanel() {
  const { wallpapers, status, reloadWallpapers, saveWallpapers } = useAppSettings();
  const [legacy, setLegacy] = useState(readLegacyWallpapers);
  const [imported, setImported] = useState(false);
  const [saving, setSaving] = useState(false);
  const [conflict, setConflict] = useState(false);
  const { t } = useI18n();
  const [config, setConfig] = useState<AuthWallpapersConfig>(wallpapers);
  const [uploading, setUploading] = useState(false);
  const [previewIndex, setPreviewIndex] = useState(0);
  const [previewMode, setPreviewMode] = useState<"ltr" | "radial">("ltr");
  const [intervalText, setIntervalText] = useState(String(wallpapers.intervalSeconds));
  const [newUrl, setNewUrl] = useState("");
  const [newLabel, setNewLabel] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setConflict(false);
    setImported(false);
    setConfig(wallpapers);
    setIntervalText(String(wallpapers.intervalSeconds));
    setPreviewIndex(0);
  }, [wallpapers]);

  function addItems(items: WallpaperItem[]) {
    // The first custom wallpaper should replace the stock placeholder, not follow it.
    const previous = config.items.length === 1 && config.items[0].builtin ? [] : config.items;
    setConfig({ ...config, items: [...previous, ...items] });
    setPreviewIndex(previous.length);
  }

  const handleUploadFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const remaining =
      config.items.length === 1 && config.items[0].builtin ? 20 : 20 - config.items.length;
    if (files.length > remaining) {
      toast.error(t("wp.maxError"));
      return;
    }
    setUploading(true);
    try {
      const added: WallpaperItem[] = [];
      for (const file of Array.from(files)) {
        if (file.size > 2_000_000 || !/^image\/(jpeg|png|webp|avif|gif)$/.test(file.type)) {
          throw new Error(t("wp.fileError"));
        }
        const url = await readFileAsDataUrl(file, t("wp.readFailed"));
        added.push({
          id: `local-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
          url,
          label: file.name.replace(/\.[^.]+$/, "") || t("wp.localImage"),
          builtin: false,
          source: "upload",
        });
      }
      addItems(added);
      toast.success(t("wp.addedToast", { count: added.length }));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("wp.addFailed"));
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const handleAddUrl = (e: React.FormEvent) => {
    e.preventDefault();
    const url = newUrl.trim();
    if (!validWallpaperUrl(url)) {
      toast.error(t("wp.invalidUrl"));
      return;
    }
    if (config.items.length >= 20) {
      toast.error(t("wp.maxError"));
      return;
    }
    const item: WallpaperItem = {
      id: `url-${Date.now().toString(36)}`,
      url,
      label: newLabel.trim() || t("wp.customName", { index: config.items.length + 1 }),
      builtin: false,
      source: "url",
    };
    addItems([item]);
    setNewUrl("");
    setNewLabel("");
  };

  const moveItem = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= config.items.length) return;
    const next = [...config.items];
    const [picked] = next.splice(index, 1);
    next.splice(target, 0, picked);
    setConfig((prev) => ({ ...prev, items: next }));
    setPreviewIndex(target);
  };

  const removeItem = (index: number) => {
    if (config.items.length <= 1) {
      toast.error(t("wp.keepOne"));
      return;
    }
    const next = config.items.filter((_, idx) => idx !== index);
    setConfig((prev) => ({ ...prev, items: next }));
    setPreviewIndex((prev) => Math.max(0, Math.min(prev, next.length - 1)));
  };

  async function save(reset = false) {
    if (saving || uploading || status !== "ready") return;
    setSaving(true);
    try {
      await saveWallpapers(reset ? null : { ...config, intervalSeconds: clampInterval(intervalText) });
      if (imported && !reset) {
        try {
          localStorage.removeItem("nb-wallpapers");
        } catch {
          /* The published copy is independent. */
        }
        setLegacy(null);
      }
      toast.success(t(reset ? "wp.restored" : "wp.saved"));
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) setConflict(true);
      else if (err instanceof ApiError && (err.status === 400 || err.status === 413))
        toast.error(t("wp.invalidUpload"));
      else toast.error(t("wp.storageWarn"));
    } finally {
      setSaving(false);
    }
  }

  if (status === "loading") return <Spinner aria-label={t("loading")} />;
  if (status === "error")
    return (
      <Alert variant="destructive">
        <AlertDescription>{t("wp.loadError")}</AlertDescription>
        <Button variant="outline" onClick={reloadWallpapers}>
          {t("refresh")}
        </Button>
      </Alert>
    );

  const alternative = config.items.some((item) => item.id === "bridge")
    ? TEMPLATE_WALLPAPER
    : DEFAULT_WALLPAPER_ITEM;

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("wp.title")}</CardTitle>
        <CardDescription>{t("wp.desc")}</CardDescription>
      </CardHeader>
      {conflict && (
        <CardContent>
          <Alert variant="destructive">
            <AlertDescription>{t("wp.conflict")}</AlertDescription>
            <Button variant="outline" size="sm" onClick={reloadWallpapers}>
              {t("reloadLatest")}
            </Button>
          </Alert>
        </CardContent>
      )}
      <CardContent inert={saving || uploading} className="grid min-w-0 items-start gap-5 xl:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-5">
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
              <ToggleGroup
                type="single"
                size="sm"
                variant="outline"
                value={previewMode}
                onValueChange={(v) => v && setPreviewMode(v as "ltr" | "radial")}
              >
                <ToggleGroupItem value="ltr">{t("wp.previewLtr")}</ToggleGroupItem>
                <ToggleGroupItem value="radial">{t("wp.previewRadial")}</ToggleGroupItem>
              </ToggleGroup>
              <span className="tabular-nums">{t("wp.blurLabel", { px: config.blurStrength })}</span>
            </div>
            <div className="relative aspect-video w-full overflow-hidden rounded-lg border">
              <WallpaperBackdrop
                config={config}
                activeIndexOverride={previewIndex}
                blurMode={previewMode}
                className="size-full"
              />
            </div>
          </div>

          <Separator />

          {/* Rotation & progressive blur settings */}
          <FieldGroup>
            <Field
              orientation="horizontal"
              className="items-center justify-between rounded-lg border p-3"
            >
              <div>
                <FieldLabel htmlFor="wp-rotation">{t("wp.rotation")}</FieldLabel>
                <FieldDescription>{t("wp.rotationDesc")}</FieldDescription>
              </div>
              <Switch
                id="wp-rotation"
                checked={config.rotationEnabled}
                onCheckedChange={(v) => setConfig((prev) => ({ ...prev, rotationEnabled: v }))}
              />
            </Field>

            <div className="grid gap-4 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="wp-interval">{t("wp.interval")}</FieldLabel>
                <Input
                  id="wp-interval"
                  type="number"
                  min={3}
                  max={300}
                  value={intervalText}
                  onChange={(event) => setIntervalText(event.target.value)}
                  onBlur={() => setIntervalText(String(clampInterval(intervalText)))}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="wp-order">{t("wp.order")}</FieldLabel>
                <Combobox
                  id="wp-order"
                  searchable={false}
                  value={config.order}
                  onValueChange={(v) =>
                    setConfig((prev) => ({
                      ...prev,
                      order: v as "sequential" | "random",
                    }))
                  }
                  options={[
                    { value: "sequential", label: t("wp.orderSequential") },
                    { value: "random", label: t("wp.orderRandom") },
                  ]}
                />
              </Field>
            </div>

            <Field>
              <div className="flex items-center justify-between">
                <FieldLabel htmlFor="wp-blur">{t("wp.blurStrength")}</FieldLabel>
                <span className="font-mono text-xs text-muted-foreground tabular-nums">
                  {config.blurStrength} px
                </span>
              </div>
              <Slider
                id="wp-blur"
                min={0}
                max={48}
                step={1}
                value={[config.blurStrength]}
                onValueChange={(vals) => setConfig((prev) => ({ ...prev, blurStrength: vals[0] ?? 24 }))}
              />
              <FieldDescription>{t("wp.blurDesc")}</FieldDescription>
            </Field>
          </FieldGroup>
        </div>
        {/* Upload & URL add */}
        <div className="flex min-w-0 flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm font-medium tabular-nums">
              {t("wp.listCount", { count: config.items.length })}
            </span>
            <div className="flex items-center gap-2">
              <input
                ref={fileRef}
                type="file"
                accept=".jpg,.jpeg,.png,.webp,.gif,.avif"
                multiple
                className="hidden"
                onChange={(e) => void handleUploadFiles(e.target.files)}
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={uploading || config.items.length >= 20}
                onClick={() => fileRef.current?.click()}
              >
                {uploading ? (
                  <Spinner data-icon="inline-start" />
                ) : (
                  <UploadIcon data-icon="inline-start" />
                )}
                {t("wp.uploadBtn")}
              </Button>
            </div>
          </div>

          {legacy && !imported && (
            <Button
              variant="outline"
              disabled={saving || uploading}
              onClick={() => {
                setConfig(legacy);
                setIntervalText(String(legacy.intervalSeconds));
                setPreviewIndex(0);
                setImported(true);
                toast.info(t("wp.imported"));
              }}
            >
              {t("wp.import")}
            </Button>
          )}
          <form
            onSubmit={handleAddUrl}
            className="flex flex-col gap-2 rounded-lg border bg-muted/30 p-3"
          >
            <FieldGroup className="gap-2">
              <Field>
                <FieldLabel htmlFor="wp-url">{t("wp.addUrlLabel")}</FieldLabel>
                <Input
                  id="wp-url"
                  maxLength={4096}
                  placeholder="https://example.com/wallpaper.jpg"
                  value={newUrl}
                  onChange={(e) => setNewUrl(e.target.value)}
                />
              </Field>
              <div className="flex items-center gap-2">
                <Input
                  maxLength={255}
                  aria-label={t("wp.nameAria")}
                  placeholder={t("wp.namePlaceholder")}
                  value={newLabel}
                  onChange={(e) => setNewLabel(e.target.value)}
                />
                <Button type="submit" variant="secondary" size="sm" className="shrink-0">
                  <PlusIcon data-icon="inline-start" />
                  {t("common.add")}
                </Button>
              </div>
            </FieldGroup>
          </form>

          <div className="flex flex-col gap-2">
            {config.items.map((item, idx) => {
              const selected = idx === previewIndex;
              return (
                <div
                  key={`${item.id}-${idx}`}
                  className={cn(
                    "flex items-center gap-3 rounded-lg border p-2 transition-colors",
                    selected ? "border-primary/50 bg-accent/40" : "border-border",
                  )}
                >
                  <img
                    referrerPolicy="no-referrer"
                    src={item.url}
                    alt={item.label}
                    loading="lazy"
                    className="size-12 shrink-0 rounded-md object-cover"
                  />
                  <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate text-sm font-medium">{item.label}</span>
                      <Badge variant="outline" className="shrink-0 text-[10px]">
                        {sourceBadgeLabel(item, t)}
                      </Badge>
                    </div>
                    <span className="truncate font-mono text-xs text-muted-foreground">
                      {item.builtin
                        ? "NextBridge"
                        : item.asset
                          ? t("wp.onServer")
                          : item.url.startsWith("data:")
                            ? t("wp.embeddedData")
                            : item.url}
                    </span>
                  </div>
                  <div className="grid shrink-0 grid-cols-2 gap-0.5 sm:flex">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      aria-label={t("wp.previewItem")}
                      onClick={() => setPreviewIndex(idx)}
                    >
                      <EyeIcon />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      aria-label={t("wp.moveUp")}
                      disabled={idx === 0}
                      onClick={() => moveItem(idx, -1)}
                    >
                      <ArrowUpIcon />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      aria-label={t("wp.moveDown")}
                      disabled={idx === config.items.length - 1}
                      onClick={() => moveItem(idx, 1)}
                    >
                      <ArrowDownIcon />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      aria-label={t("wp.removeItem")}
                      disabled={config.items.length <= 1}
                      onClick={() => removeItem(idx)}
                    >
                      <Trash2Icon />
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </CardContent>
      <CardFooter className="flex flex-wrap gap-2">
        <Button
          variant="outline"
          size="sm"
          disabled={saving || uploading || conflict}
          onClick={() => void save(true)}
        >
          <RotateCcwIcon data-icon="inline-start" />
          {t("wp.restoreDefault")}
        </Button>
        <Button
          variant="secondary"
          size="sm"
          disabled={saving || uploading}
          onClick={() => {
            const custom = config.items.filter((item) => !item.builtin);
            if (custom.length >= 20) return toast.error(t("wp.maxError"));
            setConfig({ ...config, items: [alternative, ...custom] });
            setPreviewIndex(0);
          }}
        >
          {t(alternative.id === "bridge" ? "wp.bridge" : "wp.template")}
        </Button>
        <Button
          className="ml-auto"
          size="sm"
          disabled={saving || uploading || conflict}
          onClick={() => void save()}
        >
          {saving && <Spinner data-icon="inline-start" />}
          {t("wp.saveConfig")}
        </Button>
      </CardFooter>
    </Card>
  );
}
