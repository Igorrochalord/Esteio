import { Languages } from "lucide-react";
import { useState } from "react";

import { useAuth } from "../hooks/useAuth";
import { changeLanguage, getLanguage, LANGUAGES, t, type Lang } from "../i18n";
import { authApi } from "../services/endpoints";

/**
 * Escolha do idioma. Logado, grava no perfil da pessoa (vale em qualquer computador);
 * na tela de entrada, vale para este computador. A tela recarrega no idioma novo.
 */
export function LanguagePicker({ className }: { className?: string }) {
  const { status } = useAuth();
  const [busy, setBusy] = useState(false);

  async function pick(next: Lang) {
    setBusy(true);
    try {
      if (status === "authenticated") await authApi.setLanguage(next);
    } catch {
      // sem conseguir gravar no perfil, troca só neste computador
    }
    changeLanguage(next);
    setBusy(false);
  }

  return (
    <label className={`lang-picker ${className ?? ""}`} title={t("Idioma")}>
      <Languages size={16} aria-hidden />
      <select aria-label={t("Idioma")} value={getLanguage()} disabled={busy} onChange={(e) => void pick(e.target.value as Lang)}>
        {LANGUAGES.map((l) => (
          <option key={l.code} value={l.code}>
            {l.label}
          </option>
        ))}
      </select>
    </label>
  );
}
