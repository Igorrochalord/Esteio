//! Importação de vendas de planilha. Cada venda importada é uma venda completa, igual à do
//! caixa: baixa o estoque e lança no financeiro (à vista no caixa, fiado a receber).
//!
//! Formato: uma linha por item. Linhas com o mesmo "nº da venda" viram uma venda só; sem essa
//! coluna, cada linha é uma venda. Os dados da venda (data, cliente, pagamento, vendedor,
//! observação) vêm da primeira linha do grupo.

use std::collections::{BTreeMap, HashMap};
use std::path::Path;

use chrono::{NaiveDate, NaiveDateTime, Utc};
use rust_decimal::Decimal;
use serde::{Deserialize, Serialize};

use crate::audit::{self, Entry};
use crate::db::Conn;
use crate::error::{CoreError, CoreResult};
use crate::modules::customers::models::CustomerInput;
use crate::modules::customers::service as customers;
use crate::modules::sales::models::{SaleInput, SaleItemInput};
use crate::modules::sales::service as sales;
use crate::permissions::{self, Action, Module};
use crate::Ctx;

use super::models::RowError;
use super::service::{normalize, parse_number, read_table};

/// Campos da venda que a importação conhece.
pub const SALE_FIELDS: [&str; 11] = [
    "sale_ref",
    "date",
    "customer",
    "customer_document",
    "product",
    "qty",
    "unit_price",
    "discount",
    "payment",
    "seller",
    "notes",
];

/// Sugestão de coluna pelo cabeçalho. A ordem importa: "preço unitário" antes de "produto",
/// "CPF" antes de "cliente".
pub(super) const SALE_ALIASES: [(&str, &[&str]); 11] = [
    (
        "customer_document",
        &[
            "cpf cnpj",
            "cpf/cnpj",
            "cpf",
            "cnpj",
            "documento",
            "doc cliente",
        ],
    ),
    (
        "unit_price",
        &[
            "preco unitario",
            "valor unitario",
            "preco unit",
            "valor unit",
            "unitario",
            "preco",
            "valor",
        ],
    ),
    ("discount", &["desconto", "desc"]),
    ("qty", &["quantidade", "qtd", "qtde", "quant", "qte"]),
    (
        "sale_ref",
        &[
            "numero da venda",
            "n da venda",
            "nº venda",
            "nº",
            "n°",
            "venda",
            "pedido",
            "cupom",
            "numero",
            "id venda",
        ],
    ),
    (
        "date",
        &["data da venda", "data venda", "data", "emissao", "dia"],
    ),
    (
        "payment",
        &[
            "forma de pagamento",
            "forma pagamento",
            "meio de pagamento",
            "pagamento",
            "pgto",
        ],
    ),
    (
        "seller",
        &["vendedor", "vendedora", "atendente", "funcionario"],
    ),
    ("customer", &["cliente", "comprador", "nome do cliente"]),
    (
        "product",
        &[
            "codigo do produto",
            "produto",
            "codigo",
            "cod",
            "sku",
            "item",
            "descricao",
            "ean",
        ],
    ),
    ("notes", &["observacao", "observacoes", "obs"]),
];

#[derive(Debug, Deserialize)]
pub struct SalesImportRequest {
    pub path: String,
    /// campo → índice da coluna
    pub mapping: BTreeMap<String, usize>,
    /// fuso da tela (minutos a somar ao UTC); padrão: Brasília
    pub tz_offset_minutes: Option<i32>,
}

#[derive(Debug, Default, Serialize)]
pub struct SalesImportResult {
    /// vendas criadas
    pub sales: usize,
    /// itens nessas vendas
    pub items: usize,
    /// clientes cadastrados por não existirem
    pub customers_created: usize,
    /// vendas que já tinham sido importadas (mesmo nº da planilha)
    pub skipped: usize,
    pub errors: Vec<RowError>,
}

/// Data/hora da planilha, no horário local, → ISO em UTC. Só data = meio-dia.
pub fn parse_sheet_date(raw: &str, offset_minutes: i32) -> Option<String> {
    let s = raw.trim();
    const DATE_TIME: [&str; 6] = [
        "%d/%m/%Y %H:%M:%S",
        "%d/%m/%Y %H:%M",
        "%Y-%m-%d %H:%M:%S",
        "%Y-%m-%dT%H:%M:%S",
        "%Y-%m-%d %H:%M",
        "%Y-%m-%dT%H:%M",
    ];
    const DATE: [&str; 4] = ["%d/%m/%Y", "%d/%m/%y", "%Y-%m-%d", "%d-%m-%Y"];
    let local: NaiveDateTime = DATE_TIME
        .iter()
        .find_map(|f| NaiveDateTime::parse_from_str(s, f).ok())
        .or_else(|| {
            DATE.iter()
                .find_map(|f| NaiveDate::parse_from_str(s, f).ok())
                .and_then(|d| d.and_hms_opt(12, 0, 0))
        })?;
    let utc = local - chrono::Duration::minutes(i64::from(offset_minutes));
    Some(utc.and_utc().format("%Y-%m-%dT%H:%M:%S%.3fZ").to_string())
}

