//! Importação de pessoas (funcionários) de planilha. Aceita a própria planilha exportada da
//! tela Pessoas (Nome, E-mail, Papel, Último acesso, Situação): "Último acesso" é ignorado.
//! Todas entram com a mesma senha provisória e precisam trocá-la no primeiro acesso.

use std::collections::BTreeMap;
use std::path::Path;

use serde::Deserialize;

use crate::audit::{self, Entry};
use crate::error::{CoreError, CoreResult};
use crate::modules::users::repository as users_repo;
use crate::modules::users::service as users;
use crate::permissions::Role;
use crate::security;
use crate::validate;
use crate::Ctx;

use super::models::{ImportResult, RowError};
use super::service::{cell, normalize, parse_yes_no, read_table};

pub const FIELDS: [&str; 4] = ["name", "email", "role", "status"];

pub(super) const ALIASES: [(&str, &[&str]); 4] = [
    ("email", &["e mail", "email", "login", "correo"]),
    (
        "role",
        &[
            "papel", "cargo", "perfil", "funcao", "acesso", "role", "rol",
        ],
    ),
    ("status", &["situacao", "status", "ativo", "estado"]),
    (
        "name",
        &[
            "nome",
            "funcionario",
            "colaborador",
            "pessoa",
            "name",
            "nombre",
        ],
    ),
];

#[derive(Debug, Deserialize)]
pub struct PeopleImportRequest {
    pub path: String,
    /// campo → índice da coluna
    pub mapping: BTreeMap<String, usize>,
    /// senha provisória de todas as pessoas importadas
    pub password: String,
}

/// Papel escrito do jeito que vier; vazio = usuário. O proprietário não é importado.
fn parse_role(raw: Option<&str>) -> Result<Role, String> {
    let Some(raw) = raw else {
        return Ok(Role::User);
    };
    let n = normalize(raw);
    match n.as_str() {
        "administrador" | "administradora" | "admin" | "adm" | "gerente" | "administrator"
        | "administrador a" => Ok(Role::Admin),
        "usuario" | "usuaria" | "user" | "funcionario" | "funcionaria" | "colaborador"
        | "colaboradora" | "vendedor" | "vendedora" | "atendente" | "tecnico" | "tecnica" => {
            Ok(Role::User)
        }
        "proprietario" | "proprietaria" | "dono" | "dona" | "owner" | "propietario" => Err(
            "O proprietário não é importado (só existe um). Use Administrador ou Usuário".into(),
        ),
        _ => Err(format!(
            "Papel desconhecido: \"{raw}\" (use Administrador ou Usuário)"
        )),
    }
}

/// Situação: "Ativo", "Inativo", "Aguardando aprovação" (entra ativo: quem importa aprova).
fn parse_status(raw: Option<&str>) -> Result<bool, String> {
    let Some(raw) = raw else { return Ok(true) };
    if normalize(raw).starts_with("aguardando") {
        return Ok(true);
    }
    parse_yes_no(raw)
        .ok_or_else(|| format!("Situação desconhecida: \"{raw}\" (use Ativo ou Inativo)"))
}

fn row_message(e: &CoreError) -> String {
    match e {
        CoreError::Validation(fields) => fields.values().cloned().collect::<Vec<_>>().join("; "),
        other => other.to_string(),
    }
}

/// Importa numa única transação. E-mail já cadastrado é ignorado (conta em `skipped`).
pub async fn import_people(ctx: &Ctx, req: PeopleImportRequest) -> CoreResult<ImportResult> {
    for need in ["name", "email"] {
        if !req.mapping.contains_key(need) {
            return Err(CoreError::field(
                "mapping",
                "Escolha as colunas do nome e do e-mail",
            ));
        }
    }
    if let Some(bad) = req.mapping.keys().find(|k| !FIELDS.contains(&k.as_str())) {
        return Err(CoreError::field(
            "mapping",
            &format!("Campo desconhecido: {bad}"),
        ));
    }
    let n = req.password.chars().count();
    if !(8..=128).contains(&n) {
        return Err(CoreError::field(
            "password",
            "A senha precisa ter pelo menos 8 caracteres",
        ));
    }
    let rows = read_table(Path::new(&req.path))?;
    // a mesma senha para todas: cifra uma vez só
    let hash = security::hash_password(req.password.clone()).await?;

    let mut result = ImportResult::default();
    let mut tx = ctx.db.begin().await?;
    for (i, row) in rows.iter().enumerate().skip(1) {
        let line = i + 1;
        if row.iter().all(String::is_empty) {
            continue;
        }
        let get = |f: &str| cell(&req.mapping, row, f);
        let name = get("name").unwrap_or_default();
        let email = get("email").unwrap_or_default();
        // já cadastrado (inclusive o proprietário, que vem na planilha exportada): ignora
        if let Some(e) = validate::email(&email) {
            if users_repo::find_by_email(&mut tx, &e).await?.is_some() {
                result.skipped += 1;
                continue;
            }
        }
        let parsed = parse_role(get("role").as_deref())
            .and_then(|role| parse_status(get("status").as_deref()).map(|a| (role, a)));
        let (role, active) = match parsed {
            Ok(v) => v,
            Err(message) => {
                result.errors.push(RowError { row: line, message });
                continue;
            }
        };
        match users::import_in(&mut tx, ctx, &name, &email, role, active, &hash).await {
            Ok(Some(_)) => result.created += 1,
            Ok(None) => result.skipped += 1,
            Err(e @ CoreError::Internal(_)) => return Err(e),
            Err(e) => result.errors.push(RowError {
                row: line,
                message: row_message(&e),
            }),
        }
    }

    let file = Path::new(&req.path)
        .file_name()
        .map(|f| f.to_string_lossy().into_owned());
    let entry = Entry {
        actor_id: Some(&ctx.user.id),
        action: "user.import",
        entity: "user",
        entity_id: None,
        before: None,
        after: Some(serde_json::json!({
            "file": file,
            "created": result.created,
            "skipped": result.skipped,
            "errors": result.errors.len(),
        })),
    };
    audit::record(&mut tx, &ctx.inst, entry).await?;
    tx.commit().await?;
    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn roles_and_status_as_written() {
        assert_eq!(parse_role(Some("Administrador")), Ok(Role::Admin));
        assert_eq!(parse_role(Some("usuário")), Ok(Role::User));
        assert_eq!(parse_role(None), Ok(Role::User));
        assert!(parse_role(Some("Proprietário")).is_err());
        assert!(parse_role(Some("chefe")).is_err());
        assert_eq!(parse_status(Some("Ativo")), Ok(true));
        assert_eq!(parse_status(Some("Inativo")), Ok(false));
        assert_eq!(parse_status(Some("Aguardando aprovação")), Ok(true));
        assert_eq!(parse_status(None), Ok(true));
        assert!(parse_status(Some("talvez")).is_err());
    }
}
