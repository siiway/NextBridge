import * as React from "react";
import {
  AlertCircleIcon,
  EyeIcon,
  EyeOffIcon,
  LanguagesIcon,
  MoonIcon,
  SunIcon,
} from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@/components/ui/input-group";
import { Spinner } from "@/components/ui/spinner";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { useAppData } from "@/context/app-data-context";
import { useI18n } from "@/context/i18n-context";
import { useTheme } from "@/context/theme-context";
import { api, ApiError } from "@/lib/api";
import { BrandLogo } from "./brand-logo";

export function LoginView() {
  const { t, toggleLang } = useI18n();
  const { resolvedScheme, toggleQuick } = useTheme();
  const { loginSuccess } = useAppData();

  const [username, setUsername] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [showPassword, setShowPassword] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setError("");
    setBusy(true);
    try {
      const res = await api.login(username.trim(), password);
      setPassword("");
      await loginSuccess(res.user);
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.status === 429) setError(t("loginRateLimit"));
        else if (err.status === 401) setError(t("loginBadCreds"));
        else setError(err.message || t("loginErrGeneric"));
      } else {
        setError(t("loginErrGeneric"));
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="relative flex min-h-svh flex-col items-center justify-center bg-muted/40 p-6">
      <div className="absolute top-4 right-4 flex items-center gap-2">
        <Button variant="ghost" onClick={toggleLang}>
          <LanguagesIcon data-icon="inline-start" />
          {t("switchLang")}
        </Button>
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                variant="ghost"
                size="icon"
                onClick={toggleQuick}
                aria-label={t("switchTheme")}
              />
            }
          >
            {resolvedScheme === "dark" ? <SunIcon /> : <MoonIcon />}
          </TooltipTrigger>
          <TooltipContent>{t("switchTheme")}</TooltipContent>
        </Tooltip>
      </div>

      <Card className="nb-view-enter w-full max-w-sm">
        <CardHeader className="items-center text-center">
          <div className="mb-2 flex items-center justify-center">
            <BrandLogo className="size-10" />
          </div>
          <CardTitle className="text-xl">{t("loginTitle")}</CardTitle>
          <CardDescription>{t("loginDesc")}</CardDescription>
        </CardHeader>

        <CardContent>
          <form id="nb-login-form" onSubmit={onSubmit}>
            <FieldGroup>
              {error && (
                <Alert variant="destructive">
                  <AlertCircleIcon />
                  <AlertDescription>{error}</AlertDescription>
                </Alert>
              )}

              <Field data-invalid={Boolean(error) || undefined}>
                <FieldLabel htmlFor="nb-username">{t("username")}</FieldLabel>
                <Input
                  id="nb-username"
                  autoComplete="username"
                  aria-invalid={Boolean(error) || undefined}
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  required
                  autoFocus
                />
              </Field>

              <Field data-invalid={Boolean(error) || undefined}>
                <FieldLabel htmlFor="nb-password">{t("password")}</FieldLabel>
                <InputGroup>
                  <InputGroupInput
                    id="nb-password"
                    type={showPassword ? "text" : "password"}
                    autoComplete="current-password"
                    aria-invalid={Boolean(error) || undefined}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                  />
                  <InputGroupAddon align="inline-end">
                    <InputGroupButton
                      size="icon-xs"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? t("hidePassword") : t("showPassword")}
                    >
                      {showPassword ? <EyeOffIcon /> : <EyeIcon />}
                    </InputGroupButton>
                  </InputGroupAddon>
                </InputGroup>
              </Field>
            </FieldGroup>
          </form>
        </CardContent>

        <CardFooter className="flex flex-col">
          <Button
            type="submit"
            form="nb-login-form"
            size="lg"
            className="w-full"
            disabled={busy || !username.trim() || !password}
          >
            {busy && <Spinner data-icon="inline-start" />}
            {busy ? t("signingIn") : t("signIn")}
          </Button>
        </CardFooter>
      </Card>
    </div>
  );
}
