import { Printer } from "lucide-react";
import { useMemo, useState } from "react";

import { AnalysisPrint } from "../components/AnalysisPrint";
import { BarList, BrazilTileMap, ColumnChart, StatTile } from "../components/charts";
import { DataGrid, type GridColumn } from "../components/DataGrid";
import { Notice } from "../components/Notice";
import { PeriodPicker } from "../components/PeriodPicker";
import { useAsync } from "../hooks/useAsync";
import { reportsApi } from "../services/endpoints";
import { date, int, money, moneyShort, pct, pctChange, qty, toNum, tzOffset } from "../services/format";
import { PAYMENT_LABEL } from "../services/labels";
import {
  comparePeriod,
  periodBounds,
  periodDays,
  presetPeriod,
  type CompareMode,
  type Period,
} from "../services/period";
import type { PeriodRow, ProductRank, ReportQuery, SellerRow, StockRow } from "../services/types";
import { t, uiLocale } from "../i18n";

type Tab = "sales" | "products" | "stock" | "customers" | "sellers";
type Group = "auto" | "day" | "week" | "month";

const TABS: { key: Tab; label: string }[] = [
  { key: "sales", label: t("Vendas") },
  { key: "products", label: t("Produtos") },
  { key: "stock", label: t("Estoque") },
  { key: "customers", label: t("Clientes e mapa") },
  { key: "sellers", label: t("Vendedores") },
];

const monthFmt = new Intl.DateTimeFormat(uiLocale(), { month: "short" });
const MONTHS = Array.from({ length: 12 }, (_, i) => monthFmt.format(new Date(2026, i, 1)).replace(".", ""));

/** Rótulo curto do período: 01/10 · sem. 40 · out/26 */
function periodLabel(key: string): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(key)) return `${key.slice(8, 10)}/${key.slice(5, 7)}`;
  if (/^\d{4}-W\d{2}$/.test(key)) return t("sem. {n}", { n: Number(key.slice(6)) });
  if (/^\d{4}-\d{2}$/.test(key)) return `${MONTHS[Number(key.slice(5, 7)) - 1]}/${key.slice(2, 4)}`;
  return key;
}

