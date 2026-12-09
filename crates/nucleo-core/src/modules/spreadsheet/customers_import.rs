//! Importação de clientes de planilha. Aceita a própria planilha exportada da tela Clientes.
//! Cliente que já existe (mesmo CPF/CNPJ; sem documento, mesmo nome) é ignorado.

use std::collections::BTreeMap;
use std::path::Path;

use serde::Deserialize;

use crate::audit::{self, Entry};
use crate::error::{CoreError, CoreResult};
use crate::modules::customers::models::CustomerInput;
use crate::modules::customers::service as customers;
use crate::Ctx;

use super::models::{ImportResult, RowError};
use super::service::{cell, parse_yes_no, read_table};

pub const FIELDS: [&str; 8] = [
    "name", "document", "phone", "email", "city", "state", "notes", "active",
];

/// A ordem importa: "CPF/CNPJ" e "nome do cliente" antes de "cliente".
pub(super) const ALIASES: [(&str, &[&str]); 8] = [
    (
        "document",
        &["cpf/cnpj", "cpf cnpj", "cpf", "cnpj", "documento", "doc"],
    ),
    (
        "phone",
        &[
            "telefone", "celular", "fone", "whatsapp", "tel", "contato", "phone",
        ],
    ),
    ("email", &["e mail", "email", "correo"]),
    ("city", &["cidade", "municipio", "city", "ciudad"]),
    ("state", &["uf", "estado"]),
    ("notes", &["observacoes", "observacao", "obs", "notas"]),
    ("active", &["ativo", "situacao", "status", "active"]),
    (
        "name",
        &[
            "nome do cliente",
            "nome",
            "cliente",
            "razao social",
            "name",
            "nombre",
        ],
    ),
];

#[derive(Debug, Deserialize)]
pub struct CustomersImportRequest {
    pub path: String,
    /// campo → índice da coluna
    pub mapping: BTreeMap<String, usize>,
}

fn digits(s: &str) -> String {
    s.chars().filter(char::is_ascii_digit).collect()
}

fn row_message(e: &CoreError) -> String {
    match e {
        CoreError::Validation(fields) => fields.values().cloned().collect::<Vec<_>>().join("; "),
        other => other.to_string(),
    }
}

/// Já existe? Pelo CPF/CNPJ; sem documento, pelo nome.
async fn exists(
    conn: &mut crate::db::Conn,
    name: &str,
    document: Option<&str>,
) -> CoreResult<bool> {
    let n: i64 = match document {
        Some(d) => {
            sqlx::query_scalar(
                "SELECT count(*) FROM customers WHERE deleted_at IS NULL AND document = ?",
            )
            .bind(d)
            .fetch_one(&mut *conn)
            .await?
        }
        None => {
            sqlx::query_scalar(
                "SELECT count(*) FROM customers
                 WHERE deleted_at IS NULL AND lower(trim(name)) = lower(trim(?))",
            )
            .bind(name)
            .fetch_one(&mut *conn)
            .await?
        }
    };
    Ok(n > 0)
}

/// Importa numa única transação; cada cliente num savepoint (se falhar, só ele sai).
pub async fn import_customers(ctx: &Ctx, req: CustomersImportRequest) -> CoreResult<ImportResult> {
    if !req.mapping.contains_key("name") {
        return Err(CoreError::field(
            "mapping",
            "Escolha a coluna do nome do cliente",
        ));
    }
    if let Some(bad) = req.mapping.keys().find(|k| !FIELDS.contains(&k.as_str())) {
        return Err(CoreError::field(
            "mapping",
            &format!("Campo desconhecido: {bad}"),
        ));
    }
    let rows = read_table(Path::new(&req.path))?;

    let mut result = ImportResult::default();
    let mut tx = ctx.db.begin().await?;
    for (i, row) in rows.iter().enumerate().skip(1) {
        let line = i + 1;
        if row.iter().all(String::is_empty) {
            continue;
        }
        let get = |f: &str| cell(&req.mapping, row, f);
        let Some(name) = get("name") else {
            result.errors.push(RowError {
                row: line,
                message: "Nome do cliente vazio".into(),
            });
            continue;
        };
        let active = match get("active") {
            None => true,
            Some(raw) => match parse_yes_no(&raw) {
                Some(a) => a,
                None => {
                    result.errors.push(RowError {
                        row: line,
                        message: format!("Ativo: use sim ou não (veio \"{raw}\")"),
                    });
                    continue;
                }
            },
        };
        let document = get("document");
        let doc_digits = document.as_deref().map(digits).filter(|d| !d.is_empty());
        if exists(&mut tx, &name, doc_digits.as_deref()).await? {
            result.skipped += 1;
            continue;
        }
        sqlx::query("SAVEPOINT import_customer")
            .execute(&mut *tx)
            .await?;
        let input = CustomerInput {
            name,
            document,
            phone: get("phone"),
            email: get("email"),
            city: get("city"),
            state: get("state"),
            notes: get("notes"),
        };
        match customers::create_active_in(&mut tx, ctx, input, active).await {
            Ok(_) => {
                sqlx::query("RELEASE import_customer")
                    .execute(&mut *tx)
                    .await?;
                result.created += 1;
            }
            Err(e) => {
                sqlx::query("ROLLBACK TO import_customer")
                    .execute(&mut *tx)
                    .await?;
                sqlx::query("RELEASE import_customer")
                    .execute(&mut *tx)
                    .await?;
                if let CoreError::Internal(_) = e {
                    return Err(e);
                }
                result.errors.push(RowError {
                    row: line,
                    message: row_message(&e),
                });
            }
        }
    }

    let file = Path::new(&req.path)
        .file_name()
        .map(|f| f.to_string_lossy().into_owned());
    let entry = Entry {
        actor_id: Some(&ctx.user.id),
        action: "customer.import",
        entity: "customer",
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
