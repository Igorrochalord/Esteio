import { open } from "@tauri-apps/plugin-dialog";
import { useState, type ReactNode } from "react";

import { ApiError } from "../services/api";
import { sheetApi } from "../services/endpoints";
import type { ImportPreview, ImportResult } from "../services/types";
import { Notice } from "./Notice";
import { t } from "../i18n";

export interface ImportFieldSpec {
  key: string;
  label: string;
  required?: boolean;
}

const errorText = (e: unknown, fallback: string) => (e instanceof ApiError ? e.message : fallback);

/**
 * Assistente de importação de planilha (cadastros): escolher arquivo, dizer qual coluna é
 * cada informação, importar e ver o que entrou e o que ficou de fora (com a linha).
 */
export function SheetImportWizard({
  kind,
  fields,
  intro,
  extra,
  ready = true,
  createdText,
  run,
  onDone,
}: {
  kind: "people" | "customers";
  fields: ImportFieldSpec[];
  intro: ReactNode;
  /** campos extras do formulário (ex.: senha provisória) */
  extra?: ReactNode;
  /** os campos extras estão preenchidos? */
  ready?: boolean;
  createdText: (r: ImportResult) => string;
  run: (path: string, mapping: Record<string, number>) => Promise<ImportResult>;
  onDone: () => Promise<void> | void;
}) {
  const [path, setPath] = useState<string | null>(null);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [mapping, setMapping] = useState<Record<string, number>>({});
  const [result, setResult] = useState<ImportResult | null>(null);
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
      const p = await sheetApi.preview(file, kind);
      setPath(file);
      setPreview(p);
      setMapping(p.suggested as Record<string, number>);
    } catch (e) {
      setError(errorText(e, t("Não foi possível ler o arquivo.")));
    }
  }

  async function importNow() {
    if (!path) return;
    setBusy(true);
    setError(null);
    try {
      const r = await run(path, mapping);
      setResult(r);
      await onDone();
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
          {createdText(result)}
          {result.skipped > 0 && t(" {skipped} ignorado(s) por já estarem cadastrados.", { skipped: result.skipped })}
        </Notice>
        {result.errors.length > 0 && (
          <>
            <p>
              <strong>{t("{length} linha(s) não importada(s):", { length: result.errors.length })}</strong>
            </p>
            <ul className="plain-list small">
              {result.errors.slice(0, 50).map((e) => (
                <li key={e.row}>{t("Linha {row}: {message}", { row: e.row, message: e.message })}</li>
              ))}
            </ul>
          </>
        )}
      </div>
    );
  }

  const missing = fields.some((f) => f.required && mapping[f.key] == null);
  return (
    <div className="stack">
      {error && <Notice tone="error">{error}</Notice>}
      <p className="muted">{intro}</p>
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
            {fields.map((f) => (
              <div className="field" key={f.key}>
                <label htmlFor={`${kind}-map-${f.key}`}>
                  {f.label}
                  {f.required && " *"}
                </label>
                <select
                  id={`${kind}-map-${f.key}`}
                  value={mapping[f.key] ?? ""}
                  onChange={(e) => {
                    const next = { ...mapping };
                    if (e.target.value === "") delete next[f.key];
                    else next[f.key] = Number(e.target.value);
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
          {extra}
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
            <button className="btn btn--primary" disabled={busy || missing || !ready} onClick={() => void importNow()}>
              {busy ? t("Importando…") : t("Importar {total_rows} linha(s)", { total_rows: preview.total_rows })}
            </button>
          </div>
        </>
      )}
    </div>
  );
}
