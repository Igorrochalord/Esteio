import type { ReactNode } from "react";
import { Navigate, useLocation } from "react-router";

import { useAuth } from "../hooks/useAuth";
import { ForcedPasswordChange } from "./ChangePassword";
import type { Level, Module } from "../services/types";
import { t } from "../i18n";

export function RequireAuth({ children }: { children: ReactNode }) {
  const { status, me } = useAuth();
  const location = useLocation();
  if (status === "loading") return <div className="splash">{t("Carregando…")}</div>;
  if (status === "setup") return <Navigate to="/onboarding" replace />;
  if (status === "anonymous") return <Navigate to="/login" replace state={{ from: location }} />;
  // senha provisória: só entra no sistema depois de criar a própria
  if (me?.user.must_change_password) return <ForcedPasswordChange />;
  return <>{children}</>;
}

/** Login e onboarding. O onboarding só existe na primeira abertura (sem empresa). */
export function RequireAnonymous({ children }: { children: ReactNode }) {
  const { status } = useAuth();
  const { pathname } = useLocation();
  if (status === "loading") return <div className="splash">{t("Carregando…")}</div>;
  if (status === "authenticated") return <Navigate to="/" replace />;
  if (status === "setup" && pathname !== "/onboarding") return <Navigate to="/onboarding" replace />;
  if (status === "anonymous" && pathname === "/onboarding") return <Navigate to="/login" replace />;
  return <>{children}</>;
}

export function RequirePermission({
  module,
  level = "read",
  children,
}: {
  module: Module;
  level?: Level;
  children: ReactNode;
}) {
  const { can } = useAuth();
  if (!can(module, level)) {
    return (
      <div className="page">
        <h1>{t("Sem acesso")}</h1>
        <p className="muted">{t("Seu papel nesta empresa não permite abrir esta área. Fale com um administrador.")}</p>
      </div>
    );
  }
  return <>{children}</>;
}
