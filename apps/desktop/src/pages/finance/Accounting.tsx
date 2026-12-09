import { save } from "@tauri-apps/plugin-dialog";
import { FileSpreadsheet, Printer } from "lucide-react";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

import { Notice } from "../../components/Notice";
import { DocBand, DocFoot, DocSection } from "../../components/PrintDoc";
import { ApiError } from "../../services/api";
import { financeApi, sheetApi } from "../../services/endpoints";
import { date, isoDay, money, toNum, tzOffset } from "../../services/format";
import { PAYMENT_LABEL } from "../../services/labels";
import type { BankAccount, BankTx, CashFlow, Dre, FinEntry, SheetColumn, SheetInput } from "../../services/types";
import { t } from "../../i18n";

/**
 * Relatório para a contabilidade: um pacote com todos os tópicos financeiros do período
 * (resumo, DRE, fluxo de caixa, saldos das contas, receitas e despesas por categoria,
 * a receber, a pagar e o livro caixa), em PDF e em Excel (uma aba por tópico).
 */

const MONTHS = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const monthLabel = (k: string) => `${MONTHS[Number(k.slice(5, 7)) - 1]}/${k.slice(2, 4)}`;
const day = (d: string | null | undefined) => (d ? date(`${d.slice(0, 10)}T12:00:00`) : "—");

function monthsAgo(n: number) {
  const d = new Date();
  d.setDate(1);
  d.setMonth(d.getMonth() - n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

function lastDay(month: string) {
  const [y, m] = month.split("-").map(Number);
  return isoDay(new Date(y, m, 0));
}

interface AccountLine {
  account: BankAccount;
  opening: number;
  income: number;
  expense: number;
  closing: number;
}

interface CategoryLine {
  name: string;
  total: number;
  count: number;
}

export interface AccountingData {
  fromMonth: string;
  toMonth: string;
  from: string;
  to: string;
  dre: Dre;
  cash: CashFlow;
  accounts: AccountLine[];
  incomeByCategory: CategoryLine[];
  expenseByCategory: CategoryLine[];
  /** lançamentos de caixa do período, do mais antigo ao mais novo */
  ledger: BankTx[];
  received: FinEntry[];
  paid: FinEntry[];
  openReceivable: FinEntry[];
  openPayable: FinEntry[];
}

const ORIGIN_LABEL: Record<BankTx["origin"], string> = {
  manual: t("Lançamento avulso"),
  titulo: t("Baixa de título"),
  venda: t("Venda"),
  transferencia: t("Transferência"),
};

async function loadAccounting(fromMonth: string, toMonth: string): Promise<AccountingData> {
  const from = `${fromMonth}-01`;
  const to = lastDay(toMonth);
  const [dre, cash, accounts, history, receivables, payables] = await Promise.all([
    financeApi.dre({ from_month: fromMonth, to_month: toMonth, tz_offset_minutes: tzOffset() }),
    financeApi.cashFlow({ from, to, group: "month" }),
    financeApi.accounts(),
    financeApi.transactions({ to }),
    financeApi.entries({ kind: "receber" }),
    financeApi.entries({ kind: "pagar" }),
  ]);

  const ledger = history
    .filter((x) => x.date.slice(0, 10) >= from)
    .sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));

  const accountLines: AccountLine[] = accounts
    .filter((a) => a.active || history.some((x) => x.bank_account_id === a.id))
    .map((a) => {
      const mine = history.filter((x) => x.bank_account_id === a.id).sort((x, y) => x.date.localeCompare(y.date) || x.id.localeCompare(y.id));
      const before = mine.filter((x) => x.date.slice(0, 10) < from);
      const inside = mine.filter((x) => x.date.slice(0, 10) >= from);
      const opening = before.length ? toNum(before[before.length - 1].balance_after) : toNum(a.initial_balance);
      const income = inside.filter((x) => toNum(x.amount) > 0).reduce((s, x) => s + toNum(x.amount), 0);
      const expense = inside.filter((x) => toNum(x.amount) < 0).reduce((s, x) => s - toNum(x.amount), 0);
      return { account: a, opening, income, expense, closing: opening + income - expense };
    });

  // por categoria: só movimento de caixa (transferências entre contas não são receita nem despesa)
  const byCategory = (sign: 1 | -1): CategoryLine[] => {
    const map = new Map<string, CategoryLine>();
    for (const x of ledger) {
      const v = toNum(x.amount) * sign;
      if (v <= 0 || x.origin === "transferencia") continue;
      const name = x.category_name ?? t("Sem categoria");
      const line = map.get(name) ?? { name, total: 0, count: 0 };
      line.total += v;
      line.count += 1;
      map.set(name, line);
    }
    return [...map.values()].sort((a, b) => b.total - a.total);
  };

  const inPeriod = (d: string | null) => !!d && d.slice(0, 10) >= from && d.slice(0, 10) <= to;
  const paidIn = (list: FinEntry[]) => list.filter((e) => e.status === "pago" && inPeriod(e.paid_date)).sort((a, b) => (a.paid_date ?? "").localeCompare(b.paid_date ?? ""));
  // em aberto no fim do período: emitido até lá e ainda não baixado (ou baixado depois)
  const openAt = (list: FinEntry[]) =>
    list
      .filter((e) => e.status !== "cancelado" && e.issue_date.slice(0, 10) <= to && (e.status === "aberto" || (e.paid_date ?? "").slice(0, 10) > to))
      .sort((a, b) => a.due_date.localeCompare(b.due_date));

  return {
    fromMonth,
    toMonth,
    from,
    to,
    dre,
    cash,
    accounts: accountLines,
    incomeByCategory: byCategory(1),
    expenseByCategory: byCategory(-1),
    ledger,
    received: paidIn(receivables),
    paid: paidIn(payables),
    openReceivable: openAt(receivables),
    openPayable: openAt(payables),
  };
}