/// Forma de pagamento escrita do jeito que vier ("Cartão de crédito", "PIX", "a prazo"…).
pub fn parse_payment(raw: &str) -> Option<&'static str> {
    let n = normalize(raw);
    if n.is_empty() {
        return Some("dinheiro");
    }
    let has = |w: &str| n.contains(w);
    Some(if has("pix") {
        "pix"
    } else if has("debito") {
        "debito"
    } else if has("credito") && !has("crediario") || has("cartao") {
        "credito"
    } else if has("fiado") || has("prazo") || has("crediario") || has("receber") || has("conta") {
        "fiado"
    } else if has("dinheiro") || has("especie") || has("vista") {
        "dinheiro"
    } else if has("outro") || has("boleto") || has("transferencia") || has("ted") || has("cheque") {
        "outro"
    } else {
        return None;
    })
}

fn digits(s: &str) -> String {
    s.chars().filter(char::is_ascii_digit).collect()
}

/// Mensagem do erro para a lista de linhas não importadas.
fn row_message(e: &CoreError) -> String {
    match e {
        CoreError::Validation(fields) => fields.values().cloned().collect::<Vec<_>>().join("; "),
        other => other.to_string(),
    }
}

struct Group {
    sale_ref: Option<String>,
    lines: Vec<(usize, Vec<String>)>,
}

/// Caches por planilha: o mesmo produto/cliente/vendedor aparece em muitas linhas.
#[derive(Default)]
struct Lookups {
    products: HashMap<String, Option<String>>,
    customers: HashMap<String, String>,
    /// pessoas que podem constar como vendedor: (id, nome normalizado, e-mail); carregadas uma vez
    people: Option<Vec<(String, String, String)>>,
}

async fn find_product(
    conn: &mut Conn,
    cache: &mut Lookups,
    key: &str,
) -> CoreResult<Option<String>> {
    let k = key.trim().to_lowercase();
    if let Some(hit) = cache.products.get(&k) {
        return Ok(hit.clone());
    }
    let id: Option<String> = sqlx::query_scalar(
        "SELECT id FROM products
         WHERE deleted_at IS NULL AND (lower(code) = ?1 OR barcode = ?2 OR lower(name) = ?1)
         ORDER BY (lower(code) = ?1) DESC, (barcode = ?2) DESC, active DESC
         LIMIT 1",
    )
    .bind(&k)
    .bind(key.trim())
    .fetch_optional(&mut *conn)
    .await?;
    cache.products.insert(k, id.clone());
    Ok(id)
}

/// Vendedor pelo e-mail, pelo nome (sem diferença de acento e maiúsculas) ou só pelo primeiro
/// nome ("Ana" → "Ana Souza") quando ele não se repete. Inclui quem já foi desativado: a
/// planilha pode ter vendas antigas.
async fn find_seller(
    conn: &mut Conn,
    cache: &mut Lookups,
    key: &str,
) -> CoreResult<Option<String>> {
    if cache.people.is_none() {
        let rows: Vec<(String, String, String)> = sqlx::query_as(
            "SELECT id, name, lower(email) FROM users
             WHERE deleted_at IS NULL AND pending = 0
             ORDER BY is_active DESC, name",
        )
        .fetch_all(&mut *conn)
        .await?;
        cache.people = Some(
            rows.into_iter()
                .map(|(id, name, email)| (id, normalize(&name), email))
                .collect(),
        );
    }
    let people = cache.people.as_deref().unwrap_or_default();
    Ok(match_person(people, key))
}

