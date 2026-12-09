import {
  BarChart3,
  Boxes,
  Building2,
  CircleHelp,
  ClipboardList,
  DatabaseBackup,
  Gem,
  History,
  House,
  KeyRound,
  Landmark,
  LogOut,
  Monitor,
  Moon,
  Plug,
  ShoppingCart,
  Sparkles,
  Sun,
  UserRound,
  Users,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useState } from "react";
import { NavLink, Outlet, useLocation } from "react-router";

import { BrandMark } from "../components/BrandMark";
import { ChangePasswordForm } from "../components/ChangePassword";
import { Dialog } from "../components/Dialog";
import { SidebarConnection } from "../components/ConnectionStatus";
import { LanguagePicker } from "../components/LanguagePicker";
import { PixPaidAlert } from "../components/PixPaidAlert";
import { PlansNudge } from "../components/PlansNudge";
import { Tour } from "../components/Tour";
import { useAuth } from "../hooks/useAuth";
import { ROLE_LABEL } from "../services/labels";
import { initials } from "../services/theme";
import { applyThemeMode, getThemeMode, nextThemeMode, type ThemeMode } from "../services/themeMode";
import { t, tMsg } from "../i18n";

interface Link {
  to: string;
  label: string;
  icon: LucideIcon;
  show: boolean;
  end?: boolean;
}

const THEME_LABEL: Record<ThemeMode, string> = { system: t("Tema automático"), light: t("Tema claro"), dark: t("Tema escuro") };
const THEME_ICON: Record<ThemeMode, LucideIcon> = { system: Monitor, light: Sun, dark: Moon };

export function AppLayout() {
  const { me, can, logout } = useAuth();
  const location = useLocation();
  const [theme, setTheme] = useState<ThemeMode>(getThemeMode);
  const [tourOpen, setTourOpen] = useState(false);
  const [changingPassword, setChangingPassword] = useState(false);
  const tourKey = me ? `nucleo.tour.v1.${me.user.id}` : "";

  // tutorial abre sozinho no primeiro acesso de cada pessoa neste computador
  useEffect(() => {
    if (!tourKey) return;
    let seen = true;
    try {
      seen = localStorage.getItem(tourKey) === "1";
    } catch {
      /* sem armazenamento: não insiste */
    }
    if (!seen) {
      const timer = window.setTimeout(() => setTourOpen(true), 700);
      return () => window.clearTimeout(timer);
    }
  }, [tourKey]);

  const closeTour = () => {
    setTourOpen(false);
    try {
      localStorage.setItem(tourKey, "1");
    } catch {
      /* ignora */
    }
  };

  if (!me) return null;
  const canBuy = me.user.role === "owner" || me.user.role === "admin";

  const sections: { title?: string; links: Link[] }[] = [
    {
      links: [
        { to: "/", label: t("Início"), icon: House, show: true, end: true },
        { to: "/vendas", label: t("Vendas"), icon: ShoppingCart, show: can("sales") },
        { to: "/produtos", label: t("Produtos"), icon: Boxes, show: can("products") },
        { to: "/clientes", label: t("Clientes"), icon: UserRound, show: can("customers") },
        { to: "/os", label: t("Ordens de serviço"), icon: ClipboardList, show: can("service_orders") },
        { to: "/financeiro", label: t("Financeiro"), icon: Landmark, show: can("finance") },
        { to: "/relatorios", label: t("Relatórios"), icon: BarChart3, show: can("reports") },
      ],
    },
    {
      title: t("Administração"),
      links: [
        { to: "/usuarios", label: t("Pessoas"), icon: Users, show: can("users") },
        { to: "/empresa", label: t("Empresa"), icon: Building2, show: can("settings") },
        { to: "/auditoria", label: t("Histórico"), icon: History, show: can("audit") },
        { to: "/integracoes", label: t("Integrações"), icon: Plug, show: can("integrations") },
        { to: "/backup", label: t("Cópias de segurança"), icon: DatabaseBackup, show: can("backup", "write") },
        { to: "/planos", label: t("Planos"), icon: Gem, show: canBuy },
      ],
    },
  ];
  const ThemeIcon = THEME_ICON[theme];

  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="sidebar-brand">
          <BrandMark name={me.company.name} logoUrl={me.company.logo_url} size={36} />
          <span className="sidebar-company">{me.company.name}</span>
        </div>
        <nav aria-label={t("Principal")}>
          {sections.map((section, i) => {
            const links = section.links.filter((l) => l.show);
            if (!links.length) return null;
            return (
              <div key={i}>
                {section.title && <div className="sidebar-section">{section.title}</div>}
                <ul className="sidebar-nav">
                  {links.map((l) => (
                    <li key={l.to}>
                      <NavLink to={l.to} end={l.end}>
                        <l.icon size={18} strokeWidth={1.9} aria-hidden />
                        {l.label}
                      </NavLink>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </nav>
        <SidebarConnection showQueue={can("integrations")} />
        <button type="button" className="sidebar-help" onClick={() => setTourOpen(true)}>
          <CircleHelp size={18} strokeWidth={1.9} aria-hidden />{" "}{t("Como usar")}
        </button>
        {me.plan && (
          <NavLink to={canBuy ? "/planos" : "/"} className="plan-badge" title={tMsg(me.plan.note)}>
            <Sparkles size={16} aria-hidden />
            <span>
              <strong>{tMsg(me.plan.label)}</strong>
              {me.plan.unlimited ? t("Tudo liberado no lançamento") : tMsg(me.plan.note)}
            </span>
          </NavLink>
        )}
        <LanguagePicker className="lang-picker--sidebar" />
        <div className="sidebar-user">
          <span className="avatar" aria-hidden>{initials(me.user.name) || "?"}</span>
          <span>
            <span className="sidebar-user-name">{me.user.name}</span>
            <br />
            <span className="sidebar-user-role">{ROLE_LABEL[me.user.role]}</span>
          </span>
          <span className="row" style={{ gap: 2 }}>
            <button
              type="button"
              className="icon-btn"
              title={t("{v0} (clique para trocar)", { v0: THEME_LABEL[theme] })}
              aria-label={t("{v0}. Trocar tema", { v0: THEME_LABEL[theme] })}
              onClick={() => {
                const next = nextThemeMode(theme);
                applyThemeMode(next);
                setTheme(next);
              }}
            >
              <ThemeIcon size={17} aria-hidden />
            </button>
            <button
              type="button"
              className="icon-btn"
              title={t("Trocar senha")}
              aria-label={t("Trocar senha")}
              onClick={() => setChangingPassword(true)}
            >
              <KeyRound size={17} aria-hidden />
            </button>
            <button type="button" className="icon-btn" title={t("Sair")} aria-label={t("Sair")} onClick={() => void logout()}>
              <LogOut size={17} aria-hidden />
            </button>
          </span>
        </div>
      </aside>
      <Tour open={tourOpen} role={me.user.role} firstName={me.user.name.split(" ")[0]} company={me.company.name} onClose={closeTour} />
      <PlansNudge enabled={canBuy} paused={tourOpen} />
      <PixPaidAlert enabled={can("sales", "read")} />
      <Dialog open={changingPassword} title={t("Trocar senha")} onClose={() => setChangingPassword(false)}>
        {changingPassword && <ChangePasswordForm onDone={() => setChangingPassword(false)} />}
      </Dialog>
      <main className="content">
        {/* a key reinicia a animação de entrada a cada troca de tela */}
        <div key={location.pathname}>
          <Outlet />
        </div>
      </main>
    </div>
  );
}
