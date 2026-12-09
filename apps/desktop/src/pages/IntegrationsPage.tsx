import { ask } from "@tauri-apps/plugin-dialog";
import {
  CheckCircle2,
  CircleAlert,
  Clock,
  FileText,
  Plug,
  QrCode,
  RefreshCw,
  Send,
  Store,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useId, useState, type FormEvent } from "react";

import { StatTile } from "../components/charts";
import { ConnectionPill } from "../components/ConnectionStatus";
import { Dialog } from "../components/Dialog";
import { Field } from "../components/Field";
import { Notice } from "../components/Notice";
import { useAsync } from "../hooks/useAsync";
import { useAuth } from "../hooks/useAuth";
import { ApiError } from "../services/api";
import { integrationsApi } from "../services/endpoints";
import { formatDateTime, JOB_KIND_LABEL } from "../services/labels";
import type { IntegrationCatalogItem, IntegrationKind, JobStatus } from "../services/types";
import { t } from "../i18n";

const KIND_ICON: Record<IntegrationKind, LucideIcon> = {
  pix: QrCode,
  nfse: FileText,
  marketplace: Store,
  other: Plug,
};

const JOB_STATUS: Record<JobStatus, { label: string; tone: string }> = {
  pending: { label: t("Na fila"), tone: "tag--warn" },
  running: { label: t("Enviando"), tone: "tag--info" },
  done: { label: t("Concluído"), tone: "tag--ok" },
  failed: { label: t("Falhou"), tone: "tag--danger" },
  canceled: { label: t("Cancelado"), tone: "" },
};

const FILTERS: { value: JobStatus | ""; label: string }[] = [
  { value: "", label: t("Todos") },
  { value: "pending", label: t("Na fila") },
  { value: "failed", label: t("Com falha") },
  { value: "done", label: t("Concluídos") },
];

function statusOf(item: IntegrationCatalogItem): { label: string; tone: string } {
  const i = item.integration;
  if (!item.available) return { label: t("Em breve{v0}", { v0: item.phase ? ` · fase ${item.phase}` : "" }), tone: "" };
  if (!i) return { label: t("Não configurada"), tone: "" };
  if (!i.secrets_readable) return { label: t("Informe as credenciais de novo"), tone: "tag--warn" };
  if (!i.enabled) return { label: t("Desativada"), tone: "" };
  if (i.status === "ok") return { label: t("Conectada"), tone: "tag--ok" };
  if (i.status === "error") return { label: t("Com erro"), tone: "tag--danger" };
  return { label: t("Ainda não testada"), tone: "tag--warn" };
}

function errorText(e: unknown, fallback: string) {
  return e instanceof ApiError ? e.message : fallback;
}