const sum = (list: FinEntry[], paid = false) => list.reduce((s, e) => s + toNum(paid ? e.paid_amount ?? e.amount : e.amount), 0);
const party = (e: FinEntry) => e.customer_name ?? e.counterparty ?? "";

// ------------------------------------------------------------------ tela

export function AccountingTab() {
  const [from, setFrom] = useState(monthsAgo(1));
  const [to, setTo] = useState(monthsAgo(1));
  const [busy, setBusy] = useState<"pdf" | "xlsx" | null>(null);
  const [printData, setPrintData] = useState<AccountingData | null>(null);
  const [status, setStatus] = useState<{ tone: "error" | "success"; text: string } | null>(null);

  async function load(kind: "pdf" | "xlsx") {
    setStatus(null);
    setBusy(kind);
    try {
      return await loadAccounting(from, to);
    } catch (e) {
      setStatus({ tone: "error", text: e instanceof ApiError ? e.message : t("Não foi possível montar o relatório.") });
      return null;
    } finally {
      setBusy(null);
    }
  }

  async function pdf() {
    const data = await load("pdf");
    if (data) setPrintData(data);
  }

  async function xlsx() {
    let path: string | null;
    try {
      path = await save({
        defaultPath: `${t("Contabilidade")}-${from}${from === to ? "" : `-a-${to}`}.xlsx`,
        filters: [{ name: t("Planilha do Excel"), extensions: ["xlsx"] }],
      });
    } catch {
      setStatus({ tone: "error", text: t("Não foi possível abrir a janela para escolher onde salvar a planilha.") });
      return;
    }
    if (!path) return;
    if (!/\.xlsx$/i.test(path)) path += ".xlsx";
    const data = await load("xlsx");
    if (!data) return;
    try {
      await sheetApi.exportXlsx(path, workbook(data));
      setStatus({ tone: "success", text: t("Exportado: {path}", { path }) });
    } catch (e) {
      setStatus({ tone: "error", text: e instanceof ApiError ? e.message : t("Não foi possível exportar.") });
    }
  }

  return (
    <div className="report">
      <section className="panel">
        <h2>{t("Relatório para a contabilidade")}</h2>
        <p className="muted">
          {t("Junta num só arquivo tudo o que o contador costuma pedir do período: resumo, DRE, fluxo de caixa, saldo de cada conta, receitas e despesas por categoria, contas a receber e a pagar (pagas e em aberto) e o livro caixa com todos os lançamentos.")}
        </p>
        <div className="filters">
          <label className="row">
            {t("De")}{" "}
            <input type="month" value={from} max={to} onChange={(e) => e.target.value && setFrom(e.target.value)} style={{ width: "auto" }} />
          </label>
          <label className="row">
            {t("até")}{" "}
            <input type="month" value={to} min={from} onChange={(e) => e.target.value && setTo(e.target.value)} style={{ width: "auto" }} />
          </label>
          <button type="button" className="btn btn--primary" disabled={!!busy} onClick={() => void pdf()}>
            <Printer size={16} aria-hidden />{" "}{busy === "pdf" ? t("Preparando PDF…") : t("Gerar PDF")}
          </button>
          <button type="button" className="btn btn--ghost" disabled={!!busy} onClick={() => void xlsx()}>
            <FileSpreadsheet size={16} aria-hidden />{" "}{busy === "xlsx" ? t("Gerando…") : t("Gerar Excel")}
          </button>
        </div>
        {status && <Notice tone={status.tone}>{status.text}</Notice>}
        <ul className="plain-list small muted">
          <li>{t("PDF: para ler e arquivar, nas cores da empresa.")}</li>
          <li>{t("Excel: uma aba por assunto, com todos os lançamentos, pronto para o contador conferir e importar.")}</li>
          <li>{t("A DRE é por competência (data da venda e da emissão); fluxo de caixa, saldos e livro caixa são pelo que entrou e saiu de fato.")}</li>
        </ul>
      </section>
      {printData && <AccountingPrint data={printData} onDone={() => setPrintData(null)} />}
    </div>
  );
}

