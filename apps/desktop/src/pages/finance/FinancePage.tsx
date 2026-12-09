import { ArrowDownCircle, ArrowUpCircle, Banknote, Building, Landmark, Wallet, type LucideIcon } from "lucide-react";
import { useState } from "react";

import { ColumnChart, StatTile } from "../../components/charts";
import { useAsync } from "../../hooks/useAsync";
import { financeApi } from "../../services/endpoints";
import { date, isoDay, money, moneyShort, toNum } from "../../services/format";
import { ACCOUNT_KIND_LABEL } from "../../services/labels";
import type { BankAccount, FinEntry } from "../../services/types";
import { EntriesTab } from "./Entries";
import { CashFlowReport, DreReport } from "./FinReports";
import { AccountsTab, CategoriesTab } from "./Setup";
import { StatementTab } from "./Statement";
import { AccountingTab } from "./Accounting";
import { t } from "../../i18n";

type Tab = "overview" | "receber" | "pagar" | "extrato" | "fluxo" | "dre" | "contabil" | "contas" | "categorias";
const TABS: { key: Tab; label: string }[] = [
  { key: "overview", label: t("Visão geral") },
  { key: "receber", label: t("A receber") },
  { key: "pagar", label: t("A pagar") },
  { key: "extrato", label: t("Extrato") },
  { key: "fluxo", label: t("Fluxo de caixa") },
  { key: "dre", label: t("DRE") },
  { key: "contabil", label: t("Contabilidade") },
  { key: "contas", label: t("Contas") },
  { key: "categorias", label: t("Categorias") },
];
const KIND_ICON: Record<string, LucideIcon> = { caixa: Banknote, corrente: Landmark, poupanca: Building, carteira: Wallet };

export function FinancePage() {
  const [tab, setTab] = useState<Tab>("overview");
  const { data: accounts, reload: reloadAccounts } = useAsync(financeApi.accounts);
  const { data: categories, reload: reloadCategories } = useAsync(financeApi.categories);
  const [version, setVersion] = useState(0);
  const changed = async () => {
    await reloadAccounts();
    setVersion((v) => v + 1);
  };

  return (
    <div className="page page--wide">
      <header className="page-header">
        <div>
          <h1>{t("Financeiro")}</h1>
          <p className="muted">{t("Contas, a pagar e a receber, extrato, fluxo de caixa e DRE. Vendas à vista e fiado entram aqui sozinhas.")}</p>
        </div>
      </header>
      <nav className="tabs no-print" role="tablist" aria-label={t("Financeiro")}>
        {TABS.map((tb) => (
          <button key={tb.key} type="button" role="tab" aria-selected={tab === tb.key} className={tab === tb.key ? "tab is-on" : "tab"} onClick={() => setTab(tb.key)}>
            {tb.label}
          </button>
        ))}
      </nav>
      <div role="tabpanel" key={`${tab}-${tab === "overview" ? version : 0}`}>
        {tab === "overview" && <Overview accounts={accounts ?? []} onOpen={setTab} />}
        {(tab === "receber" || tab === "pagar") && (
          <EntriesTab kind={tab} accounts={accounts ?? []} categories={categories ?? []} onChanged={() => void changed()} />
        )}
        {tab === "extrato" && <StatementTab accounts={accounts ?? []} categories={categories ?? []} onChanged={() => void changed()} />}
        {tab === "fluxo" && <CashFlowReport />}
        {tab === "dre" && <DreReport />}
        {tab === "contabil" && <AccountingTab />}
        {tab === "contas" && <AccountsTab accounts={accounts ?? []} onChanged={changed} />}
        {tab === "categorias" && <CategoriesTab categories={categories ?? []} onChanged={async () => { await reloadCategories(); }} />}
      </div>
    </div>
  );
}