export function IntegrationsPage() {
  const { can } = useAuth();
  const manage = can("integrations", "manage");
  const catalog = useAsync(integrationsApi.catalog);
  const summary = useAsync(integrationsApi.summary);
  const [filter, setFilter] = useState<JobStatus | "">("");
  const jobs = useAsync(() => integrationsApi.jobs(filter), [filter]);
  const [editing, setEditing] = useState<IntegrationCatalogItem | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const reloadAll = async () => {
    await Promise.all([catalog.reload(), summary.reload(), jobs.reload()]);
  };

  // a fila anda sozinha em segundo plano: atualiza a tela de tempos em tempos
  useEffect(() => {
    const timer = window.setInterval(() => {
      void summary.reload();
      void jobs.reload();
    }, 20_000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filter]);

  async function run(action: () => Promise<string | null>, fallback: string) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const done = await action();
      if (done) setNotice(done);
      await reloadAll();
    } catch (e) {
      setError(errorText(e, fallback));
    } finally {
      setBusy(false);
    }
  }

  const testConnection = (provider: string) =>
    run(async () => {
      const out = await integrationsApi.test(provider);
      if (out.status === "ok") return t("Conexão funcionando. {v1}", { v1: out.status_detail ?? "" }).trim();
      setError(out.status_detail ?? t("A conexão não funcionou."));
      return null;
    }, t("Não foi possível testar a conexão."));

  const runNow = () =>
    run(async () => {
      const r = await integrationsApi.runNow();
      if (r.ran === 0) return t("Nada pendente para enviar agora.");
      const parts = [
        r.done && t("{done} concluído(s)", { done: r.done }),
        r.waiting && `${r.waiting} aguardando`,
        r.retrying && t("{retrying} sem resposta (vamos tentar de novo)", { retrying: r.retrying }),
        r.failed && t("{failed} com falha", { failed: r.failed }),
      ].filter(Boolean);
      return t("Fila processada: {v1}.", { v1: parts.join(", ") });
    }, t("Não foi possível processar a fila."));

  const s = summary.data;

  return (
    <div className="page">
      <header className="page-header">
        <div>
          <h1>{t("Integrações")}</h1>
          <p className="muted">
            {t("Conecte o sistema a serviços on-line (PIX, nota fiscal, lojas virtuais). Sem internet, tudo continua funcionando: o que precisa ser enviado espera na fila e segue sozinho quando a conexão voltar.")}
          </p>
        </div>
        <div className="row">
          <ConnectionPill />
          {manage && (
            <button className="btn btn--ghost" disabled={busy} onClick={() => void runNow()}>
              <Send size={16} aria-hidden />{" "}{t("Enviar agora")}
            </button>
          )}
        </div>
      </header>

      {error && <Notice tone="error">{error}</Notice>}
      {catalog.error && <Notice tone="error">{catalog.error}</Notice>}
      {notice && <Notice tone="success">{notice}</Notice>}

      <div className="stats">
        <StatTile label={t("Na fila")} icon={<Clock size={15} aria-hidden />} value={String(s ? s.pending + s.running : "—")}
          hint={t("aguardando internet ou resposta")} />
        <StatTile label={t("Com falha")} icon={<CircleAlert size={15} aria-hidden />} value={String(s?.failed ?? "—")}
          tone={s && s.failed > 0 ? "warn" : undefined} hint={s && s.failed > 0 ? t("precisa da sua atenção") : t("tudo certo")} />
        <StatTile label={t("Integrações ativas")} icon={<Plug size={15} aria-hidden />} value={String(s?.enabled_integrations ?? "—")} />
        <StatTile label={t("Último envio concluído")} icon={<CheckCircle2 size={15} aria-hidden />}
          value={s?.last_success_at ? formatDateTime(s.last_success_at) : "—"} />
      </div>

      <section className="stack">
        <h2>{t("Serviços")}</h2>
        <div className="integration-cards">
          {catalog.data?.map((item) => {
            const Icon = KIND_ICON[item.kind];
            const st = statusOf(item);
            return (
              <article key={item.id} className={item.available ? "integration-card" : "integration-card is-soon"}>
                <div className="integration-card-top">
                  <span className="quick-icon" aria-hidden>
                    <Icon size={20} />
                  </span>
                  <span className={`tag ${st.tone}`}>{st.label}</span>
                </div>
                <h3>{item.name}</h3>
                <p className="muted small">{item.description}</p>
                {item.integration?.status_detail && (
                  <p className="small">{item.integration.status_detail}</p>
                )}
                {item.available && manage && (
                  <div className="row">
                    <button className="btn btn--primary" disabled={busy} onClick={() => setEditing(item)}>
                      {item.integration ? t("Configurar") : t("Conectar")}
                    </button>
                    {item.integration && (
                      <button className="btn btn--ghost" disabled={busy} onClick={() => void testConnection(item.id)}>
                        <RefreshCw size={15} aria-hidden />{" "}{t("Testar conexão")}
                      </button>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      </section>

      <section className="stack">
        <div className="row row--fill">
          <h2>{t("Fila de envios")}</h2>
          <div className="tabs" role="tablist" aria-label={t("Filtrar fila")}>
            {FILTERS.map((f) => (
              <button key={f.value} role="tab" aria-selected={filter === f.value}
                className={filter === f.value ? "tab is-on" : "tab"} onClick={() => setFilter(f.value)}>
                {f.label}
              </button>
            ))}
          </div>
        </div>
        {jobs.data && jobs.data.length === 0 ? (
          <p className="muted">{t("Nada por aqui. Quando uma venda, nota ou pedido precisar falar com um serviço on-line, aparece nesta lista.")}</p>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>{t("Quando")}</th>
                  <th>{t("Serviço")}</th>
                  <th>{t("O quê")}</th>
                  <th>{t("Situação")}</th>
                  <th>{t("Detalhe")}</th>
                  {manage && <th className="actions" aria-label={t("Ações")} />}
                </tr>
              </thead>
              <tbody>
                {jobs.data?.map((j) => {
                  const st = JOB_STATUS[j.status];
                  const name = catalog.data?.find((c) => c.id === j.provider)?.name ?? j.provider;
                  return (
                    <tr key={j.id}>
                      <td className="num nowrap">{formatDateTime(j.created_at)}</td>
                      <td>{name}</td>
                      <td>{JOB_KIND_LABEL[j.kind] ?? j.kind}</td>
                      <td>
                        <span className={`tag ${st.tone}`}>{st.label}</span>
                      </td>
                      <td className="small">
                        {j.last_error ?? ""}
                        {j.status === "pending" && j.attempts > 0 && (
                          <span className="muted">{" "}{t("· nova tentativa {next_run_at}", { next_run_at: formatDateTime(j.next_run_at) })}</span>
                        )}
                      </td>
                      {manage && (
                        <td className="actions nowrap">
                          {j.status === "failed" && (
                            <button className="btn btn--ghost" disabled={busy}
                              onClick={() => void run(async () => { await integrationsApi.retry(j.id); return t("Voltou para a fila."); }, t("Não foi possível repetir."))}>
                              {t("Tentar de novo")}
                            </button>
                          )}
                          {(j.status === "failed" || j.status === "pending") && (
                            <button className="btn btn--ghost" disabled={busy}
                              onClick={() => void run(async () => { await integrationsApi.cancel(j.id); return t("Envio cancelado."); }, t("Não foi possível cancelar."))}>
                              {t("Cancelar")}
                            </button>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {editing && (
        <ConfigureDialog
          item={editing}
          onClose={() => setEditing(null)}
          onSaved={async (message) => {
            setEditing(null);
            setNotice(message);
            await reloadAll();
          }}
        />
      )}
    </div>
  );
}

function ConfigureDialog({
  item,
  onClose,
  onSaved,
}: {
  item: IntegrationCatalogItem;
  onClose: () => void;
  onSaved: (message: string) => Promise<void>;
}) {
  const saved = item.integration;
  const environments = item.sandbox_only ? (["sandbox"] as const) : (["sandbox", "production"] as const);
  const [environment, setEnvironment] = useState<"sandbox" | "production">(saved?.environment ?? "sandbox");
  const [enabled, setEnabled] = useState(saved?.enabled ?? true);
  const [config, setConfig] = useState<Record<string, string>>(() =>
    Object.fromEntries(item.fields.filter((f) => f.kind === "text" || f.kind === "duration").map((f) => [f.key, String(saved?.config[f.key] ?? "")])),
  );
  const [secrets, setSecrets] = useState<Record<string, string>>({});
  const [fields, setFields] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const stored = saved?.secrets_readable ? new Set(saved.secrets_set) : new Set<string>();

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setFields({});
    try {
      await integrationsApi.save({ provider: item.id, environment, enabled, config, secrets });
      let message = t("Integração salva.");
      if (enabled) {
        const out = await integrationsApi.test(item.id);
        message = out.status === "ok"
          ? t("Integração salva e conectada. {v1}", { v1: out.status_detail ?? "" }).trim()
          : t("Integração salva, mas a conexão falhou: {v1}", { v1: out.status_detail ?? "confira os dados" });
      }
      await onSaved(message);
    } catch (err) {
      if (err instanceof ApiError) {
        setFields(err.fields);
        setError(err.message);
      } else {
        setError(t("Não foi possível salvar."));
      }
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    const ok = await ask(t("Remover a integração \"{name}\"? As credenciais são apagadas e os envios pendentes, cancelados.", { name: item.name }), {
      title: t("Remover integração"),
      kind: "warning",
      okLabel: t("Remover"),
      cancelLabel: t("Cancelar"),
    });
    if (!ok) return;
    setBusy(true);
    try {
      await integrationsApi.remove(item.id);
      await onSaved(t("Integração removida."));
    } catch (err) {
      setError(errorText(err, t("Não foi possível remover.")));
      setBusy(false);
    }
  }

  return (
    <Dialog open title={item.name} onClose={onClose}>
      <form className="stack" onSubmit={(e) => void submit(e)}>
        {error && <Notice tone="error">{error}</Notice>}
        {saved && !saved.secrets_readable && (
          <p className="alert alert--warn">
            {t("Os dados de acesso foram salvos em outro computador (por exemplo, numa cópia de segurança restaurada). Por segurança eles não viajam junto: informe-os de novo.")}
          </p>
        )}
        <div className="segmented" role="radiogroup" aria-label={t("Ambiente")}>
          {environments.map((env) => (
            <label key={env} className={environment === env ? "is-on" : undefined}>
              <input type="radio" checked={environment === env} onChange={() => setEnvironment(env)} />
              {env === "sandbox" ? t("Teste") : t("Produção (valendo)")}
            </label>
          ))}
        </div>
        {item.fields.map((f) =>
          f.kind === "file" ? (
            <FileField
              key={f.key}
              label={f.label}
              stored={stored.has(f.key)}
              error={fields[`secrets.${f.key}`]}
              help={f.help}
              onChange={(b64) => setSecrets({ ...secrets, [f.key]: b64 })}
            />
          ) : f.kind === "duration" ? (
            <DurationField
              key={f.key}
              label={f.label}
              value={config[f.key] ?? ""}
              max={f.max}
              onChange={(secs) => setConfig({ ...config, [f.key]: secs })}
              error={fields[`config.${f.key}`]}
              help={f.help}
            />
          ) : f.kind === "secret" ? (
            <Field
              key={f.key}
              label={f.label}
              type="password"
              autoComplete="off"
              value={secrets[f.key] ?? ""}
              placeholder={stored.has(f.key) ? t("•••••••• (guardado; deixe em branco para manter)") : ""}
              onChange={(e) => setSecrets({ ...secrets, [f.key]: e.target.value })}
              error={fields[`secrets.${f.key}`]}
              hint={f.help ?? undefined}
            />
          ) : (
            <Field
              key={f.key}
              label={f.label}
              value={config[f.key] ?? ""}
              onChange={(e) => setConfig({ ...config, [f.key]: e.target.value })}
              error={fields[`config.${f.key}`]}
              hint={f.help ?? undefined}
            />
          ),
        )}
        <label className="check">
          <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
          {t("Ativada")}
        </label>
        {item.oauth && saved && <OAuthSection provider={item.id} onDone={onSaved} />}
        {item.oauth && !saved && (
          <p className="muted small">{t("Depois de salvar, autorize o acesso à sua conta pelo navegador.")}</p>
        )}
        <p className="muted small">
          {t("Os dados de acesso ficam guardados com criptografia neste computador e nunca aparecem no histórico.")}
        </p>
        <div className="row row--end">
          {saved && (
            <button type="button" className="btn btn--ghost" disabled={busy} onClick={() => void remove()}>
              {t("Remover")}
            </button>
          )}
          <button type="submit" className="btn btn--primary" disabled={busy}>
            {busy ? t("Salvando…") : t("Salvar e testar")}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

/**
 * Tempo com unidade: número + segundos/minutos. Guarda sempre em segundos (texto);
 * vazio = padrão do serviço.
 */
function DurationField({
  label,
  value,
  max,
  help,
  error,
  onChange,
}: {
  label: string;
  value: string;
  max: number | null;
  help: string | null;
  error?: string;
  onChange: (secs: string) => void;
}) {
  const id = useId();
  const secs = value.trim() === "" ? null : Number(value);
  // abre em minutos quando o valor salvo é minuto "redondo"
  const [unit, setUnit] = useState<"s" | "min">(() => (secs && secs >= 60 && secs % 60 === 0 ? "min" : "s"));
  const factor = unit === "min" ? 60 : 1;
  const [amount, setAmount] = useState(() => (secs == null || Number.isNaN(secs) ? "" : String(secs / factor)));

  function update(nextAmount: string, nextUnit: "s" | "min") {
    setAmount(nextAmount);
    setUnit(nextUnit);
    const n = Number(nextAmount.replace(",", "."));
    if (nextAmount.trim() === "") onChange("");
    else if (Number.isFinite(n) && n >= 0) onChange(String(Math.round(n * (nextUnit === "min" ? 60 : 1))));
    else onChange(nextAmount);
  }

  const maxAmount = max == null ? undefined : Math.floor(max / factor);
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <div className="duration-field">
        <input
          id={id}
          type="number"
          inputMode="decimal"
          min={0}
          max={maxAmount}
          step={unit === "min" ? 0.5 : 1}
          placeholder={t("Padrão")}
          value={amount}
          aria-invalid={!!error}
          onChange={(e) => update(e.target.value, unit)}
        />
        <div className="segmented" role="radiogroup" aria-label={t("Unidade de {v0}", { v0: label.toLowerCase() })}>
          {(["s", "min"] as const).map((u) => (
            <label key={u} className={unit === u ? "is-on" : undefined}>
              <input type="radio" checked={unit === u} onChange={() => update(amount, u)} />
              {u === "s" ? t("Segundos") : t("Minutos")}
            </label>
          ))}
        </div>
      </div>
      {error ? <p className="field-error">{error}</p> : help ? <p className="field-hint">{help}</p> : null}
    </div>
  );
}

/** Arquivo (ex.: certificado .p12/.pfx) lido no próprio computador e enviado em base64. */
function FileField({
  label,
  stored,
  error,
  help,
  onChange,
}: {
  label: string;
  stored: boolean;
  error?: string;
  help: string | null;
  onChange: (b64: string) => void;
}) {
  const [name, setName] = useState<string | null>(null);
  async function pick(file: File | undefined) {
    if (!file) return;
    const bytes = new Uint8Array(await file.arrayBuffer());
    let bin = "";
    for (const b of bytes) bin += String.fromCharCode(b);
    setName(file.name);
    onChange(btoa(bin));
  }
  return (
    <div className="field">
      <span className="field-label">{label}</span>
      <label className="btn btn--ghost file-btn">
        <input type="file" accept=".p12,.pfx" hidden onChange={(e) => void pick(e.target.files?.[0])} />
        {name ?? (stored ? t("Arquivo guardado · trocar…") : t("Escolher arquivo…"))}
      </label>
      {error ? <p className="field-error">{error}</p> : help ? <p className="field-hint">{help}</p> : null}
    </div>
  );
}

/** Autorização pelo navegador: abre a página do serviço e recebe o código copiado de lá. */
function OAuthSection({ provider, onDone }: { provider: string; onDone: (message: string) => Promise<void> }) {
  const [url, setUrl] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function open() {
    setError(null);
    try {
      setUrl(await integrationsApi.authorize(provider));
    } catch (e) {
      setError(errorText(e, t("Não foi possível abrir a autorização.")));
    }
  }

  async function confirm() {
    setBusy(true);
    setError(null);
    try {
      const out = await integrationsApi.oauthCode(provider, code);
      if (out.status === "ok") await onDone(t("Conta autorizada. {v1}", { v1: out.status_detail ?? "" }).trim());
      else setError(out.status_detail ?? t("A autorização não funcionou."));
    } catch (e) {
      setError(errorText(e, t("Não foi possível confirmar a autorização.")));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="panel panel--inset stack--tight">
      <strong>{t("Autorizar acesso à sua conta")}</strong>
      <p className="muted small">
        {t("1. Clique em Autorizar: o navegador abre a página do serviço. 2. Entre e aceite. 3. Copie o código que aparece no final e cole aqui.")}
      </p>
      {error && <Notice tone="error">{error}</Notice>}
      <div className="row">
        <button type="button" className="btn btn--ghost" onClick={() => void open()}>
          {t("Autorizar no navegador")}
        </button>
      </div>
      {url && (
        <p className="small muted">
          {t("Se o navegador não abriu, copie este endereço:")}{" "}<code style={{ wordBreak: "break-all" }}>{url}</code>
        </p>
      )}
      <Field label={t("Código de autorização")} value={code} onChange={(e) => setCode(e.target.value)} autoComplete="off" />
      <div className="row row--end">
        <button type="button" className="btn btn--primary" disabled={busy || !code.trim()} onClick={() => void confirm()}>
          {t("Confirmar código")}
        </button>
      </div>
    </div>
  );
}