fn match_person(people: &[(String, String, String)], key: &str) -> Option<String> {
    let email = key.trim().to_lowercase();
    let k = normalize(key);
    if k.is_empty() {
        return None;
    }
    if let Some((id, ..)) = people
        .iter()
        .find(|(_, name, mail)| *mail == email || *name == k)
    {
        return Some(id.clone());
    }
    // começo do nome ("Ana" ou "Ana S"), só se for de uma pessoa só
    let prefix = format!("{k} ");
    let mut hits = people
        .iter()
        .filter(|(_, name, _)| name.starts_with(&prefix));
    match (hits.next(), hits.next()) {
        (Some((id, ..)), None) => Some(id.clone()),
        _ => None,
    }
}

/// Cliente achado ou criado agora; entra no cache só se a venda for gravada (um cliente
/// criado numa venda que falhou é desfeito junto, no savepoint).
struct CustomerHit {
    id: String,
    /// chave nova para o cache (ausente = já estava no cache)
    key: Option<String>,
    created: bool,
}

/// Cliente pelo CPF/CNPJ ou pelo nome.
async fn find_or_create_customer(
    conn: &mut Conn,
    ctx: &Ctx,
    cache: &Lookups,
    name: Option<&str>,
    document: Option<&str>,
) -> CoreResult<CustomerHit> {
    let doc = document.map(digits).filter(|d| !d.is_empty());
    let key = match (&doc, name) {
        (Some(d), _) => format!("doc:{d}"),
        (None, Some(n)) => format!("name:{}", n.trim().to_lowercase()),
        (None, None) => unreachable!("chamado só com nome ou documento"),
    };
    if let Some(id) = cache.customers.get(&key) {
        return Ok(CustomerHit {
            id: id.clone(),
            key: None,
            created: false,
        });
    }
    let found: Option<String> = match &doc {
        Some(d) => {
            sqlx::query_scalar(
                "SELECT id FROM customers WHERE deleted_at IS NULL AND document = ? LIMIT 1",
            )
            .bind(d)
            .fetch_optional(&mut *conn)
            .await?
        }
        None => {
            sqlx::query_scalar(
                "SELECT id FROM customers WHERE deleted_at IS NULL AND lower(name) = ?
             ORDER BY active DESC LIMIT 1",
            )
            .bind(name.unwrap_or_default().trim().to_lowercase())
            .fetch_optional(&mut *conn)
            .await?
        }
    };
    if let Some(id) = found {
        return Ok(CustomerHit {
            id,
            key: Some(key),
            created: false,
        });
    }
    let Some(name) = name.map(str::trim).filter(|n| !n.is_empty()) else {
        return Err(CoreError::BusinessRule(format!(
            "Cliente com CPF/CNPJ {} não encontrado; informe também o nome para cadastrá-lo",
            document.unwrap_or_default()
        )));
    };
    if !permissions::is_allowed(ctx.user.role(), Module::Customers, Action::Write) {
        return Err(CoreError::BusinessRule(format!(
            "Cliente \"{name}\" não encontrado (você não tem permissão para cadastrar clientes)"
        )));
    }
    let created = customers::create_in(
        conn,
        ctx,
        CustomerInput {
            name: name.to_owned(),
            document: doc.clone(),
            phone: None,
            email: None,
            city: None,
            state: None,
            notes: Some("Cadastrado pela importação de vendas".into()),
        },
    )
    .await?;
    Ok(CustomerHit {
        id: created.id,
        key: Some(key),
        created: true,
    })
}

