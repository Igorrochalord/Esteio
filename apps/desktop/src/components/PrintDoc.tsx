import type { ReactNode } from "react";

import { useAuth } from "../hooks/useAuth";
import { dateTime } from "../services/format";
import { BrandMark } from "./BrandMark";
import { t } from "../i18n";

/**
 * Faixa de topo dos documentos impressos/PDF, nas cores da empresa (`--brand-deep` e
 * `--brand`): logo, nome, título do documento e período.
 */
export function DocBand({ title, subtitle, aside }: { title: string; subtitle?: ReactNode; aside?: ReactNode }) {
  const { me } = useAuth();
  const company = me?.company.name ?? "";
  return (
    <header className="doc-band">
      <BrandMark name={company} logoUrl={me?.company.logo_url ?? null} size={46} />
      <div className="doc-band-main">
        <span className="doc-band-company">{company}</span>
        <h1 className="doc-band-title">{title}</h1>
        {subtitle && <span className="doc-band-sub">{subtitle}</span>}
      </div>
      {aside && <div className="doc-band-aside">{aside}</div>}
    </header>
  );
}

/** Rodapé dos documentos impressos. */
export function DocFoot() {
  const { me } = useAuth();
  return (
    <footer className="doc-foot">
      <span>{t("Gerado em {when} por {name}", { when: dateTime(new Date().toISOString()), name: me?.user.name ?? "" })}</span>
      <span>{t("Núcleo ERP")}</span>
    </footer>
  );
}

/** Seção do documento: título com o traço da marca. */
export function DocSection({ title, note, children }: { title: string; note?: ReactNode; children: ReactNode }) {
  return (
    <section className="doc-section">
      <h2>{title}</h2>
      {note && <p className="doc-note">{note}</p>}
      {children}
    </section>
  );
}