// ------------------------------------------------------------------ Excel

function workbook(d: AccountingData): SheetInput[] {
  const text = (label: string): SheetColumn => ({ label, kind: "text" });
  const cash = (label: string): SheetColumn => ({ label, kind: "money" });
  const dt = (label: string): SheetColumn => ({ label, kind: "date" });
  const n = (v: number) => Math.round(v * 100) / 100;
  const dayIso = (v: string | null) => (v ? v.slice(0, 10) : null);
  const entriesSheet = (name: string, list: FinEntry[], paid: boolean): SheetInput => ({
    name,
    columns: [
      text(t("Descrição")),
      text(t("Cliente / fornecedor")),
      text(t("Categoria")),
      text(t("Documento")),
      dt(t("Emissão")),
      dt(t("Vencimento")),
      cash(t("Valor")),
      ...(paid ? [dt(t("Pago em")), cash(t("Valor pago")), text(t("Conta")), text(t("Forma"))] : []),
    ],
    rows: list.map((e) => [
      e.installments && e.installments > 1 ? `${e.description} (${e.installment}/${e.installments})` : e.description,
      party(e),
      e.category_name ?? "",
      e.document ?? (e.sale_number ? t("Venda nº {number}", { number: e.sale_number }) : ""),
      dayIso(e.issue_date),
      dayIso(e.due_date),
      e.amount,
      ...(paid ? [dayIso(e.paid_date), e.paid_amount ?? e.amount, e.bank_account_name ?? "", e.payment_method ? (PAYMENT_LABEL[e.payment_method] ?? e.payment_method) : ""] : []),
    ]),
  });
  const totalIn = d.cash.rows.reduce((s, r) => s + toNum(r.realized_in), 0);
  const totalOut = d.cash.rows.reduce((s, r) => s + toNum(r.realized_out), 0);
  const dreTotal = (key: string) => toNum(d.dre.lines.find((l) => l.key === key)?.total);
  return [
    {
      name: t("Resumo"),
      columns: [text(t("Item")), cash(t("Valor"))],
      rows: [
        [t("Período"), `${day(d.from)} a ${day(d.to)}`],
        [t("Receita bruta (DRE)"), n(dreTotal("receita_bruta"))],
        [t("Resultado líquido (DRE)"), n(dreTotal("resultado"))],
        [t("Entradas de caixa"), n(totalIn)],
        [t("Saídas de caixa"), n(totalOut)],
        [t("Saldo das contas no início"), n(d.accounts.reduce((s, a) => s + a.opening, 0))],
        [t("Saldo das contas no fim"), n(d.accounts.reduce((s, a) => s + a.closing, 0))],
        [t("Recebido de clientes (títulos)"), n(sum(d.received, true))],
        [t("Pago a fornecedores (títulos)"), n(sum(d.paid, true))],
        [t("A receber em aberto no fim"), n(sum(d.openReceivable))],
        [t("A pagar em aberto no fim"), n(sum(d.openPayable))],
      ],
    },
    {
      name: t("DRE"),
      columns: [text(t("Demonstrativo")), ...d.dre.months.map((m) => cash(monthLabel(m))), cash(t("Total"))],
      rows: d.dre.lines.map((l) => [l.label, ...l.values, l.total]),
    },
    {
      name: t("Fluxo de caixa"),
      columns: [text(t("Mês")), cash(t("Entradas")), cash(t("Saídas")), cash(t("Saldo"))],
      rows: d.cash.rows.map((r) => [monthLabel(r.period), r.realized_in, r.realized_out, r.balance]),
    },
    {
      name: t("Contas bancárias"),
      columns: [text(t("Conta")), text(t("Banco")), text(t("Agência")), text(t("Número")), cash(t("Saldo inicial")), cash(t("Entradas")), cash(t("Saídas")), cash(t("Saldo final"))],
      rows: d.accounts.map((a) => [a.account.name, a.account.bank_name ?? "", a.account.agency ?? "", a.account.account_number ?? "", n(a.opening), n(a.income), n(a.expense), n(a.closing)]),
    },
    {
      name: t("Receitas por categoria"),
      columns: [text(t("Categoria")), { label: t("Lançamentos"), kind: "number" }, cash(t("Total"))],
      rows: d.incomeByCategory.map((c) => [c.name, c.count, n(c.total)]),
    },
    {
      name: t("Despesas por categoria"),
      columns: [text(t("Categoria")), { label: t("Lançamentos"), kind: "number" }, cash(t("Total"))],
      rows: d.expenseByCategory.map((c) => [c.name, c.count, n(c.total)]),
    },
    entriesSheet(t("Recebidos no período"), d.received, true),
    entriesSheet(t("Pagos no período"), d.paid, true),
    entriesSheet(t("A receber em aberto"), d.openReceivable, false),
    entriesSheet(t("A pagar em aberto"), d.openPayable, false),
    {
      name: t("Livro caixa"),
      columns: [dt(t("Data")), text(t("Conta")), text(t("Descrição")), text(t("Categoria")), text(t("Origem")), cash(t("Entrada")), cash(t("Saída")), cash(t("Saldo da conta")), text(t("Conciliado"))],
      rows: d.ledger.map((x) => {
        const v = toNum(x.amount);
        return [dayIso(x.date), x.bank_account_name, x.description, x.category_name ?? "", ORIGIN_LABEL[x.origin], v > 0 ? x.amount : null, v < 0 ? n(-v) : null, x.balance_after, x.reconciled ? t("sim") : t("não")];
      }),
    },
  ];
}