/// Uma venda do grupo, já resolvida para o formato do caixa.
async fn build_sale(
    conn: &mut Conn,
    ctx: &Ctx,
    cache: &mut Lookups,
    req: &SalesImportRequest,
    group: &Group,
) -> Result<(SaleInput, Option<CustomerHit>), (usize, CoreError)> {
    let offset = req.tz_offset_minutes.unwrap_or(-180).clamp(-840, 840);
    let get = |row: &[String], field: &str| -> Option<String> {
        req.mapping
            .get(field)
            .and_then(|&i| row.get(i))
            .map(|s| s.trim().to_owned())
            .filter(|s| !s.is_empty())
    };
    let (first_line, first) = &group.lines[0];
    let fail = |line: usize, msg: String| (line, CoreError::BusinessRule(msg));

    let sold_at = match get(first, "date") {
        None => None,
        Some(raw) => {
            let iso = parse_sheet_date(&raw, offset)
                .ok_or_else(|| fail(*first_line, format!("Data inválida: \"{raw}\"")))?;
            if iso > (Utc::now() + chrono::Duration::days(1)).to_rfc3339() {
                return Err(fail(*first_line, format!("Data no futuro: \"{raw}\"")));
            }
            Some(iso)
        }
    };
    let payment = match get(first, "payment") {
        None => "dinheiro",
        Some(raw) => parse_payment(&raw).ok_or_else(|| {
            fail(
                *first_line,
                format!("Forma de pagamento desconhecida: \"{raw}\" (use dinheiro, PIX, débito, crédito, fiado ou outro)"),
            )
        })?,
    };
    let seller_id = match get(first, "seller") {
        None => None,
        Some(raw) => Some(
            find_seller(conn, cache, &raw)
                .await
                .map_err(|e| (*first_line, e))?
                .ok_or_else(|| {
                    fail(
                        *first_line,
                        format!("Vendedor não encontrado: \"{raw}\". Cadastre a pessoa em Pessoas (ou importe a planilha de funcionários)."),
                    )
                })?,
        ),
    };
    let customer = match (get(first, "customer"), get(first, "customer_document")) {
        (None, None) => None,
        (name, doc) => Some(
            find_or_create_customer(conn, ctx, cache, name.as_deref(), doc.as_deref())
                .await
                .map_err(|e| (*first_line, e))?,
        ),
    };

    let mut items = Vec::with_capacity(group.lines.len());
    for (line, row) in &group.lines {
        let Some(product) = get(row, "product") else {
            return Err(fail(*line, "Produto em branco".into()));
        };
        let product_id = find_product(conn, cache, &product)
            .await
            .map_err(|e| (*line, e))?
            .ok_or_else(|| fail(*line, format!("Produto não encontrado: \"{product}\"")))?;
        let number = |field: &str, label: &str| -> Result<Option<Decimal>, (usize, CoreError)> {
            match get(row, field) {
                None => Ok(None),
                Some(raw) => parse_number(&raw)
                    .filter(|d| !d.is_sign_negative())
                    .map(Some)
                    .ok_or_else(|| fail(*line, format!("{label} inválido: \"{raw}\""))),
            }
        };
        items.push(SaleItemInput {
            product_id,
            qty: number("qty", "Quantidade")?.unwrap_or(Decimal::ONE),
            unit_price: number("unit_price", "Preço")?,
            discount: number("discount", "Desconto")?,
        });
    }

    let marker = group
        .sale_ref
        .as_ref()
        .map(|r| format!("Importada (ref. {r})"));
    let notes = match (marker, get(first, "notes")) {
        (Some(m), Some(n)) => Some(format!("{m} · {n}")),
        (Some(m), None) => Some(m),
        (None, n) => n,
    };
    Ok((
        SaleInput {
            customer_id: customer.as_ref().map(|c| c.id.clone()),
            seller_id,
            payment_method: payment.to_owned(),
            discount: None,
            notes,
            sold_at,
            tz_offset_minutes: Some(offset),
            pix_provider: None,
            items,
        },
        customer,
    ))
}

/// Já importada antes? (mesmo nº da planilha)
async fn already_imported(conn: &mut Conn, sale_ref: &str) -> CoreResult<bool> {
    let marker = format!("Importada (ref. {sale_ref})");
    let n: i64 = sqlx::query_scalar(
        "SELECT count(*) FROM sales WHERE deleted_at IS NULL
           AND (notes = ?1 OR substr(notes, 1, length(?1) + 3) = ?1 || ' · ')",
    )
    .bind(&marker)
    .fetch_one(&mut *conn)
    .await?;
    Ok(n > 0)
}

