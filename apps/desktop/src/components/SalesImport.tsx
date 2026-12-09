import { open } from "@tauri-apps/plugin-dialog";
import { useState } from "react";

import { ApiError } from "../services/api";
import { sheetApi } from "../services/endpoints";
import { tzOffset } from "../services/format";
import type { ImportPreview, SalesImportField, SalesImportResult } from "../services/types";
import { Notice } from "./Notice";
import { t } from "../i18n";

const errorText = (e: unknown, fallback: string) => (e instanceof ApiError ? e.message : fallback);

const LABEL: Record<SalesImportField, string> = {
  product: t("Produto (código, código de barras ou nome) *"),
  qty: t("Quantidade"),
  unit_price: t("Preço unitário"),
  discount: t("Desconto do item"),
  sale_ref: t("Nº da venda (junta os itens)"),
  date: t("Data da venda"),
  payment: t("Forma de pagamento"),
  customer: t("Cliente (nome)"),
  customer_document: t("CPF/CNPJ do cliente"),
  seller: t("Vendedor (nome ou e-mail)"),
  notes: t("Observação"),
};

/**
 * Importa vendas de planilha. Cada venda entra como se tivesse sido feita no caixa:
 * baixa o estoque e lança no financeiro.
 */
export function SalesImportWizard({ onDone }: { onDone: (r: SalesImportResult) => Promise<void> }) {
  const [path, setPath] = useState<string | null>(null);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [mapping, setMapping] = useState<Partial<Record<SalesImportField, number>>>({});
  const [result, setResult] = useState<SalesImportResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function choose() {
    let file: string | string[] | null;
    try {
      file = await open({
        multiple: false,
        directory: false,
        filters: [{ name: t("Planilhas"), extensions: ["xlsx", "xls", "ods", "csv"] }],
      });
    } catch {
      setError(t("Não foi possível abrir a janela para escolher o arquivo."));
      return;
    }
    if (typeof file !== "string") return;
    setError(null);
    setResult(null);
    try {
      const p = await sheetApi.preview(file, "sales");
      setPath(file);
      setPreview(p);
      setMapping(p.suggested as Partial<Record<SalesImportField, number>>);
    } catch (e) {
      setError(errorText(e, t("Não foi possível ler o arquivo.")));
    }
  }

  async function run() {
    if (!path) return;
    setBusy(true);
    setError(null);
    try {
      const r = await sheetApi.importSales({ path, mapping, tz_offset_minutes: tzOffset() });
      setResult(r);
      await onDone(r);
    } catch (e) {
      setError(errorText(e, t("Não foi possível importar.")));
    } finally {
      setBusy(false);
    }
  }

  if (result) {
    return (
      <div className="stack">
        <Notice tone="success">
          {t("{sales} venda(s) importada(s) com {items} item(ns).", { sales: result.sales, items: result.items })}
          {result.customers_created > 0 && t(" {customers_created} cliente(s) novo(s) cadastrado(s).", { customers_created: result.customers_created })}
          {result.skipped > 0 && t(" {skipped} venda(s) ignorada(s) por já terem sido importadas.", { skipped: result.skipped })}
        </Notice>
        {result.errors.length > 0 && (
          <>
            <p>
              <strong>{t("{length} venda(s) não importada(s):", { length: result.errors.length })}</strong>
            </p>
            <ul className="plain-list small">
              {result.errors.slice(0, 50).map((e) => (
                <li key={e.row}>
                  {t("Linha {row}: {message}", { row: e.row, message: e.message })}
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    );
  }

  return (
    <div className="stack">
      {error && <Notice tone="error">{error}</Notice>}
      <p className="muted">
        {t("Uma linha por item. Linhas com o mesmo nº da venda viram uma venda só; sem essa coluna, cada linha é uma venda. Cada venda baixa o estoque e entra no financeiro (fiado vira conta a receber). Clientes que não existirem são cadastrados. Importar o mesmo arquivo de novo não duplica as vendas que têm nº.")}
      </p>
      <div className="row">
        <button type="button" className="btn btn--ghost" onClick={() => void choose()}>
          {path ? t("Escolher outro arquivo") : t("Escolher arquivo…")}
        </button>
        {path && (
          <span className="muted small">
            {t("{valor} · {total_rows} linha(s)", { valor: path.split(/[\\/]/).pop(), total_rows: preview?.total_rows })}
          </span>
        )}
      </div>

      {preview && (
        <>
          <h3>{t("Qual coluna é cada informação?")}</h3>
          <div className="form-grid">
            {(Object.keys(LABEL) as SalesImportField[]).map((f) => (
              <div className="field" key={f}>
                <label htmlFor={`sale-map-${f}`}>{LABEL[f]}</label>
                <select
                  id={`sale-map-${f}`}
                  value={mapping[f] ?? ""}
                  onChange={(e) => {
                    const next = { ...mapping };
                    if (e.target.value === "") delete next[f];
                    else next[f] = Number(e.target.value);
                    setMapping(next);
                  }}
                >
                  <option value="">{t("(não importar)")}</option>
                  {preview.headers.map((h, i) => (
                    <option key={i} value={i}>
                      {h || t("Coluna {v0}", { v0: i + 1 })}
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </div>
          <p className="muted small">
            {t("Sem quantidade, vale 1; sem preço, o do cadastro; sem data, agora; sem pagamento, dinheiro; sem vendedor, você.")}
          </p>
          <div className="table-wrap">
            <table className="table small">
              <thead>
                <tr>
                  {preview.headers.map((h, i) => (
                    <th key={i}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {preview.sample.slice(0, 5).map((r, i) => (
                  <tr key={i}>
                    {preview.headers.map((_, j) => (
                      <td key={j}>{r[j]}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="row row--end">
            <button className="btn btn--primary" disabled={busy || mapping.product == null} onClick={() => void run()}>
              {busy ? t("Importando…") : t("Importar {total_rows} linha(s)", { total_rows: preview.total_rows })}
            </button>
          </div>
        </>
      )}
    </div>
  );
}
