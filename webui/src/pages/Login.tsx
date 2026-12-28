import * as React from "react";
import { AlertCircleIcon, EyeIcon, EyeOffIcon } from "lucide-react";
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
import { useAuth } from "@/context/auth";
import { useI18n } from "@/context/i18n-context";
import { AuthStage } from "@/components/layout/AuthStage";
import { ApiError } from "@/lib/api";
import { SmoothHeightBox } from "@/components/layout/SmoothHeightBox";

const INPUT_CLASS = "h-11 rounded-full px-4 text-base md:h-9 md:rounded-lg md:px-3 md:text-sm";
const INPUT_GROUP_CLASS = "h-11 rounded-full md:h-9 md:rounded-lg";
const ACTION_BTN_CLASS = "h-11 w-full rounded-full text-sm font-medium md:h-9 md:rounded-lg";

export function LoginPage({ onBack }: { onBack?: () => void }) {
  const preview = !!onBack;
  const { t } = useI18n();
  const { login } = useAuth();

  const [username, setUsername] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [showPassword, setShowPassword] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (busy || preview) return;
    setError("");
    setBusy(true);
    try {
      await login(username.trim(), password);
      setPassword("");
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
      <SmoothHeightBox>
        <div className="app-auth-panel-enter flex flex-col gap-6">
          <div className="flex flex-col items-center gap-1.5 text-center">
            <h1 className="text-2xl font-semibold tracking-tight">{t("loginTitle")}</h1>
            <p className="text-sm text-muted-foreground">{t("loginDesc")}</p>
          </div>

          <form onSubmit={onSubmit} className="flex flex-col gap-5">
            {error && (
              <Alert variant="destructive">
                <AlertCircleIcon />
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            )}
            <FieldGroup className="gap-4">
              <Field data-invalid={!!error || undefined}>
                <FieldLabel htmlFor="login-user">{t("username")}</FieldLabel>
                <Input
                  id="login-user"
                  name="username"
                  autoComplete="username"
                  spellCheck={false}
                  autoCapitalize="none"
                  autoCorrect="off"
                  enterKeyHint="next"
                  disabled={preview || busy}
                  aria-invalid={!!error}
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  required
                  className={INPUT_CLASS}
                />
              </Field>

              <Field data-invalid={!!error || undefined}>
                <div className="flex items-center justify-between gap-2">
                  <FieldLabel htmlFor="login-pwd">{t("password")}</FieldLabel>
                </div>
                <InputGroup className={INPUT_GROUP_CLASS}>
                  <InputGroupInput
                    id="login-pwd"
                    name="password"
                    type={showPassword ? "text" : "password"}
                    autoComplete="current-password"
                    enterKeyHint="done"
                    disabled={preview || busy}
                    aria-invalid={!!error}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                    className="h-full px-4 text-base md:px-3 md:text-sm"
                  />
                  <InputGroupAddon align="inline-end" className="pr-1.5">
                    <InputGroupButton
                      type="button"
                      disabled={preview}
                      aria-label={showPassword ? t("hidePassword") : t("showPassword")}
                      onClick={() => setShowPassword((prev) => !prev)}
                    >
                      {showPassword ? <EyeOffIcon /> : <EyeIcon />}
                    </InputGroupButton>
                  </InputGroupAddon>
                </InputGroup>
              </Field>
            </FieldGroup>

            <Button
              type="submit"
              disabled={preview || busy || !username.trim() || !password}
              className={ACTION_BTN_CLASS}
            >
              {busy && <Spinner data-icon="inline-start" />}
              {busy ? t("signingIn") : t("signIn")}
            </Button>
          </form>
          {onBack && (
            <Button variant="outline" onClick={onBack}>
              {t("auth.back")}
            </Button>
          )}
        </div>
      </SmoothHeightBox>
    </AuthStage>
  );
}
