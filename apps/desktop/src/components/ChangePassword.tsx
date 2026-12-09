import { useState, type FormEvent } from "react";

import { useAuth } from "../hooks/useAuth";
import { ApiError } from "../services/api";
import { authApi } from "../services/endpoints";
import { AuthFrame } from "./AuthFrame";
import { Notice } from "./Notice";
import { PasswordField } from "./PasswordField";
import { t } from "../i18n";

/** Formulário de troca da própria senha (senha atual, nova e confirmação). */
export function ChangePasswordForm({ onDone }: { onDone?: () => void }) {
  const { startSession } = useAuth();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setFields({});
    if (next !== confirm) {
      setFields({ confirm: t("As senhas não conferem") });
      return;
    }
    setBusy(true);
    try {
      const me = await authApi.changePassword(current, next);
      startSession(me);
      onDone?.();
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
        setFields(err.fields ?? {});
      } else {
        setError(t("Não foi possível trocar a senha."));
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="stack" onSubmit={submit}>
      {error && <Notice tone="error">{error}</Notice>}
      <PasswordField label={t("Senha atual")} required autoComplete="current-password" autoFocus
        value={current} error={fields.current_password} onChange={(e) => setCurrent(e.target.value)} />
      <PasswordField label={t("Nova senha")} required minLength={8} autoComplete="new-password"
        hint={t("Mínimo de 8 caracteres.")} value={next} error={fields.new_password}
        onChange={(e) => setNext(e.target.value)} />
      <PasswordField label={t("Repita a nova senha")} required minLength={8} autoComplete="new-password"
        value={confirm} error={fields.confirm} onChange={(e) => setConfirm(e.target.value)} />
      <div className="row row--end">
        <button className="btn btn--primary" disabled={busy}>
          {busy ? t("Salvando…") : t("Trocar senha")}
        </button>
      </div>
    </form>
  );
}

/** Tela obrigatória para quem entrou com senha provisória. */
export function ForcedPasswordChange() {
  const { me, logout } = useAuth();
  return (
    <AuthFrame>
      <header className="auth-header">
        <h1 className="auth-title">{t("Crie a sua senha")}</h1>
        <p className="muted">
          {t("Olá, {name}! Você entrou com uma senha provisória. Para continuar, escolha uma senha só sua.", {
            name: me?.user.name.split(" ")[0] ?? "",
          })}
        </p>
      </header>
      <ChangePasswordForm />
      <p className="muted small">
        <button type="button" className="link-btn" onClick={() => void logout()}>
          {t("Sair")}
        </button>
      </p>
    </AuthFrame>
  );
}
