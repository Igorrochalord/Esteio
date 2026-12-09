import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

import { ApiError } from "../services/api";
import { reportsApi } from "../services/endpoints";
import { date, int, money, pct, pctChange, qty, toNum } from "../services/format";
import { PAYMENT_LABEL } from "../services/labels";
import type { Period } from "../services/period";
import type { ProductRank, ProductsReport, ReportQuery, SalesSummary, SellerRow, StockReport, StockRow } from "../services/types";
import { DocBand, DocFoot, DocSection } from "./PrintDoc";
import { t } from "../i18n";

interface Data {
  sales: SalesSummary;
  previous: SalesSummary | null;
  products: ProductsReport;
  stock: StockReport;
  sellers: SellerRow[];
}

/** Dias de estoque considerados "acabando". */
const SOON_DAYS = 15;
/** Sugestão de compra: estoque para este tanto de dias. */
const COVER_DAYS = 30;

/**
 * PDF "Análise geral" dos relatórios: carrega tudo do período, monta o documento nas cores
 * da empresa e abre a impressão (o resto do app some enquanto imprime).
 */
export function AnalysisPrint({
  query,
  prevQuery,
  period,
  previous,
  days,
  periodLabel,
  onDone,
  onError,
}: {
  query: ReportQuery;
  prevQuery: ReportQuery | null;
  period: Period;
  previous: Period | null;
  days: number;
  periodLabel: (key: string) => string;
  onDone: () => void;
  onError: (message: string) => void;
}) {
  const [data, setData] = useState<Data | null>(null);

  useEffect(() => {
    let alive = true;
    Promise.all([
      reportsApi.sales(query),
      prevQuery ? reportsApi.sales(prevQuery) : Promise.resolve(null),
      reportsApi.products(query),
      reportsApi.stock(query),
      reportsApi.sellers(query),
    ]).then(
      ([sales, prev, products, stock, sellers]) => alive && setData({ sales, previous: prev, products, stock, sellers }),
      (e) => alive && onError(e instanceof ApiError ? e.message : t("Não foi possível montar o PDF.")),
    );
    return () => {
      alive = false;
    };
    // carrega uma vez por pedido de impressão
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!data) return;
    document.body.classList.add("printing-analysis");
    const done = () => {
      document.body.classList.remove("printing-analysis");
      window.removeEventListener("afterprint", done);
      onDone();
    };
    window.addEventListener("afterprint", done);
    // espera o documento (e o logo) aparecer antes de imprimir
    const timer = window.setTimeout(() => window.print(), 250);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("afterprint", done);
      document.body.classList.remove("printing-analysis");
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  if (!data) return null;
  return createPortal(
    <article className="analysis-print doc" aria-hidden>
      <DocBand
        title={t("Análise geral")}
        subtitle={t("{valor} a {valor2} · {days} dia(s)", {
          valor: date(`${period.from}T12:00:00`),
          valor2: date(`${period.to}T12:00:00`),
          days,
        })}
        aside={
          previous && (
            <>
              {t("comparado com")}
              <br />
              <strong>
                {t("{valor} a {valor2}", { valor: date(`${previous.from}T12:00:00`), valor2: date(`${previous.to}T12:00:00`) })}
              </strong>
            </>
          )
        }
      />
      <Kpis sales={data.sales} previous={data.previous} />
      <SalesSeries sales={data.sales} periodLabel={periodLabel} />
      <TopProducts products={data.products.products} />
      <Restock rows={data.stock.rows} days={days} />
      <Stalled rows={data.stock.rows} />
      <div className="doc-two">
        <Payments sales={data.sales} />
        <Sellers sellers={data.sellers} />
      </div>
      <DocFoot />
    </article>,
    document.body,
  );
}

function Delta({ now, before, upIsGood = true }: { now: number; before: number | null | undefined; upIsGood?: boolean }) {
  const change = pctChange(now, before);
  if (change == null || !Number.isFinite(change)) return <span className="doc-delta">{t("sem comparação")}</span>;
  const up = change > 0;
  const flat = Math.abs(change) < 0.05;
  const tone = flat ? "flat" : up === upIsGood ? "good" : "bad";
  return (
    <span className={`doc-delta doc-delta--${tone}`}>
      {flat ? "=" : up ? "▲" : "▼"} {up ? "+" : ""}
      {change.toLocaleString("pt-BR", { maximumFractionDigits: 1, minimumFractionDigits: 1 })}% {t("vs. anterior")}
    </span>
  );
}

function Kpis({ sales, previous }: { sales: SalesSummary; previous: SalesSummary | null }) {
  const s = sales.totals;
  const p = previous?.totals;
  return (
    <div className="doc-kpis">
      <div className="doc-kpi">
        <span className="doc-kpi-label">{t("Faturamento")}</span>
        <strong className="doc-kpi-value">{money(s.total)}</strong>
        <Delta now={toNum(s.total)} before={p ? toNum(p.total) : null} />
      </div>
      <div className="doc-kpi">
        <span className="doc-kpi-label">{t("Vendas")}</span>
        <strong className="doc-kpi-value">{int(s.count)}</strong>
        <Delta now={s.count} before={p?.count} />
      </div>
      <div className="doc-kpi">
        <span className="doc-kpi-label">{t("Ticket médio")}</span>
        <strong className="doc-kpi-value">{money(s.avg_ticket)}</strong>
        <Delta now={toNum(s.avg_ticket)} before={p ? toNum(p.avg_ticket) : null} />
      </div>
      <div className="doc-kpi">
        <span className="doc-kpi-label">{t("Lucro bruto")}</span>
        <strong className="doc-kpi-value">{money(s.profit)}</strong>
        <span className="doc-delta">{t("margem {v0}", { v0: pct(s.margin_pct) })}</span>
      </div>
    </div>
  );
}

/** Colunas de uma série só (cor de dados validada); só o maior valor ganha rótulo. */
function SalesSeries({ sales, periodLabel }: { sales: SalesSummary; periodLabel: (k: string) => string }) {
  const series = sales.series;
  const max = Math.max(0, ...series.map((r) => toNum(r.total)));
  if (!series.length || max <= 0) {
    return (
      <DocSection title={t("Vendas no período")}>
        <p className="doc-note">{t("Sem vendas no período.")}</p>
      </DocSection>
    );
  }
  const best = series.reduce((a, b) => (toNum(b.total) > toNum(a.total) ? b : a));
  const every = Math.ceil(series.length / 12);
  return (
    <DocSection
      title={t("Vendas no período")}
      note={t("Melhor: {label}, com {total} em {count} venda(s).", {
        label: periodLabel(best.period),
        total: money(best.total),
        count: best.count,
      })}
    >
      <div className="doc-columns" role="img" aria-label={t("Vendas no período")}>
        {series.map((r, i) => {
          const h = (toNum(r.total) / max) * 100;
          return (
            <div className="doc-col" key={r.period}>
              <div className="doc-col-plot">
                {r === best && <span className="doc-col-value">{money(r.total)}</span>}
                <div className="doc-col-bar" style={{ height: `${Math.max(h, toNum(r.total) > 0 ? 1.5 : 0)}%` }} />
              </div>
              <span className="doc-col-label">{i % every === 0 ? periodLabel(r.period) : ""}</span>
            </div>
          );
        })}
      </div>
    </DocSection>
  );
}

function TopProducts({ products }: { products: ProductRank[] }) {
  const top = products.slice(0, 10);
  if (!top.length) return null;
  const champion = top[0];
  const max = toNum(champion.revenue) || 1;
  return (
    <DocSection title={t("Produtos que mais saem")} note={t("Os 10 que mais faturaram no período. Curva A: os que somam 80% do faturamento.")}>
      <div className="doc-hero">
        <span className="doc-hero-label">{t("Campeão de vendas")}</span>
        <strong className="doc-hero-name">{champion.name}</strong>
        <span>
          {t("{qty} {unit} vendidos · {revenue} · {share} do faturamento", {
            qty: qty(champion.qty),
            unit: champion.unit,
            revenue: money(champion.revenue),
            share: pct(champion.share_pct),
          })}
        </span>
      </div>
      <table className="doc-table">
        <thead>
          <tr>
            <th className="doc-rank">#</th>
            <th>{t("Produto")}</th>
            <th className="num">{t("Quantidade")}</th>
            <th className="num">{t("Faturamento")}</th>
            <th className="doc-bar-col">{t("Participação")}</th>
            <th className="num">{t("Margem")}</th>
            <th>{t("Curva")}</th>
          </tr>
        </thead>
        <tbody>
          {top.map((p, i) => (
            <tr key={p.product_id}>
              <td className="doc-rank">{i + 1}</td>
              <td>
                {p.name}
                {p.code && <span className="doc-muted"> · {p.code}</span>}
              </td>
              <td className="num">
                {qty(p.qty)} {p.unit}
              </td>
              <td className="num">{money(p.revenue)}</td>
              <td className="doc-bar-col">
                <span className="doc-inline-bar">
                  <span style={{ width: `${(toNum(p.revenue) / max) * 100}%` }} />
                </span>
                <span className="doc-muted">{pct(p.share_pct)}</span>
              </td>
              <td className="num">{pct(p.margin_pct)}</td>
              <td>
                <span className={`doc-abc doc-abc--${p.abc.toLowerCase()}`}>{p.abc}</span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </DocSection>
  );
}

type Urgency = { rank: number; label: string; tone: "critical" | "warning" };

function urgency(r: StockRow): Urgency | null {
  const stock = toNum(r.stock);
  const cover = r.days_of_cover == null ? null : toNum(r.days_of_cover);
  if (stock <= 0) return { rank: 0, label: t("Sem estoque"), tone: "critical" };
  if (r.below_min) return { rank: 1, label: t("Abaixo do mínimo"), tone: "critical" };
  if (cover != null && cover <= SOON_DAYS) return { rank: 2, label: t("Acaba em ~{n} dia(s)", { n: Math.max(1, Math.round(cover)) }), tone: "warning" };
  return null;
}

function Restock({ rows, days }: { rows: StockRow[]; days: number }) {
  const list = rows
    .map((r) => ({ r, u: urgency(r) }))
    .filter((x): x is { r: StockRow; u: Urgency } => x.u != null)
    .sort((a, b) => a.u.rank - b.u.rank || toNum(a.r.days_of_cover) - toNum(b.r.days_of_cover))
    .slice(0, 15);
  return (
    <DocSection
      title={t("Precisa repor")}
      note={t("Sem estoque, abaixo do mínimo ou acabando em até {soon} dias no ritmo de vendas do período. A sugestão cobre {cover} dias de venda (ou o mínimo, se for maior).", {
        soon: SOON_DAYS,
        cover: COVER_DAYS,
      })}
    >
      {list.length === 0 ? (
        <p className="doc-ok">✓ {t("Nada para repor agora: o estoque cobre as vendas.")}</p>
      ) : (
        <table className="doc-table">
          <thead>
            <tr>
              <th>{t("Produto")}</th>
              <th>{t("Situação")}</th>
              <th className="num">{t("Estoque")}</th>
              <th className="num">{t("Mínimo")}</th>
              <th className="num">{t("Vendido no período")}</th>
              <th className="num">{t("Sugestão de compra")}</th>
            </tr>
          </thead>
          <tbody>
            {list.map(({ r, u }) => {
              const perDay = toNum(r.sold_qty) / Math.max(1, days);
              const need = Math.max(toNum(r.min_stock), perDay * COVER_DAYS) - toNum(r.stock);
              return (
                <tr key={r.product_id}>
                  <td>
                    {r.name}
                    <span className="doc-muted"> · {r.code}</span>
                  </td>
                  <td>
                    <span className={`doc-status doc-status--${u.tone}`}>
                      {u.tone === "critical" ? "●" : "▲"} {u.label}
                    </span>
                  </td>
                  <td className="num">
                    {qty(r.stock)} {r.unit}
                  </td>
                  <td className="num">{qty(r.min_stock)}</td>
                  <td className="num">{qty(r.sold_qty)}</td>
                  <td className="num">
                    <strong>{need > 0 ? `${qty(Math.ceil(need))} ${r.unit}` : "—"}</strong>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </DocSection>
  );
}

function Stalled({ rows }: { rows: StockRow[] }) {
  const list = rows
    .filter((r) => toNum(r.stock) > 0 && toNum(r.sold_qty) === 0)
    .sort((a, b) => toNum(b.cost_value) - toNum(a.cost_value))
    .slice(0, 10);
  if (!list.length) return null;
  const total = list.reduce((s, r) => s + toNum(r.cost_value), 0);
  return (
    <DocSection
      title={t("Parados no estoque")}
      note={t("Não venderam nada no período e seguram {total} em custo. Vale fazer promoção, combo ou parar de comprar.", { total: money(total) })}
    >
      <table className="doc-table">
        <thead>
          <tr>
            <th>{t("Produto")}</th>
            <th className="num">{t("Estoque")}</th>
            <th className="num">{t("Valor (custo)")}</th>
            <th className="num">{t("Valor (venda)")}</th>
          </tr>
        </thead>
        <tbody>
          {list.map((r) => (
            <tr key={r.product_id}>
              <td>
                {r.name}
                <span className="doc-muted"> · {r.code}</span>
              </td>
              <td className="num">
                {qty(r.stock)} {r.unit}
              </td>
              <td className="num">{money(r.cost_value)}</td>
              <td className="num">{money(r.price_value)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </DocSection>
  );
}

function Payments({ sales }: { sales: SalesSummary }) {
  const rows = [...sales.by_payment].sort((a, b) => toNum(b.total) - toNum(a.total));
  const max = Math.max(1, ...rows.map((r) => toNum(r.total)));
  return (
    <DocSection title={t("Formas de pagamento")}>
      {rows.length === 0 ? (
        <p className="doc-note">{t("Sem vendas no período.")}</p>
      ) : (
        <table className="doc-table">
          <tbody>
            {rows.map((r) => (
              <tr key={r.method}>
                <td>{PAYMENT_LABEL[r.method] ?? r.method}</td>
                <td className="doc-bar-col">
                  <span className="doc-inline-bar">
                    <span style={{ width: `${(toNum(r.total) / max) * 100}%` }} />
                  </span>
                </td>
                <td className="num">{money(r.total)}</td>
                <td className="num doc-muted">{pct(r.share_pct)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </DocSection>
  );
}

function Sellers({ sellers }: { sellers: SellerRow[] }) {
  const top = [...sellers].sort((a, b) => toNum(b.total) - toNum(a.total)).slice(0, 6);
  return (
    <DocSection title={t("Vendedores")}>
      {top.length === 0 ? (
        <p className="doc-note">{t("Sem vendas no período.")}</p>
      ) : (
        <table className="doc-table">
          <thead>
            <tr>
              <th>{t("Vendedor")}</th>
              <th className="num">{t("Vendas")}</th>
              <th className="num">{t("Total")}</th>
            </tr>
          </thead>
          <tbody>
            {top.map((s) => (
              <tr key={s.seller_id}>
                <td>{s.name}</td>
                <td className="num">{int(s.count)}</td>
                <td className="num">{money(s.total)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </DocSection>
  );
}
