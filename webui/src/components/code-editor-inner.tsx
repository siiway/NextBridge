import * as React from "react";
import {
  closeBrackets,
  closeBracketsKeymap,
} from "@codemirror/autocomplete";
import {
  defaultKeymap,
  history,
  historyKeymap,
  indentWithTab,
} from "@codemirror/commands";
import { bracketMatching, indentUnit } from "@codemirror/language";
import { linter, lintKeymap, type Diagnostic } from "@codemirror/lint";
import { highlightSelectionMatches, search, searchKeymap } from "@codemirror/search";
import { Compartment, EditorState } from "@codemirror/state";
import {
  drawSelection,
  dropCursor,
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
} from "@codemirror/view";
import {
  AlertCircleIcon,
  CheckCircle2Icon,
  CheckIcon,
  CopyIcon,
  WrapTextIcon,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { useI18n } from "@/context/i18n-context";
import { useTheme } from "@/context/theme-context";
import {
  lineColToOffset,
  parseConfig,
  type ConfigFormat,
} from "@/lib/config-format";
import { createShikiHighlightExtension } from "@/lib/shiki-highlighter";
import { cn } from "@/lib/utils";
import type { CodeEditorProps } from "./code-editor";

function buildEditorTheme(
  scheme: "light" | "dark",
  minHeight: string,
  maxHeight: string,
  compact: boolean,
  fillHeight: boolean,
) {
  return EditorView.theme(
    {
      "&": {
        backgroundColor: "var(--background)",
        color: "var(--foreground)",
        fontSize: compact ? "12px" : "13px",
        fontFamily: "var(--font-mono)",
        ...(fillHeight ? { height: "100%" } : {}),
      },
      ".cm-scroller": {
        overflow: "auto",
        ...(fillHeight
          ? { height: "100%", minHeight: "0", maxHeight: "none" }
          : { minHeight, maxHeight }),
        lineHeight: "1.6",
        fontFamily: "var(--font-mono)",
      },
      ".cm-content": {
        padding: compact ? "8px 10px" : "12px 0",
        caretColor: "var(--foreground)",
      },
      ".cm-line": {
        padding: compact ? "0 2px" : "0 12px",
      },
      "&.cm-focused": {
        outline: "none",
      },
      ".cm-gutters": {
        backgroundColor: "color-mix(in oklch, var(--muted) 45%, transparent)",
        color: "var(--muted-foreground)",
        borderRight: "1px solid var(--border)",
        userSelect: "none",
      },
      ".cm-lineNumbers .cm-gutterElement": {
        padding: "0 10px 0 8px",
        minWidth: "2.5rem",
        fontSize: "11px",
      },
      ".cm-activeLine": {
        backgroundColor:
          scheme === "dark"
            ? "oklch(1 0 0 / 4%)"
            : "oklch(0 0 0 / 2.5%)",
      },
      ".cm-activeLineGutter": {
        backgroundColor:
          scheme === "dark"
            ? "oklch(1 0 0 / 6%)"
            : "oklch(0 0 0 / 4%)",
        color: "var(--foreground)",
      },
      ".cm-selectionBackground, &.cm-focused .cm-selectionBackground, ::selection": {
        backgroundColor:
          scheme === "dark"
            ? "oklch(0.6 0.14 250 / 32%)"
            : "oklch(0.65 0.15 250 / 22%)",
      },
      ".cm-cursor, .cm-dropCursor": {
        borderLeftColor: "var(--foreground)",
      },
      ".cm-matchingBracket": {
        backgroundColor:
          scheme === "dark"
            ? "oklch(1 0 0 / 14%)"
            : "oklch(0 0 0 / 9%)",
        outline: "1px solid var(--border)",
      },
      ".cm-panels": {
        backgroundColor: "var(--muted)",
        color: "var(--foreground)",
        borderBottom: "1px solid var(--border)",
      },
      ".cm-panels.cm-panels-top": {
        borderBottom: "1px solid var(--border)",
      },
      ".cm-search": {
        display: "flex",
        flexWrap: "wrap",
        alignItems: "center",
        gap: "4px",
        padding: "6px 10px",
        fontFamily: "var(--font-sans)",
        fontSize: "12px",
      },
      ".cm-textfield": {
        backgroundColor: "var(--background)",
        color: "var(--foreground)",
        border: "1px solid var(--input)",
        borderRadius: "6px",
        padding: "2px 6px",
        fontSize: "12px",
      },
      ".cm-button": {
        backgroundImage: "none",
        backgroundColor: "var(--secondary)",
        color: "var(--secondary-foreground)",
        border: "1px solid var(--border)",
        borderRadius: "6px",
        padding: "2px 8px",
        fontSize: "12px",
        cursor: "pointer",
      },
      ".cm-tooltip": {
        backgroundColor: "var(--popover)",
        color: "var(--popover-foreground)",
        border: "1px solid var(--border)",
        borderRadius: "6px",
        fontFamily: "var(--font-sans)",
        fontSize: "12px",
      },
      ".cm-lintRange-error": {
        backgroundImage: "none",
        textDecoration: "wavy underline var(--destructive)",
        textDecorationSkipInk: "none",
      },
      ".cm-diagnostic-error": {
        borderLeft: "3px solid var(--destructive)",
        padding: "4px 8px",
      },
    },
    { dark: scheme === "dark" },
  );
}

export default function CodeEditorInner({
  value,
  onChange,
  language,
  readOnly = false,
  compact = false,
  allowAnyRoot = false,
  minHeight,
  maxHeight,
  resizable = false,
  defaultHeight,
  ariaLabel,
  className,
  onValidityChange,
}: CodeEditorProps) {
  const { t } = useI18n();
  const { resolvedScheme } = useTheme();
  const hostRef = React.useRef<HTMLDivElement | null>(null);
  const viewRef = React.useRef<EditorView | null>(null);
  const onChangeRef = React.useRef(onChange);
  const onValidityRef = React.useRef(onValidityChange);
  onChangeRef.current = onChange;
  onValidityRef.current = onValidityChange;

  const [wrapLines, setWrapLines] = React.useState(compact);
  const [copied, setCopied] = React.useState(false);
  const [height, setHeight] = React.useState<string | null>(resizable ? (defaultHeight ?? null) : null);
  const resizeRef = React.useRef<{ startY: number; startHeight: number; pointerId: number } | null>(null);
  const [syntaxStatus, setSyntaxStatus] = React.useState<{
    valid: boolean;
    message?: string;
    line?: number;
  }>({ valid: true });

  const resolvedMin = minHeight ?? (compact ? "96px" : "320px");
  const resolvedMax = maxHeight ?? (compact ? "220px" : "600px");
  const fillHeight = resizable && height !== null;

  const compartmentsRef = React.useRef({
    shiki: new Compartment(),
    theme: new Compartment(),
    wrap: new Compartment(),
    readOnly: new Compartment(),
    lint: new Compartment(),
  });

  const makeLinter = React.useCallback(
    (lang: ConfigFormat, anyRoot: boolean) =>
      linter(
        (view): Diagnostic[] => {
          const text = view.state.doc.toString();
          const res = parseConfig(text, lang, { allowAnyRoot: anyRoot });
          if (res.ok) {
            setSyntaxStatus({ valid: true });
            onValidityRef.current?.(true);
            return [];
          }
          setSyntaxStatus({
            valid: false,
            message: res.message,
            line: res.line,
          });
          onValidityRef.current?.(false, res.message);
          const { from, to } = lineColToOffset(text, res.line, res.column);
          return [
            {
              from,
              to,
              severity: "error",
              message: res.message,
            },
          ];
        },
        { delay: 200 },
      ),
    [],
  );

  // Create editor once on mount
  React.useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const comps = compartmentsRef.current;

    const extensions = [
      ...(compact ? [] : [lineNumbers(), highlightActiveLineGutter()]),
      highlightActiveLine(),
      history(),
      drawSelection(),
      dropCursor(),
      bracketMatching(),
      closeBrackets(),
      highlightSelectionMatches(),
      indentUnit.of("  "),
      search({ top: true }),
      keymap.of([
        indentWithTab,
        ...closeBracketsKeymap,
        ...defaultKeymap,
        ...searchKeymap,
        ...historyKeymap,
        ...lintKeymap,
      ]),
      EditorView.contentAttributes.of({
        spellcheck: "false",
        autocapitalize: "off",
        autocomplete: "off",
        ...(ariaLabel ? { "aria-label": ariaLabel } : {}),
      }),
      EditorView.updateListener.of((update) => {
        if (update.docChanged) {
          onChangeRef.current?.(update.state.doc.toString());
        }
      }),
      comps.shiki.of(createShikiHighlightExtension(language, resolvedScheme)),
      comps.theme.of(
        buildEditorTheme(resolvedScheme, resolvedMin, resolvedMax, compact, fillHeight),
      ),
      comps.wrap.of(wrapLines ? EditorView.lineWrapping : []),
      comps.readOnly.of(EditorState.readOnly.of(readOnly)),
      comps.lint.of(makeLinter(language, allowAnyRoot)),
    ];

    const state = EditorState.create({ doc: value, extensions });
    const view = new EditorView({ state, parent: host });
    viewRef.current = view;

    return () => {
      view.destroy();
      viewRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Sync external value changes without breaking cursor/undo history
  React.useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const current = view.state.doc.toString();
    if (value !== current) {
      view.dispatch({
        changes: { from: 0, to: current.length, insert: value },
      });
    }
  }, [value]);

  // Reconfigure Shiki language & theme dynamically
  React.useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const comps = compartmentsRef.current;
    view.dispatch({
      effects: [
        comps.shiki.reconfigure(
          createShikiHighlightExtension(language, resolvedScheme),
        ),
        comps.theme.reconfigure(
          buildEditorTheme(resolvedScheme, resolvedMin, resolvedMax, compact, fillHeight),
        ),
      ],
    });
  }, [language, resolvedScheme, resolvedMin, resolvedMax, compact, fillHeight]);

  // Reconfigure linter when format or allowAnyRoot changes
  React.useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: compartmentsRef.current.lint.reconfigure(
        makeLinter(language, allowAnyRoot),
      ),
    });
    const res = parseConfig(view.state.doc.toString(), language, {
      allowAnyRoot,
    });
    if (res.ok) {
      setSyntaxStatus({ valid: true });
      onValidityRef.current?.(true);
    } else {
      setSyntaxStatus({ valid: false, message: res.message, line: res.line });
      onValidityRef.current?.(false, res.message);
    }
  }, [language, allowAnyRoot, makeLinter]);

  // Reconfigure wrap lines
  React.useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: compartmentsRef.current.wrap.reconfigure(
        wrapLines ? EditorView.lineWrapping : [],
      ),
    });
  }, [wrapLines]);

  // Reconfigure readOnly
  React.useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: compartmentsRef.current.readOnly.reconfigure(
        EditorState.readOnly.of(readOnly),
      ),
    });
  }, [readOnly]);

  function startResize(event: React.PointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || !hostRef.current) return;
    const wrapper = hostRef.current.parentElement;
    if (!wrapper) return;
    event.preventDefault();
    const startHeight = wrapper.getBoundingClientRect().height;
    const pointerId = event.pointerId;
    resizeRef.current = { startY: event.clientY, startHeight, pointerId };
    event.currentTarget.setPointerCapture(pointerId);
  }

  function moveResize(event: React.PointerEvent<HTMLDivElement>) {
    const state = resizeRef.current;
    if (!state || state.pointerId !== event.pointerId) return;
    const min = 160;
    const max = Math.max(min, window.innerHeight - 220);
    const next = Math.min(max, Math.max(min, state.startHeight + event.clientY - state.startY));
    setHeight(`${Math.round(next)}px`);
  }

  function endResize(event: React.PointerEvent<HTMLDivElement>) {
    if (resizeRef.current?.pointerId === event.pointerId) {
      resizeRef.current = null;
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
    }
  }

  function resizeBy(delta: number) {
    if (!hostRef.current) return;
    const wrapper = hostRef.current.parentElement;
    if (!wrapper) return;
    const min = 160;
    const max = Math.max(min, window.innerHeight - 220);
    const next = Math.min(max, Math.max(min, wrapper.getBoundingClientRect().height + delta));
    setHeight(`${Math.round(next)}px`);
  }

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      toast.success(t("copied"));
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.error(t("actionFailed"));
    }
  }

  return (
    <div
      style={height ? { height } : undefined}
      className={cn(
        "flex flex-col overflow-hidden rounded-md border border-input bg-background transition-[color,box-shadow] focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/50",
        !syntaxStatus.valid && "border-destructive focus-within:border-destructive focus-within:ring-destructive/20",
        className,
      )}
    >
      {!compact && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-muted/40 px-2.5 py-1.5">
          <div className="flex min-w-0 items-center gap-2">
            <Badge
              variant="outline"
              className="shrink-0 bg-background font-mono text-[10px] uppercase"
            >
              {language}
            </Badge>
            {syntaxStatus.valid ? (
              <span className="flex items-center gap-1 text-xs text-muted-foreground">
                <CheckCircle2Icon className="size-3.5 text-status-healthy" />
                <span>{t("editorValid")}</span>
              </span>
            ) : (
              <span
                className="flex min-w-0 items-center gap-1 truncate text-xs text-destructive"
                title={syntaxStatus.message}
              >
                <AlertCircleIcon className="size-3.5 shrink-0" />
                <span className="truncate font-mono">
                  {syntaxStatus.line ? `L${syntaxStatus.line}: ` : ""}
                  {syntaxStatus.message || t("editorSyntaxError")}
                </span>
              </span>
            )}
          </div>
          <div className="flex items-center gap-1">
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant={wrapLines ? "secondary" : "ghost"}
                  size="icon-xs"
                  aria-label={t("editorWrap")}
                  aria-pressed={wrapLines}
                  onClick={() => setWrapLines((v) => !v)}
                >
                  <WrapTextIcon />
                </Button>
              </TooltipTrigger>
              <TooltipContent>{t("editorWrap")}</TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  aria-label={t("editorCopy")}
                  onClick={() => void handleCopy()}
                >
                  {copied ? <CheckIcon className="text-status-healthy" /> : <CopyIcon />}
                </Button>
              </TooltipTrigger>
              <TooltipContent>{t("editorCopy")}</TooltipContent>
            </Tooltip>
          </div>
        </div>
      )}
      <div ref={hostRef} className={cn("min-w-0", resizable ? "min-h-0 flex-1" : "flex-1")} />
      {resizable && (
        <div
          role="separator"
          aria-orientation="horizontal"
          aria-label={t("editorResize")}
          title={t("editorResize")}
          tabIndex={0}
          onPointerDown={startResize}
          onPointerMove={moveResize}
          onPointerUp={endResize}
          onPointerCancel={endResize}
          onKeyDown={(event) => {
            if (event.key === "ArrowUp") {
              event.preventDefault();
              resizeBy(-24);
            } else if (event.key === "ArrowDown") {
              event.preventDefault();
              resizeBy(24);
            }
          }}
          className="flex h-3 shrink-0 cursor-ns-resize touch-none items-center justify-center border-t bg-muted/30 outline-none hover:bg-muted focus-visible:bg-muted focus-visible:ring-2 focus-visible:ring-ring/50"
        >
          <span aria-hidden="true" className="h-1 w-10 rounded-full bg-muted-foreground/35" />
        </div>
      )}
    </div>
  );
}