/// Importa as vendas numa única transação. Venda com problema é pulada inteira e relatada
/// (pela linha da planilha); as demais entram.
pub async fn import_sales(ctx: &Ctx, req: SalesImportRequest) -> CoreResult<SalesImportResult> {
    if !req.mapping.contains_key("product") {
        return Err(CoreError::field("mapping", "Escolha a coluna do produto"));
    }
    if let Some(bad) = req
        .mapping
        .keys()
        .find(|k| !SALE_FIELDS.contains(&k.as_str()))
    {
        return Err(CoreError::field(
            "mapping",
            &format!("Campo desconhecido: {bad}"),
        ));
    }
    let rows = read_table(Path::new(&req.path))?;

    // agrupa as linhas pelo nº da venda, na ordem em que aparecem
    let mut groups: Vec<Group> = Vec::new();
    let mut by_ref: HashMap<String, usize> = HashMap::new();
    for (i, row) in rows.into_iter().enumerate().skip(1) {
        let line = i + 1;
        if row.iter().all(String::is_empty) {
            continue;
        }
        let sale_ref = req
            .mapping
            .get("sale_ref")
            .and_then(|&c| row.get(c))
            .map(|s| s.trim().to_owned())
            .filter(|s| !s.is_empty());
        match sale_ref.as_ref().and_then(|r| by_ref.get(r)) {
            Some(&g) => groups[g].lines.push((line, row)),
            None => {
                if let Some(r) = &sale_ref {
                    by_ref.insert(r.clone(), groups.len());
                }
                groups.push(Group {
                    sale_ref,
                    lines: vec![(line, row)],
                });
            }
        }
    }

    let mut result = SalesImportResult::default();
    let mut cache = Lookups::default();
    let mut tx = ctx.db.begin().await?;

    for group in &groups {
        let first_line = group.lines[0].0;
        if let Some(r) = &group.sale_ref {
            if already_imported(&mut tx, r).await? {
                result.skipped += 1;
                continue;
            }
        }
        // cada venda num savepoint: se falhar, desfaz só ela (inclusive cliente criado)
        sqlx::query("SAVEPOINT import_sale")
            .execute(&mut *tx)
            .await?;
        let outcome = match build_sale(&mut tx, ctx, &mut cache, &req, group).await {
            Ok((input, customer)) => sales::create_with(&mut tx, ctx, input, true)
                .await
                .map(|_| customer)
                .map_err(|e| (first_line, e)),
            Err(e) => Err(e),
        };
        match outcome {
            Ok(customer) => {
                sqlx::query("RELEASE import_sale").execute(&mut *tx).await?;
                result.sales += 1;
                result.items += group.lines.len();
                if let Some(c) = customer {
                    result.customers_created += usize::from(c.created);
                    if let Some(key) = c.key {
                        cache.customers.insert(key, c.id);
                    }
                }
            }
            Err((line, e)) => {
                sqlx::query("ROLLBACK TO import_sale")
                    .execute(&mut *tx)
                    .await?;
                sqlx::query("RELEASE import_sale").execute(&mut *tx).await?;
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
        action: "sale.import",
        entity: "sale",
        entity_id: None,
        before: None,
        after: Some(serde_json::json!({
            "file": file,
            "sales": result.sales,
            "items": result.items,
            "customers_created": result.customers_created,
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
    fn sellers_by_name_email_or_first_name() {
        let people = vec![
            (
                "1".to_owned(),
                normalize("Ana Souza"),
                "ana@loja.com".to_owned(),
            ),
            (
                "2".to_owned(),
                normalize("João Lima"),
                "joao@loja.com".to_owned(),
            ),
            (
                "3".to_owned(),
                normalize("João Pedro"),
                "jp@loja.com".to_owned(),
            ),
        ];
        let m = |k: &str| match_person(&people, k);
        assert_eq!(m("ANA SOUZA").as_deref(), Some("1"));
        assert_eq!(m("  ana  souza ").as_deref(), Some("1"));
        assert_eq!(m("Ana").as_deref(), Some("1"));
        assert_eq!(m("JP@loja.com").as_deref(), Some("3"));
        assert_eq!(m("Joao Lima").as_deref(), Some("2"), "sem acento");
        assert_eq!(m("João"), None, "dois Joões: ambíguo");
        assert_eq!(m("Maria"), None);
    }

    #[test]
    fn dates_in_local_time() {
        // Brasília (-180): 08/12/2026 10:30 local = 13:30 UTC
        assert_eq!(
            parse_sheet_date("08/12/2026 10:30", -180).unwrap(),
            "2026-12-08T13:30:00.000Z"
        );
        assert_eq!(
            parse_sheet_date("2026-12-08", -180).unwrap(),
            "2026-12-08T15:00:00.000Z"
        );
        assert_eq!(
            parse_sheet_date("2026-12-08 00:00:00", 0).unwrap(),
            "2026-12-08T00:00:00.000Z"
        );
        assert!(parse_sheet_date("ontem", -180).is_none());
    }

    #[test]
    fn payments_as_people_write_them() {
        assert_eq!(parse_payment("PIX"), Some("pix"));
        assert_eq!(parse_payment("Cartão de Crédito"), Some("credito"));
        assert_eq!(parse_payment("cartão débito"), Some("debito"));
        assert_eq!(parse_payment("A prazo"), Some("fiado"));
        assert_eq!(parse_payment("Crediário"), Some("fiado"));
        assert_eq!(parse_payment("Dinheiro"), Some("dinheiro"));
        assert_eq!(parse_payment(""), Some("dinheiro"));
        assert_eq!(parse_payment("Boleto"), Some("outro"));
        assert_eq!(parse_payment("bitcoin"), None);
    }
}
