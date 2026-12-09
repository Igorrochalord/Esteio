import { useState, type FormEvent } from "react";

import { Dialog } from "../components/Dialog";
import { Field } from "../components/Field";
import { Notice } from "../components/Notice";
import { SheetImportWizard } from "../components/SheetImport";
import { save } from "@tauri-apps/plugin-dialog";
import { useAsync } from "../hooks/useAsync";
import { useAuth } from "../hooks/useAuth";
import { ApiError } from "../services/api";
import { sheetApi, usersApi } from "../services/endpoints";
import { isoDay } from "../services/format";
import { formatDateTime, ROLE_LABEL } from "../services/labels";
import type { Role, User } from "../services/types";
import { t } from "../i18n";

type AssignableRole = Exclude<Role, "owner">;

export function UsersPage() {
  const { me, can } = useAuth();
  const canManage = can("users", "manage");
  const { data: users, error, loading, reload } = useAsync(usersApi.list);
  const [creating, setCreating] = useState(false);
  const [resetting, setResetting] = useState<User | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [tempPassword, setTempPassword] = useState("segredo2026");

  /** Mesmas colunas da tabela; a planilha volta pela importação. */
  async function exportXlsx() {
    setActionError(null);
    setNotice(null);
    let path: string | null;
    try {
      path = await save({
        defaultPath: `${t("Pessoas")}-${isoDay(new Date())}.xlsx`,
        filters: [{ name: t("Planilha do Excel"), extensions: ["xlsx"] }],
      });
    } catch {
      setActionError(t("Não foi possível abrir a janela para escolher onde salvar a planilha."));
      return;
    }
    if (!path) return;
    if (!/\.xlsx$/i.test(path)) path += ".xlsx";
    const text = (label: string) => ({ label, kind: "text" as const });
    try {
      await sheetApi.exportXlsx(path, [
        {
          name: t("Pessoas"),
          columns: [text(t("Nome")), text(t("E-mail")), text(t("Papel")), text(t("Último acesso")), text(t("Situação"))],
          rows: members.map((u) => [
            u.name,
            u.email,
            ROLE_LABEL[u.role],
            u.last_login_at ? formatDateTime(u.last_login_at) : "",
            u.is_active ? t("Ativo") : t("Desativado"),
          ]),
        },
      ]);
      setNotice(t("Exportado: {path}", { path }));
    } catch (e) {
      setActionError(e instanceof ApiError ? e.message : t("Não foi possível exportar."));
    }
  }

  async function act(action: () => Promise<unknown>, done: string) {
    setActionError(null);
    setNotice(null);
    try {
      await action();
      setNotice(done);
      await reload();
    } catch (e) {
      setActionError(e instanceof ApiError ? e.message : t("Não foi possível salvar."));
    }
  }

  const change = (user: User, patch: { role?: AssignableRole; is_active?: boolean }, done: string) =>
    act(() => usersApi.update(user.id, patch), done);

  const pending = users?.filter((u) => u.pending) ?? [];
  const members = users?.filter((u) => !u.pending) ?? [];
  const canReset = (u: User) =>
    canManage && u.id !== me?.user.id && (u.role !== "owner" || me?.user.role === "owner");

  return (
    <div className="page">
      <header className="page-header">
        <div>
          <h1>{t("Pessoas")}</h1>
          <p className="muted">{t("Quem acessa o sistema e o que cada um pode fazer.")}</p>
        </div>
        <div className="row">
          <button className="btn btn--ghost" onClick={() => void exportXlsx()} disabled={!members.length}>
            {t("Exportar Excel")}
          </button>
          {canManage && (
            <button className="btn btn--ghost" onClick={() => setImporting(true)}>
              {t("Importar planilha")}
            </button>
          )}
          {canManage && (
            <button className="btn btn--primary" onClick={() => setCreating(true)}>
              {t("Adicionar pessoa")}
            </button>
          )}
        </div>
      </header>

      {(error || actionError) && <Notice tone="error">{error ?? actionError}</Notice>}
      {notice && <Notice tone="success">{notice}</Notice>}

      {canManage && pending.length > 0 && (
        <section className="panel panel--attention" aria-labelledby="pending-title">
          <h2 id="pending-title">{t("Aguardando aprovação ({length})", { length: pending.length })}</h2>
          <p className="muted">
            {t("Estas pessoas pediram acesso pela tela de entrada. Escolha o papel e aprove, ou recuse.")}
          </p>
          <ul className="pending-list">
            {pending.map((u) => (
              <PendingRow key={u.id} user={u}
                onApprove={(role) => act(() => usersApi.approve(u.id, role),
                  t("{name} foi aprovado como {v2}.", { name: u.name, v2: ROLE_LABEL[role].toLowerCase() }))}
                onReject={() => act(() => usersApi.reject(u.id), t("O pedido de {name} foi recusado.", { name: u.name }))} />
            ))}
          </ul>
        </section>
      )}

      {loading && !users ? (
        <p className="muted">{t("Carregando…")}</p>
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>{t("Nome")}</th>
                <th>{t("E-mail")}</th>
                <th>{t("Papel")}</th>
                <th>{t("Último acesso")}</th>
                <th>{t("Situação")}</th>
                {canManage && <th aria-label={t("Ações")} />}
              </tr>
            </thead>
            <tbody>
              {members.map((u) => {
                const locked = u.role === "owner" || u.id === me?.user.id || !canManage;
                return (
                  <tr key={u.id} className={u.is_active ? "" : "is-inactive"}>
                    <td>{u.name}</td>
                    <td>{u.email}</td>
                    <td>
                      {locked ? (
                        ROLE_LABEL[u.role]
                      ) : (
                        <select aria-label={t("Papel de {name}", { name: u.name })} value={u.role}
                          onChange={(e) => void change(u, { role: e.target.value as AssignableRole },
                            t("{name} agora é {v2}.", { name: u.name, v2: ROLE_LABEL[e.target.value as Role].toLowerCase() }))}>
                          <option value="admin">{ROLE_LABEL.admin}</option>
                          <option value="user">{ROLE_LABEL.user}</option>
                        </select>
                      )}
                    </td>
                    <td className="num">{formatDateTime(u.last_login_at)}</td>
                    <td>
                      <span className={`status ${u.is_active ? "status--on" : "status--off"}`}>
                        {u.is_active ? t("Ativo") : t("Desativado")}
                      </span>
                    </td>
                    {canManage && (
                      <td className="actions">
                        {canReset(u) && (
                          <button className="btn btn--ghost" onClick={() => setResetting(u)}>
                            {t("Redefinir senha")}
                          </button>
                        )}
                        {!locked && (
                          <button className="btn btn--ghost"
                            onClick={() => void change(u, { is_active: !u.is_active },
                              u.is_active ? t("{name} foi desativado.", { name: u.name }) : t("{name} foi reativado.", { name: u.name }))}>
                            {u.is_active ? t("Desativar") : t("Reativar")}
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

      <Dialog open={!!resetting} title={t("Redefinir senha de {v0}", { v0: resetting?.name ?? "" })}
        onClose={() => setResetting(null)}>
        {resetting && (
          <ResetPasswordForm user={resetting}
            onDone={() => {
              setNotice(t("Senha de {name} redefinida. Repasse a senha provisória para a pessoa.", { name: resetting.name }));
              setResetting(null);
            }} />
        )}
      </Dialog>

      <Dialog wide open={importing} title={t("Importar pessoas de planilha")} onClose={() => setImporting(false)}>
        {importing && (
          <SheetImportWizard
            kind="people"
            fields={[
              { key: "name", label: t("Nome"), required: true },
              { key: "email", label: t("E-mail"), required: true },
              { key: "role", label: t("Papel") },
              { key: "status", label: t("Situação") },
            ]}
            intro={t("Uma linha por pessoa, no formato da planilha exportada daqui (Nome, E-mail, Papel, Último acesso, Situação). Papel: Administrador ou Usuário (vazio = Usuário). Quem já está cadastrado (mesmo e-mail) é ignorado.")}
            extra={
              <Field label={t("Senha provisória de todos")} type="text" required minLength={8} autoComplete="off"
                hint={t("Cada pessoa entra com esta senha e é obrigada a criar a sua no primeiro acesso.")}
                value={tempPassword} onChange={(e) => setTempPassword(e.target.value)} />
            }
            ready={tempPassword.length >= 8}
            createdText={(r) =>
              t("{created} pessoa(s) importada(s). Senha provisória: {password}", { created: r.created, password: tempPassword })
            }
            run={(path, mapping) => sheetApi.importPeople({ path, mapping, password: tempPassword })}
            onDone={reload}
          />
        )}
      </Dialog>

      <Dialog open={creating} title={t("Adicionar pessoa")} onClose={() => setCreating(false)}>
        {creating && (
          <CreateUserForm
            onCreated={async (u) => {
              setCreating(false);
              setNotice(t("{name} foi adicionado. Envie a senha provisória para o primeiro acesso.", { name: u.name }));
              await reload();
            }}
          />
        )}
      </Dialog>
    </div>
  );
}

function CreateUserForm({ onCreated }: { onCreated: (u: User) => void | Promise<void> }) {
  const [form, setForm] = useState({ name: "", email: "", password: "", role: "user" as AssignableRole });
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setFields({});
    try {
      await onCreated(await usersApi.create(form));
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
        setFields(err.fields);
      } else setError(t("Não foi possível adicionar."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="stack" onSubmit={submit}>
      {error && <Notice tone="error">{error}</Notice>}
      <Field label={t("Nome")} required minLength={2} autoFocus value={form.name} error={fields.name}
        onChange={(e) => setForm({ ...form, name: e.target.value })} />
      <Field label={t("E-mail")} type="email" required value={form.email} error={fields.email}
        onChange={(e) => setForm({ ...form, email: e.target.value })} />
      <Field label={t("Senha provisória")} type="text" required minLength={8} autoComplete="off"
        hint={t("Mínimo de 8 caracteres. Repasse para a pessoa.")} value={form.password} error={fields.password}
        onChange={(e) => setForm({ ...form, password: e.target.value })} />
      <div className="field">
        <label htmlFor="new-role">{t("Papel")}</label>
        <select id="new-role" value={form.role}
          onChange={(e) => setForm({ ...form, role: e.target.value as AssignableRole })}>
          <option value="user">{t("{user}: usa os módulos do dia a dia", { user: ROLE_LABEL.user })}</option>
          <option value="admin">{t("{admin}: também gerencia pessoas e a empresa", { admin: ROLE_LABEL.admin })}</option>
        </select>
      </div>
      <div className="row row--end">
        <button className="btn btn--primary" disabled={busy}>
          {busy ? t("Adicionando…") : t("Adicionar pessoa")}
        </button>
      </div>
    </form>
  );
}

function PendingRow({ user, onApprove, onReject }: {
  user: User;
  onApprove: (role: AssignableRole) => Promise<void>;
  onReject: () => Promise<void>;
}) {
  const [role, setRole] = useState<AssignableRole>("user");
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } finally {
      setBusy(false);
    }
  };
  return (
    <li className="pending-row">
      <div>
        <strong>{user.name}</strong>
        <span className="muted"> {t("· {email} · pedido em {created_at}", { email: user.email, created_at: formatDateTime(user.created_at) })}</span>
      </div>
      <div className="row">
        <select aria-label={t("Papel de {name}", { name: user.name })} value={role}
          onChange={(e) => setRole(e.target.value as AssignableRole)}>
          <option value="user">{ROLE_LABEL.user}</option>
          <option value="admin">{ROLE_LABEL.admin}</option>
        </select>
        <button className="btn btn--primary" disabled={busy} onClick={() => void run(() => onApprove(role))}>
          {t("Aprovar")}
        </button>
        <button className="btn btn--ghost" disabled={busy} onClick={() => void run(onReject)}>
          {t("Recusar")}
        </button>
      </div>
    </li>
  );
}

function ResetPasswordForm({ user, onDone }: { user: User; onDone: () => void }) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await usersApi.resetPassword(user.id, password);
      onDone();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t("Não foi possível redefinir a senha."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="stack" onSubmit={submit}>
      {error && <Notice tone="error">{error}</Notice>}
      <Field label={t("Nova senha provisória")} type="text" required minLength={8} autoComplete="off" autoFocus
        hint={t("Mínimo de 8 caracteres. A senha antiga deixa de funcionar.")} value={password}
        onChange={(e) => setPassword(e.target.value)} />
      <div className="row row--end">
        <button className="btn btn--primary" disabled={busy}>
          {busy ? t("Salvando…") : t("Redefinir senha")}
        </button>
      </div>
    </form>
  );
}
