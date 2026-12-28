import { useState } from "react";
import { toast } from "sonner";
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
import { useAppData } from "@/context/app-data-context";
import { useI18n } from "@/context/i18n-context";
import { api, ApiError } from "@/lib/api";
import type { RuntimeRecord } from "./records";

export type Command =
  | { kind: "drivers"; id: string; action: "reload" | "restart" }
  | { kind: "drivers"; id: string; action: "delete"; platform: string }
  | { kind: "plugins"; id: string; action: "enable" | "disable" | "restart" };

interface Confirmation {
  command: Command;
  message?: string;
}

async function execute(cmd: Command, confirmed: boolean) {
  if (cmd.kind === "plugins") {
    await api.pluginAction(cmd.id, cmd.action, confirmed);
    return {
      enable: "pluginEnabledToast",
      disable: "pluginDisabledToast",
      restart: "pluginRestartedToast",
    }[cmd.action];
  }
  switch (cmd.action) {
    case "delete":
      await api.deleteDriver(cmd.platform, cmd.id);
      return "driverDeleted";
    case "reload":
      await api.reloadDriver(cmd.id);
      return "driverReloaded";
    case "restart":
      await api.restartDriver(cmd.id);
      return "driverRestarted";
  }
}

export function useRuntimeActions() {
  const { t } = useI18n();
  const { refreshAll } = useAppData();
  const [pending, setPending] = useState<Command | null>(null);
  const [prompt, setPrompt] = useState<Confirmation | null>(null);

  async function run(command: Command, confirmed = false) {
    if (pending) return;
    if (command.action === "delete" && !confirmed) {
      setPrompt({ command });
      return;
    }
    setPending(command);
    try {
      const message = await execute(command, confirmed);
      toast.success(`${t(message)}: ${command.id}`);
      await refreshAll();
    } catch (error) {
      if (
        command.action === "disable" &&
        !confirmed &&
        error instanceof ApiError &&
        error.status === 409
      ) {
        setPrompt({ command, message: error.message });
      } else {
        toast.error(error instanceof Error ? error.message : t("actionFailed"));
      }
    } finally {
      setPending(null);
    }
  }

  const removing = prompt?.command.action === "delete";
  const confirmation = (
    <AlertDialog open={!!prompt} onOpenChange={(open) => !open && setPrompt(null)}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t(removing ? "deleteDriverTitle" : "pluginForceTitle")}</AlertDialogTitle>
          <AlertDialogDescription className="flex flex-col gap-2 [overflow-wrap:anywhere]">
            {t(removing ? "deleteDriverBody" : "pluginForceBody")}
            <strong className="font-mono text-foreground">
              {prompt?.command.action === "delete" && `${prompt.command.platform}.`}
              {prompt?.command.id}
            </strong>
            {prompt?.message && <span className="rounded-md bg-muted p-2">{prompt.message}</span>}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{t("cancel")}</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            onClick={() => prompt && void run(prompt.command, true)}
          >
            {t(removing ? "confirmDelete" : "forceDisable")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
  return { run, pending, confirmation };
}

export interface RowActions {
  run: (command: Command) => void;
  pending: Command | null;
  inspect: (row: RuntimeRecord) => void;
  edit: (id: string) => void;
}
