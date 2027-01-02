import * as React from "react";
import { useLocation, useNavigate } from "react-router-dom";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useI18n } from "@/context/i18n-context";

export interface UnsavedGuard {
  isDirty: () => boolean;
  save?: () => Promise<boolean>;
  discard?: () => void;
}

interface UnsavedChangesValue {
  register: (guard: UnsavedGuard | null) => void;
  confirm: (action: () => void) => void;
}

const UnsavedChangesContext = React.createContext<UnsavedChangesValue | null>(null);

export function UnsavedChangesProvider({ children }: { children: React.ReactNode }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const guardRef = React.useRef<UnsavedGuard | null>(null);
  const pendingRef = React.useRef<(() => void) | null>(null);
  const [open, setOpen] = React.useState(false);
  const [saving, setSaving] = React.useState(false);

  const register = React.useCallback((guard: UnsavedGuard | null) => {
    guardRef.current = guard;
  }, []);

  const confirm = React.useCallback((action: () => void) => {
    const guard = guardRef.current;
    if (!guard || !guard.isDirty()) {
      action();
      return;
    }
    pendingRef.current = action;
    setOpen(true);
  }, []);

  React.useEffect(() => {
    function handleClick(event: MouseEvent) {
      if (event.defaultPrevented || event.button !== 0) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const anchor = (event.target as Element | null)?.closest?.("a[href]");
      if (!anchor) return;
      const href = anchor.getAttribute("href") ?? "";
      if (!href.startsWith("#/")) return;
      const target = href.slice(1).split("?")[0];
      if (target === pathname) return;
      const guard = guardRef.current;
      if (!guard || !guard.isDirty()) return;
      event.preventDefault();
      event.stopPropagation();
      confirm(() => navigate(target));
    }
    document.addEventListener("click", handleClick, true);
    return () => document.removeEventListener("click", handleClick, true);
  }, [confirm, navigate, pathname]);

  async function saveAndContinue() {
    const guard = guardRef.current;
    if (!guard?.save) return;
    setSaving(true);
    try {
      const saved = await guard.save();
      if (!saved) return;
      const action = pendingRef.current;
      pendingRef.current = null;
      setOpen(false);
      action?.();
    } finally {
      setSaving(false);
    }
  }

  function discardAndContinue() {
    guardRef.current?.discard?.();
    const action = pendingRef.current;
    pendingRef.current = null;
    setOpen(false);
    action?.();
  }

  function cancel() {
    pendingRef.current = null;
    setOpen(false);
  }

  const value = React.useMemo(() => ({ register, confirm }), [register, confirm]);

  return (
    <UnsavedChangesContext.Provider value={value}>
      {children}
      <AlertDialog
        open={open}
        onOpenChange={(next) => {
          if (!next && !saving) cancel();
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("unsavedChangesTitle")}</AlertDialogTitle>
            <AlertDialogDescription>{t("unsavedChangesDesc")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={saving}>{t("cancel")}</AlertDialogCancel>
            <AlertDialogAction variant="destructive" disabled={saving} onClick={discardAndContinue}>
              {t("discardChanges")}
            </AlertDialogAction>
            {guardRef.current?.save && (
              <AlertDialogAction
                disabled={saving}
                onClick={(event) => {
                  event.preventDefault();
                  void saveAndContinue();
                }}
              >
                {t("saveAndContinue")}
              </AlertDialogAction>
            )}
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </UnsavedChangesContext.Provider>
  );
}

export function useUnsavedChanges() {
  const value = React.useContext(UnsavedChangesContext);
  if (!value) throw new Error("UnsavedChangesProvider missing");
  return value;
}
