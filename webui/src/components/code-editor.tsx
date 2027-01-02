import * as React from "react";
import { Spinner } from "@/components/ui/spinner";
import type { ConfigFormat } from "@/lib/config-format";
import { cn } from "@/lib/utils";

export interface CodeEditorProps {
  value: string;
  onChange?: (next: string) => void;
  language: ConfigFormat;
  readOnly?: boolean;
  compact?: boolean;
  allowAnyRoot?: boolean;
  minHeight?: string;
  maxHeight?: string;
  resizable?: boolean;
  defaultHeight?: string;
  ariaLabel?: string;
  className?: string;
  onValidityChange?: (valid: boolean, errorMessage?: string) => void;
}

const LazyCodeEditorInner = React.lazy(() => import("./code-editor-inner"));

export function CodeEditor(props: CodeEditorProps) {
  const height = props.minHeight ?? (props.compact ? "96px" : "320px");
  return (
    <React.Suspense
      fallback={
        <div
          style={{ minHeight: height }}
          className={cn(
            "flex items-center justify-center rounded-md border border-input bg-muted/20 text-xs text-muted-foreground",
            props.className,
          )}
        >
          <Spinner className="mr-2" />
          <span className="font-mono uppercase">{props.language}</span>
        </div>
      }
    >
      <LazyCodeEditorInner {...props} />
    </React.Suspense>
  );
}