// ------------------------------------------------------------------ PDF

/** Quantas linhas das listas longas vão no PDF (o Excel leva todas). */
const PDF_ROWS = 40;

function AccountingPrint({ data: d, onDone }: { data: AccountingData; onDone: () => void }) {
  useEffect(() => {
    document.body.classList.add("printing-analysis");
    const done = () => {
      document.body.classList.remove("printing-analysis");
      window.removeEventListener("afterprint", done);
      onDone();
    };
    window.addEventListener("afterprint", done);
    const timer = window.setTimeout(() => window.print(), 250);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("afterprint", done);
      document.body.classList.remove("printing-analysis");
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const totalIn = d.cash.rows.reduce((s, r) => s + toNum(r.realized_in), 0);
  const totalOut = d.cash.rows.reduce((s, r) => s + toNum(r.realized_out), 0);
  const revenue = toNum(d.dre.lines.find((l) => l.key === "receita_bruta")?.total);
  const result = toNum(d.dre.lines.find((l) => l.key === "resultado")?.total);
  const closing = d.accounts.reduce((s, a) => s + a.closing, 0);
  const showMonths = d.dre.months.length > 1 && d.dre.months.length <= 6;

  return createPortal(
    <article className="analysis-print doc" aria-hidden>
      <DocBand
        title={t("Relatório para a contabilidade")}
        subtitle={t("{valor} a {valor2}", { valor: day(d.from), valor2: day(d.to) })}
      />

      <div className="doc-kpis">
        <Kpi label={t("Receita bruta")} value={money(revenue)} note={t("DRE, por competência")} />
        <Kpi label={t("Resultado líquido")} value={money(result)} note={revenue ? t("margem {v0}%", { v0: ((result / revenue) * 100).toFixed(1).replace(".", ",") }) : ""} />
        <Kpi label={t("Entradas − saídas")} value={money(totalIn - totalOut)} note={t("{a} entraram · {b} saíram", { a: money(totalIn), b: money(totalOut) })} />
        <Kpi label={t("Saldo em contas no fim")} value={money(closing)} note={t("{n} conta(s)", { n: d.accounts.length })} />
      </div>

      <DocSection title={t("DRE gerencial")} note={t("Por competência: vendas pela data da venda (com o custo de cada venda) e títulos pela data de emissão.")}>
        <table className="doc-table">
          <thead>
            <tr>
              <th>{t("Demonstrativo")}</th>
              {showMonths && d.dre.months.map((m) => <th key={m} className="num">{monthLabel(m)}</th>)}
              <th className="num">{t("Total")}</th>
            </tr>
          </thead>
          <tbody>
            {d.dre.lines.map((l) => (
              <tr key={l.key} className={l.kind === "subtotal" ? "doc-subtotal" : l.kind === "info" ? "doc-info" : undefined}>
                <td>{l.label}</td>
                {showMonths && l.values.map((v, i) => <td key={i} className="num">{money(v)}</td>)}
                <td className="num">{money(l.total)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </DocSection>

      <DocSection title={t("Saldos das contas")}>
        <table className="doc-table">
          <thead>
            <tr>
              <th>{t("Conta")}</th>
              <th className="num">{t("Saldo inicial")}</th>
              <th className="num">{t("Entradas")}</th>
              <th className="num">{t("Saídas")}</th>
              <th className="num">{t("Saldo final")}</th>
            </tr>
          </thead>
          <tbody>
            {d.accounts.map((a) => (
              <tr key={a.account.id}>
                <td>
                  {a.account.name}
                  {a.account.bank_name && <span className="doc-muted"> · {[a.account.bank_name, a.account.agency, a.account.account_number].filter(Boolean).join(" ")}</span>}
                </td>
                <td className="num">{money(a.opening)}</td>
                <td className="num">{money(a.income)}</td>
                <td className="num">{money(a.expense)}</td>
                <td className="num"><strong>{money(a.closing)}</strong></td>
              </tr>
            ))}
          </tbody>
        </table>
      </DocSection>

      <DocSection title={t("Fluxo de caixa por mês")}>
        <table className="doc-table">
          <thead>
            <tr>
              <th>{t("Mês")}</th>
              <th className="num">{t("Entradas")}</th>
              <th className="num">{t("Saídas")}</th>
              <th className="num">{t("Saldo")}</th>
            </tr>
          </thead>
          <tbody>
            {d.cash.rows.map((r) => (
              <tr key={r.period}>
                <td>{monthLabel(r.period)}</td>
                <td className="num">{money(r.realized_in)}</td>
                <td className="num">{money(r.realized_out)}</td>
                <td className="num">{money(r.balance)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </DocSection>

      <div className="doc-two">
        <CategoryTable title={t("Receitas por categoria")} lines={d.incomeByCategory} />
        <CategoryTable title={t("Despesas por categoria")} lines={d.expenseByCategory} />
      </div>

      <EntryTable title={t("Contas a receber em aberto no fim do período")} list={d.openReceivable} end={d.to} />
      <EntryTable title={t("Contas a pagar em aberto no fim do período")} list={d.openPayable} end={d.to} />
      <div className="doc-two">
        <PaidSummary title={t("Recebido de clientes")} list={d.received} />
        <PaidSummary title={t("Pago a fornecedores")} list={d.paid} />
      </div>

      <DocSection
        title={t("Livro caixa")}
        note={
          d.ledger.length > PDF_ROWS * 3
            ? t("{n} lançamentos no período; aqui estão os {shown} primeiros. A lista completa está no Excel (aba Livro caixa).", { n: d.ledger.length, shown: PDF_ROWS * 3 })
            : t("{n} lançamento(s) no período.", { n: d.ledger.length })
        }
      >
        <table className="doc-table doc-table--dense">
          <thead>
            <tr>
              <th>{t("Data")}</th>
              <th>{t("Conta")}</th>
              <th>{t("Descrição")}</th>
              <th>{t("Categoria")}</th>
              <th className="num">{t("Entrada")}</th>
              <th className="num">{t("Saída")}</th>
            </tr>
          </thead>
          <tbody>
            {d.ledger.slice(0, PDF_ROWS * 3).map((x) => {
              const v = toNum(x.amount);
              return (
                <tr key={x.id}>
                  <td>{day(x.date)}</td>
                  <td>{x.bank_account_name}</td>
                  <td>{x.description}</td>
                  <td>{x.category_name ?? ORIGIN_LABEL[x.origin]}</td>
                  <td className="num">{v > 0 ? money(v) : ""}</td>
                  <td className="num">{v < 0 ? money(-v) : ""}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </DocSection>
      <DocFoot />
    </article>,
    document.body,
  );
}

function Kpi({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="doc-kpi">
      <span className="doc-kpi-label">{label}</span>
      <strong className="doc-kpi-value">{value}</strong>
      {note && <span className="doc-delta">{note}</span>}
    </div>
  );
}

function CategoryTable({ title, lines }: { title: string; lines: CategoryLine[] }) {
  const total = lines.reduce((s, l) => s + l.total, 0);
  return (
    <DocSection title={title}>
      {lines.length === 0 ? (
        <p className="doc-note">{t("Nada no período.")}</p>
      ) : (
        <table className="doc-table">
          <tbody>
            {lines.map((l) => (
              <tr key={l.name}>
                <td>{l.name}</td>
                <td className="num">{money(l.total)}</td>
                <td className="num doc-muted">{total ? `${((l.total / total) * 100).toFixed(1).replace(".", ",")}%` : ""}</td>
              </tr>
            ))}
            <tr className="doc-subtotal">
              <td>{t("Total")}</td>
              <td className="num">{money(total)}</td>
              <td />
            </tr>
          </tbody>
        </table>
      )}
    </DocSection>
  );
}

function EntryTable({ title, list, end }: { title: string; list: FinEntry[]; end: string }) {
  const overdue = list.filter((e) => e.due_date.slice(0, 10) < end);
  return (
    <DocSection
      title={title}
      note={
        list.length
          ? t("{n} título(s) · {total} · {late} vencido(s) somando {lateTotal}{more}", {
              n: list.length,
              total: money(sum(list)),
              late: overdue.length,
              lateTotal: money(sum(overdue)),
              more: list.length > PDF_ROWS ? t(" · lista completa no Excel") : "",
            })
          : undefined
      }
    >
      {list.length === 0 ? (
        <p className="doc-ok">✓ {t("Nada em aberto.")}</p>
      ) : (
        <table className="doc-table doc-table--dense">
          <thead>
            <tr>
              <th>{t("Vencimento")}</th>
              <th>{t("Descrição")}</th>
              <th>{t("Cliente / fornecedor")}</th>
              <th>{t("Categoria")}</th>
              <th className="num">{t("Valor")}</th>
            </tr>
          </thead>
          <tbody>
            {list.slice(0, PDF_ROWS).map((e) => (
              <tr key={e.id}>
                <td>
                  {day(e.due_date)}
                  {e.due_date.slice(0, 10) < end && <span className="doc-status doc-status--critical"> {t("vencido")}</span>}
                </td>
                <td>
                  {e.description}
                  {e.installments && e.installments > 1 && <span className="doc-muted"> ({e.installment}/{e.installments})</span>}
                </td>
                <td>{party(e)}</td>
                <td>{e.category_name ?? ""}</td>
                <td className="num">{money(e.amount)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </DocSection>
  );
}

function PaidSummary({ title, list }: { title: string; list: FinEntry[] }) {
  const byMethod = new Map<string, number>();
  for (const e of list) {
    const k = e.payment_method ? (PAYMENT_LABEL[e.payment_method] ?? e.payment_method) : t("Não informado");
    byMethod.set(k, (byMethod.get(k) ?? 0) + toNum(e.paid_amount ?? e.amount));
  }
  return (
    <DocSection title={title} note={t("{n} título(s) baixado(s) no período · {total}", { n: list.length, total: money(sum(list, true)) })}>
      {list.length > 0 && (
        <table className="doc-table">
          <tbody>
            {[...byMethod.entries()]
              .sort((a, b) => b[1] - a[1])
              .map(([k, v]) => (
                <tr key={k}>
                  <td>{k}</td>
                  <td className="num">{money(v)}</td>
                </tr>
              ))}
          </tbody>
        </table>
      )}
    </DocSection>
  );
}