function Overview({ accounts, onOpen }: { accounts: BankAccount[]; onOpen: (row: Tab) => void }) {
  const today = isoDay(new Date());
  const in7 = isoDay(new Date(Date.now() + 7 * 86_400_000));
  const start = isoDay(new Date(Date.now() - 29 * 86_400_000));
  const { data: s } = useAsync(() => financeApi.summary(today));
  const { data: upcoming } = useAsync(() => financeApi.entries({ status: "aberto", due_to: in7 }));
  const { data: flow } = useAsync(() => financeApi.cashFlow({ from: start, to: today, group: "day" }));
  const active = accounts.filter((a) => a.active);

  return (
    <div className="report">
      <div className="stats">
        <StatTile icon={<Wallet size={14} aria-hidden />} label={t("Saldo em contas")} count={toNum(s?.total_balance)} format={money} />
        <StatTile icon={<ArrowDownCircle size={14} aria-hidden />} label={t("A receber vencido")} count={toNum(s?.receivable_overdue)} format={money}
          tone={s?.receivable_overdue_count ? "warn" : undefined} hint={s ? t("{receivable_overdue_count} título(s) · próximos 7 dias: {v1}", { receivable_overdue_count: s.receivable_overdue_count, v1: money(s.receivable_next7) }) : undefined} />
        <StatTile icon={<ArrowUpCircle size={14} aria-hidden />} label={t("A pagar vencido")} count={toNum(s?.payable_overdue)} format={money}
          tone={s?.payable_overdue_count ? "warn" : undefined} hint={s ? t("{payable_overdue_count} título(s) · hoje: {v1}", { payable_overdue_count: s.payable_overdue_count, v1: money(s.payable_today) }) : undefined} />
        <StatTile label={t("A pagar nos próximos 7 dias")} count={toNum(s?.payable_next7)} format={money} />
      </div>

      <div className="account-cards">
        {active.map((a, i) => {
          const Icon = KIND_ICON[a.kind] ?? Landmark;
          return (
            <button key={a.id} type="button" className="account-card" style={{ animationDelay: `${i * 50}ms` }} onClick={() => onOpen("extrato")}>
              <span className="quick-icon"><Icon size={20} aria-hidden /></span>
              <span>
                <span className="muted small">{ACCOUNT_KIND_LABEL[a.kind]}{a.is_default ? t(" · recebe vendas") : ""}</span>
                <strong>{a.name}</strong>
                <span className={toNum(a.balance) < 0 ? "account-balance neg" : "account-balance"}>{money(a.balance)}</span>
              </span>
            </button>
          );
        })}
        {!active.length && <p className="muted">{t("Nenhuma conta ainda. Crie em Contas, ou faça uma venda à vista: a conta Caixa é criada sozinha.")}</p>}
      </div>

      <div className="dash-grid">
        <section className="panel">
          <div className="panel-head"><h2>{t("Entradas × saídas (30 dias)")}</h2></div>
          {flow ? (
            <ColumnChart
              ariaLabel={t("Entradas e saídas dos últimos 30 dias")}
              height={200}
              legend={[t("Entradas"), t("Saídas")]}
              data={flow.rows.map((r) => ({ key: r.period, label: `${r.period.slice(8, 10)}/${r.period.slice(5, 7)}`, value: toNum(r.realized_in), previous: toNum(r.realized_out) }))}
              format={money}
              axisFormat={moneyShort}
            />
          ) : (
            <p className="muted">{t("Carregando…")}</p>
          )}
        </section>
        <section className="panel">
          <div className="panel-head">
            <h2>{t("Vencidos e próximos 7 dias")}</h2>
          </div>
          <UpcomingList entries={upcoming ?? []} today={today} onOpen={onOpen} />
        </section>
      </div>
    </div>
  );
}

function UpcomingList({ entries, today, onOpen }: { entries: FinEntry[]; today: string; onOpen: (row: Tab) => void }) {
  if (!entries.length) return <p className="muted">{t("Nada vencido nem vencendo nos próximos dias. 🎉")}</p>;
  return (
    <ul className="upcoming">
      {entries.slice(0, 12).map((e) => {
        const late = e.due_date < today;
        return (
          <li key={e.id}>
            <button type="button" onClick={() => onOpen(e.kind)}>
              <span className={e.kind === "receber" ? "dot dot--in" : "dot dot--out"} aria-hidden />
              <span className="upcoming-text">
                <strong>{e.description}</strong>
                <span className="muted small">
                  {t("{valor} · {customer_name}", { valor: e.kind === "receber" ? t("A receber") : t("A pagar"), customer_name: e.customer_name ?? e.counterparty ?? e.category_name })}
                </span>
              </span>
              <span className="upcoming-right">
                <strong className={e.kind === "pagar" ? "neg" : "pos"}>{money(e.amount)}</strong>
                <span className={late ? "tag tag--danger" : e.due_date === today ? "tag tag--warn" : "tag"}>
                  {late ? t("venceu ") : e.due_date === today ? "" : t("vence ")}
                  {e.due_date === today ? "hoje" : date(`${e.due_date}T12:00:00`)}
                </span>
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
