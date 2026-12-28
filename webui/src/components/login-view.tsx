import * as React from "react";
import {
  AlertCircleIcon,
  EyeIcon,
  EyeOffIcon,
} from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@/components/ui/input-group";
import { Spinner } from "@/components/ui/spinner";
import { useAppData } from "@/context/app-data-context";
import { useI18n } from "@/context/i18n-context";
import { AuthStage } from "./layout/AuthStage";
import { api, ApiError } from "@/lib/api";
import { BrandLogo } from "./brand-logo";

export function LoginView() {
  const { t } = useI18n();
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
    <AuthStage>
      <div className="flex flex-col gap-2">
        <BrandLogo className="mb-1 size-12" />
        <h1 className="text-2xl font-semibold tracking-tight">{t("loginTitle")}</h1>
        <p className="text-sm text-muted-foreground">{t("loginDesc")}</p>
      </div>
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
                  type="button"
                  size="icon-sm"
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
    </AuthStage>
  );
}