export function ReportsPage() {
  const [period, setPeriod] = useState<Period>(() => presetPeriod("30d"));
  const [group, setGroup] = useState<Group>("auto");
  const [tab, setTab] = useState<Tab>("sales");
  const [compareMode, setCompareMode] = useState<CompareMode>("previous");
  const days = periodDays(period);
  const effective = group === "auto" ? (days <= 62 ? "day" : days <= 200 ? "week" : "month") : group;
  const query: ReportQuery = useMemo(
    () => ({ ...periodBounds(period), tz_offset_minutes: tzOffset(), group: effective }),
    [period, effective],
  );
  const previous = comparePeriod(period, compareMode);
  const prevQuery: ReportQuery | null = useMemo(
    () => (previous ? { ...periodBounds(previous), tz_offset_minutes: tzOffset(), group: effective } : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [previous?.from, previous?.to, effective],
  );
  const [printing, setPrinting] = useState(false);
  const [printError, setPrintError] = useState<string | null>(null);

  return (
    <div className="page page--wide">
      <header className="page-header">
        <div>
          <h1>{t("Relatórios")}</h1>
          <p className="muted">
            {t("Vendas canceladas ficam fora dos totais. Toda tabela pode ser exportada para o Excel.")}
          </p>
        </div>
        <button
          className="btn btn--ghost no-print"
          disabled={printing}
          onClick={() => {
            setPrintError(null);
            setPrinting(true);
          }}
          title={t("Gera a análise geral do período (vendas, produtos que mais saem, o que repor). Na impressão, escolha “Salvar como PDF”.")}
        >
          <Printer size={16} aria-hidden />{" "}{printing ? t("Preparando PDF…") : t("Análise geral (PDF)")}
        </button>
      </header>
      {printError && <Notice tone="error">{printError}</Notice>}
      {printing && (
        <AnalysisPrint
          query={query}
          prevQuery={prevQuery}
          period={period}
          previous={previous}
          days={days}
          periodLabel={periodLabel}
          onDone={() => setPrinting(false)}
          onError={(m) => {
            setPrintError(m);
            setPrinting(false);
          }}
        />
      )}

      <div className="filters">
        <PeriodPicker value={period} onChange={setPeriod} />
        {tab === "sales" && (
          <select aria-label={t("Agrupar por")} value={group} onChange={(e) => setGroup(e.target.value as Group)}>
            <option value="auto">{t("Agrupar: automático")}</option>
            <option value="day">{t("Por dia")}</option>
            <option value="week">{t("Por semana")}</option>
            <option value="month">{t("Por mês")}</option>
          </select>
        )}
        {tab === "sales" && (
          <select aria-label={t("Comparar com")} value={compareMode} onChange={(e) => setCompareMode(e.target.value as CompareMode)}>
            <option value="previous">{t("Comparar: período anterior")}</option>
            <option value="last_year">{t("Comparar: mesmo período do ano passado")}</option>
            <option value="none">{t("Sem comparação")}</option>
          </select>
        )}
        <span className="muted small">
          {t("{valor} a {valor2} · {days} dia(s)", { valor: date(`${period.from}T12:00:00`), valor2: date(`${period.to}T12:00:00`), days })}
          {tab === "sales" && previous && (
            <>{" "}{t("· vs. {valor} a {valor2}", { valor: date(`${previous.from}T12:00:00`), valor2: date(`${previous.to}T12:00:00`) })}</>
          )}
        </span>
      </div>

      <nav className="tabs no-print" role="tablist" aria-label={t("Relatórios")}>
        {TABS.map((tb) => (
          <button
            key={tb.key}
            role="tab"
            type="button"
            aria-selected={tab === tb.key}
            className={tab === tb.key ? "tab is-on" : "tab"}
            onClick={() => setTab(tb.key)}
          >
            {tb.label}
          </button>
        ))}
      </nav>

      <div role="tabpanel">
        {tab === "sales" && <SalesTab query={query} prevQuery={prevQuery} />}
        {tab === "products" && <ProductsTab query={query} />}
        {tab === "stock" && <StockTab query={query} />}
        {tab === "customers" && <CustomersTab query={query} />}
        {tab === "sellers" && <SellersTab query={query} />}
      </div>
    </div>
  );
}

const deps = (q: ReportQuery) => [q.from, q.to, q.group, q.tz_offset_minutes];

function Loading({ loading, error, children }: { loading: boolean; error: string | null; children: React.ReactNode }) {
  return (
    <div className={loading ? "report is-loading" : "report"}>
      {error && <Notice tone="error">{error}</Notice>}
      {children}
    </div>
  );
}

// ------------------------------------------------------------------ vendas

function SalesTab({ query, prevQuery }: { query: ReportQuery; prevQuery: ReportQuery | null }) {
  const { data, error, loading } = useAsync(() => reportsApi.sales(query), deps(query));
  const { data: prev } = useAsync(
    () => (prevQuery ? reportsApi.sales(prevQuery) : Promise.resolve(null)),
    prevQuery ? deps(prevQuery) : [null],
  );
  if (!data) return <Loading loading error={error}><p className="muted">{t("Carregando…")}</p></Loading>;
  const tot = data.totals;
  const p = prev?.totals;
  const delta = (cur: string | number, before: string | number | undefined, upIsGood = true) =>
    p ? { pct: pctChange(toNum(cur), before == null ? null : toNum(before)), upIsGood } : undefined;
  const unit = query.group === "month" ? t("mês") : query.group === "week" ? t("semana") : t("dia");
  const columns: GridColumn<PeriodRow>[] = [
    { key: "period", label: t("Período"), get: (r) => periodLabel(r.period) },
    { key: "count", label: t("Vendas"), kind: "number", get: (r) => r.count, total: "sum" },
    { key: "total", label: t("Faturamento"), kind: "money", get: (r) => r.total, total: "sum" },
    { key: "cost", label: t("Custo"), kind: "money", get: (r) => r.cost, total: "sum" },
    { key: "profit", label: t("Lucro"), kind: "money", get: (r) => r.profit, total: "sum" },
    {
      key: "margin",
      label: t("Margem"),
      kind: "percent",
      get: (r) => (toNum(r.total) ? ((toNum(r.profit) / toNum(r.total)) * 100).toFixed(1) : null),
    },
    {
      key: "ticket",
      label: t("Ticket médio"),
      kind: "money",
      get: (r) => (r.count ? (toNum(r.total) / r.count).toFixed(2) : null),
    },
  ];

  return (
    <Loading loading={loading} error={error}>
      <div className="stats">
        <StatTile label={t("Faturamento")} count={toNum(tot.total)} format={money} delta={delta(tot.total, p?.total)}
          hint={toNum(tot.discount) > 0 ? t("{v0} em descontos", { v0: money(tot.discount) }) : undefined} />
        <StatTile label={t("Vendas")} count={tot.count} format={(v) => int(Math.round(v))} delta={delta(tot.count, p?.count)} />
        <StatTile label={t("Ticket médio")} count={toNum(tot.avg_ticket)} format={money} delta={delta(tot.avg_ticket, p?.avg_ticket)} />
        <StatTile label={t("Lucro bruto")} count={toNum(tot.profit)} format={money} delta={delta(tot.profit, p?.profit)} hint={t("custo {v0}", { v0: money(tot.cost) })} />
        <StatTile label={t("Margem")} count={toNum(tot.margin_pct)} format={pct}
          hint={p ? t("antes: {v0}", { v0: pct(p.margin_pct) }) : undefined} />
        <StatTile label={t("Canceladas")} count={tot.canceled_count} format={(v) => int(Math.round(v))}
          delta={delta(tot.canceled_count, p?.canceled_count, false)} hint={tot.canceled_count ? money(tot.canceled_total) : undefined} />
      </div>

      <section className="panel">
        <h2>{t("Faturamento por {unit}", { unit })}</h2>
        <ColumnChart
          ariaLabel={t("Faturamento por {unit}", { unit })}
          data={data.series.map((r, i) => ({
            key: r.period,
            label: periodLabel(r.period),
            value: toNum(r.total),
            previous: prev && prev.series.length === data.series.length ? toNum(prev.series[i]?.total) : undefined,
            detail: (
              <>
                <span>{t("{count} venda(s)", { count: int(r.count) })}</span>
                <span>{t("lucro {profit}", { profit: money(r.profit) })}</span>
              </>
            ),
          }))}
          format={money}
          axisFormat={moneyShort}
        />
      </section>

      <div className="two-col">
        <section className="panel">
          <h2>{t("Por forma de pagamento")}</h2>
          <BarList
            ariaLabel={t("Faturamento por forma de pagamento")}
            data={data.by_payment.map((p) => ({
              key: p.method,
              label: PAYMENT_LABEL[p.method] ?? p.method,
              value: toNum(p.total),
              note: t("{v0} · {v1} venda(s)", { v0: pct(p.share_pct), v1: int(p.count) }),
            }))}
            format={money}
          />
        </section>
        <section className="panel">
          <h2>{t("Por hora do dia")}</h2>
          <ColumnChart
            ariaLabel={t("Faturamento por hora do dia")}
            height={180}
            data={data.by_hour.map((h) => ({
              key: h.period,
              label: `${Number(h.period)}h`,
              value: toNum(h.total),
              detail: <span>{t("{count} venda(s)", { count: int(h.count) })}</span>,
            }))}
            format={money}
            axisFormat={moneyShort}
          />
        </section>
      </div>

      <section className="panel">
        <h2>{t("Tabela")}</h2>
        <DataGrid rows={data.series} columns={columns} rowKey={(r) => r.period} exportName={t("Vendas por periodo")} maxHeight="50vh" />
      </section>
    </Loading>
  );
}

// ------------------------------------------------------------------ produtos

function ProductsTab({ query }: { query: ReportQuery }) {
  const { data, error, loading } = useAsync(() => reportsApi.products(query), deps(query));
  if (!data) return <Loading loading error={error}><p className="muted">{t("Carregando…")}</p></Loading>;
  const abcCount = (c: string) => data.products.filter((p) => p.abc === c).length;
  const columns: GridColumn<ProductRank>[] = [
    { key: "code", label: t("Código"), get: (p) => p.code },
    { key: "name", label: t("Produto"), get: (p) => p.name, width: 200 },
    { key: "category", label: t("Categoria"), get: (p) => p.category },
    { key: "qty", label: t("Qtd. vendida"), kind: "number", get: (p) => p.qty },
    { key: "unit", label: t("Un."), get: (p) => p.unit },
    { key: "revenue", label: t("Faturamento"), kind: "money", get: (p) => p.revenue, total: "sum" },
    { key: "cost", label: t("Custo"), kind: "money", get: (p) => p.cost, total: "sum" },
    { key: "profit", label: t("Lucro"), kind: "money", get: (p) => p.profit, total: "sum" },
    { key: "margin", label: t("Margem"), kind: "percent", get: (p) => p.margin_pct },
    { key: "share", label: t("Participação"), kind: "percent", get: (p) => p.share_pct },
    { key: "cumulative", label: t("Acumulado"), kind: "percent", get: (p) => p.cumulative_pct },
    {
      key: "abc",
      label: t("Curva"),
      get: (p) => p.abc,
      render: (p) => <span className={p.abc === "A" ? "tag tag--ok" : p.abc === "B" ? "tag" : "tag tag--warn"}>{p.abc}</span>,
    },
  ];

  return (
    <Loading loading={loading} error={error}>
      <div className="stats">
        <StatTile label={t("Produtos vendidos")} value={int(data.products.length)} />
        <StatTile label={t("Curva A")} value={int(abcCount("A"))} hint={t("geram 80% do faturamento")} />
        <StatTile label={t("Curva B")} value={int(abcCount("B"))} hint={t("os próximos 15%")} />
        <StatTile label={t("Curva C")} value={int(abcCount("C"))} hint={t("os últimos 5%")} />
      </div>
      <div className="two-col">
        <section className="panel">
          <h2>{t("Mais vendidos (faturamento)")}</h2>
          <BarList
            ariaLabel={t("Dez produtos com maior faturamento")}
            data={data.products.slice(0, 10).map((p) => ({
              key: p.product_id,
              label: p.name,
              value: toNum(p.revenue),
              note: t("{v0} {unit} · curva {abc}", { v0: qty(p.qty), unit: p.unit, abc: p.abc }),
            }))}
            format={money}
          />
        </section>
        <section className="panel">
          <h2>{t("Lucro por categoria")}</h2>
          <BarList
            ariaLabel={t("Lucro por categoria")}
            data={data.categories
              .slice()
              .sort((a, b) => toNum(b.profit) - toNum(a.profit))
              .map((c) => ({ key: c.category, label: c.category, value: toNum(c.profit), note: t("margem {v0}", { v0: pct(c.margin_pct) }) }))}
            format={money}
          />
        </section>
      </div>
      <section className="panel">
        <h2>{t("Todos os produtos vendidos")}</h2>
        <p className="muted small">
          {t("Faturamento por item, antes do desconto dado no total da venda. Curva ABC pelo acumulado do faturamento.")}
        </p>
        <DataGrid rows={data.products} columns={columns} rowKey={(p) => p.product_id} exportName={t("Produtos vendidos")} maxHeight="55vh" />
      </section>
    </Loading>
  );
}

// ------------------------------------------------------------------ estoque

function StockTab({ query }: { query: ReportQuery }) {
  const { data, error, loading } = useAsync(() => reportsApi.stock(query), deps(query));
  const [onlyLow, setOnlyLow] = useState(false);
  if (!data) return <Loading loading error={error}><p className="muted">{t("Carregando…")}</p></Loading>;
  const rows = onlyLow ? data.rows.filter((r) => r.below_min) : data.rows;
  const columns: GridColumn<StockRow>[] = [
    { key: "code", label: t("Código"), get: (r) => r.code },
    { key: "name", label: t("Produto"), get: (r) => r.name, width: 200 },
    { key: "category", label: t("Categoria"), get: (r) => r.category },
    { key: "stock", label: t("Estoque"), kind: "number", get: (r) => r.stock },
    { key: "unit", label: t("Un."), get: (r) => r.unit },
    { key: "min", label: t("Mínimo"), kind: "number", get: (r) => r.min_stock },
    { key: "sold", label: t("Vendido no período"), kind: "number", get: (r) => r.sold_qty },
    { key: "cover", label: t("Dura (dias)"), kind: "number", get: (r) => r.days_of_cover },
    { key: "cost_value", label: t("Valor (custo)"), kind: "money", get: (r) => r.cost_value, total: "sum" },
    { key: "price_value", label: t("Valor (venda)"), kind: "money", get: (r) => r.price_value, total: "sum" },
    {
      key: "status",
      label: t("Situação"),
      get: (r) => (toNum(r.stock) <= 0 ? t("Sem estoque") : r.below_min ? t("Abaixo do mínimo") : "OK"),
      render: (r) =>
        toNum(r.stock) <= 0 ? (
          <span className="tag tag--danger">{t("⨯ Sem estoque")}</span>
        ) : r.below_min ? (
          <span className="tag tag--warn">{t("⚠ Abaixo do mínimo")}</span>
        ) : (
          <span className="tag tag--ok">{t("✓ OK")}</span>
        ),
    },
  ];
  return (
    <Loading loading={loading} error={error}>
      <div className="stats">
        <StatTile label={t("Valor em estoque (custo)")} value={money(data.total_cost_value)} />
        <StatTile label={t("Valor em estoque (venda)")} value={money(data.total_price_value)} />
        <StatTile label={t("Abaixo do mínimo")} value={int(data.below_min_count)} tone={data.below_min_count ? "warn" : undefined} />
        <StatTile label={t("Sem estoque")} value={int(data.out_of_stock_count)} tone={data.out_of_stock_count ? "warn" : undefined} />
      </div>
      <section className="panel">
        <h2>{t("Posição de estoque")}</h2>
        <p className="muted small">{t("\"Dura (dias)\" estima quantos dias o estoque atual dura no ritmo de venda do período.")}</p>
        <DataGrid
          rows={rows}
          columns={columns}
          rowKey={(r) => r.product_id}
          exportName={t("Estoque")}
          maxHeight="60vh"
          rowClass={(r) => (r.below_min ? "is-warning" : undefined)}
          toolbar={
            <label className="check">
              <input type="checkbox" checked={onlyLow} onChange={(e) => setOnlyLow(e.target.checked)} />
              {t("Só abaixo do mínimo")}
            </label>
          }
        />
      </section>
    </Loading>
  );
}

// ------------------------------------------------------------------ clientes

function CustomersTab({ query }: { query: ReportQuery }) {
  const { data, error, loading } = useAsync(() => reportsApi.customers(query), deps(query));
  if (!data) return <Loading loading error={error}><p className="muted">{t("Carregando…")}</p></Loading>;
  type Top = (typeof data.top_customers)[number];
  const columns: GridColumn<Top>[] = [
    { key: "name", label: t("Cliente"), get: (c) => c.name, width: 200 },
    { key: "city", label: t("Cidade"), get: (c) => c.city },
    { key: "state", label: t("UF"), get: (c) => c.state },
    { key: "count", label: t("Compras"), kind: "number", get: (c) => c.count, total: "sum" },
    { key: "total", label: t("Total"), kind: "money", get: (c) => c.total, total: "sum" },
    { key: "avg", label: t("Ticket médio"), kind: "money", get: (c) => c.avg_ticket },
    { key: "last", label: t("Última compra"), kind: "date", get: (c) => c.last_purchase },
  ];
  type StateRow = (typeof data.by_state)[number];
  const stateColumns: GridColumn<StateRow>[] = [
    { key: "state", label: t("UF"), get: (s) => s.state },
    { key: "customers", label: t("Clientes"), kind: "number", get: (s) => s.customers, total: "sum" },
    { key: "count", label: t("Vendas"), kind: "number", get: (s) => s.count, total: "sum" },
    { key: "total", label: t("Total"), kind: "money", get: (s) => s.total, total: "sum" },
  ];
  return (
    <Loading loading={loading} error={error}>
      <div className="two-col two-col--map">
        <section className="panel">
          <h2>{t("Vendas por estado")}</h2>
          <p className="muted small">{t("Cada quadrado é uma UF, na posição aproximada do mapa. Quanto mais escuro, mais vendas.")}</p>
          <BrazilTileMap
            ariaLabel={t("Mapa de vendas por estado")}
            data={data.by_state.map((s) => ({
              state: s.state,
              value: toNum(s.total),
              detail: (
                <>
                  <span>{t("{customers} cliente(s)", { customers: int(s.customers) })}</span>
                  <span>{t("{count} venda(s)", { count: int(s.count) })}</span>
                </>
              ),
            }))}
            format={money}
          />
        </section>
        <section className="panel">
          <h2>{t("Cidades que mais compram")}</h2>
          <BarList
            ariaLabel={t("Cidades por valor comprado")}
            data={data.by_city.slice(0, 12).map((c) => ({
              key: `${c.city}-${c.state}`,
              label: c.state ? `${c.city} · ${c.state}` : c.city,
              value: toNum(c.total),
              note: t("{v0} cliente(s)", { v0: int(c.customers) }),
            }))}
            format={money}
          />
        </section>
      </div>
      {(data.anonymous_count > 0 || data.without_state > 0) && (
        <p className="muted small">
          {data.anonymous_count > 0 && <>{t("Vendas sem cliente identificado: {anonymous_count} ({anonymous_total}).", { anonymous_count: int(data.anonymous_count), anonymous_total: money(data.anonymous_total) })}</>}
          {data.without_state > 0 && <>{t("{without_state} cliente(s) com compra não têm UF cadastrada e ficam fora do mapa.", { without_state: int(data.without_state) })}</>}
        </p>
      )}
      <div className="two-col">
        <section className="panel">
          <h2>{t("Por estado")}</h2>
          <DataGrid rows={data.by_state} columns={stateColumns} rowKey={(s) => s.state} exportName={t("Vendas por UF")} maxHeight="40vh" />
        </section>
        <section className="panel">
          <h2>{t("Melhores clientes")}</h2>
          <DataGrid rows={data.top_customers} columns={columns} rowKey={(c) => c.customer_id} exportName={t("Melhores clientes")} maxHeight="40vh" />
        </section>
      </div>
    </Loading>
  );
}

// ------------------------------------------------------------------ vendedores

function SellersTab({ query }: { query: ReportQuery }) {
  const { data, error, loading } = useAsync(() => reportsApi.sellers(query), deps(query));
  if (!data) return <Loading loading error={error}><p className="muted">{t("Carregando…")}</p></Loading>;
  const columns: GridColumn<SellerRow>[] = [
    { key: "name", label: t("Vendedor"), get: (s) => s.name, width: 180 },
    { key: "count", label: t("Vendas"), kind: "number", get: (s) => s.count, total: "sum" },
    { key: "total", label: t("Faturamento"), kind: "money", get: (s) => s.total, total: "sum" },
    { key: "share", label: t("Participação"), kind: "percent", get: (s) => s.share_pct },
    { key: "avg", label: t("Ticket médio"), kind: "money", get: (s) => s.avg_ticket },
    { key: "profit", label: t("Lucro"), kind: "money", get: (s) => s.profit, total: "sum" },
    { key: "margin", label: t("Margem"), kind: "percent", get: (s) => s.margin_pct },
    { key: "customers", label: t("Clientes atendidos"), kind: "number", get: (s) => s.customers_served },
    { key: "canceled", label: t("Canceladas"), kind: "number", get: (s) => s.canceled_count, total: "sum" },
  ];
  const best = data[0];
  return (
    <Loading loading={loading} error={error}>
      <div className="stats">
        <StatTile label={t("Vendedores com venda")} value={int(data.filter((s) => s.count > 0).length)} />
        {best && <StatTile label={t("Destaque do período")} value={best.name} hint={`${money(best.total)} · ${pct(best.share_pct)}`} />}
      </div>
      <section className="panel">
        <h2>{t("Faturamento por vendedor")}</h2>
        <BarList
          ariaLabel={t("Faturamento por vendedor")}
          data={data.map((s) => ({
            key: s.seller_id,
            label: s.name,
            value: toNum(s.total),
            note: t("{v0} · ticket {v1}", { v0: pct(s.share_pct), v1: money(s.avg_ticket) }),
          }))}
          format={money}
        />
      </section>
      <section className="panel">
        <h2>{t("Desempenho")}</h2>
        <DataGrid rows={data} columns={columns} rowKey={(s) => s.seller_id} exportName={t("Vendedores")} maxHeight="50vh" />
      </section>
    </Loading>
  );
}
