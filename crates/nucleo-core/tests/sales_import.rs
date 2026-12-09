//! Importação de vendas de planilha: agrupamento por nº da venda, venda completa (estoque e
//! financeiro), clientes criados, erros por linha, reimportação sem duplicar e permissão.

mod common;

use std::str::FromStr;

use common::*;
use nucleo_core::modules::customers::models::CustomerInput;
use nucleo_core::modules::customers::service as customers;
use nucleo_core::modules::products::models::{Product, ProductInput};
use nucleo_core::modules::products::service as products;
use nucleo_core::modules::sales::models::SaleQuery;
use nucleo_core::modules::sales::service as sales;
use nucleo_core::modules::spreadsheet::sales_import::{import_sales, SalesImportRequest};
use nucleo_core::modules::spreadsheet::service as sheet;
use nucleo_core::permissions::{Action, Module};
use nucleo_core::{Core, CoreError, Ctx};
use rust_decimal::Decimal;

fn d(s: &str) -> Decimal {
    Decimal::from_str(s).unwrap()
}

async fn manager(core: &Core) -> Ctx {
    core.require(Module::Sales, Action::Manage).await.unwrap()
}

async fn product(ctx: &Ctx, code: &str, name: &str, price: &str, stock: &str) -> Product {
    products::create(
        ctx,
        ProductInput {
            code: code.into(),
            barcode: None,
            name: name.into(),
            category_id: None,
            unit: None,
            price: d(price),
            cost: Some(d("0.5")),
            track_stock: None,
            min_stock: None,
            initial_stock: Some(d(stock)),
        },
    )
    .await
    .unwrap()
}

const CSV: &str = "Nº Venda;Data;Cliente;CPF;Produto;Qtd;Preço unitário;Pagamento;Obs\n\
1;05/12/2026 10:00;Maria;;P1;10;0,90;Dinheiro;\n\
1;;;;Bolo;1;;;\n\
2;06/12/2026;João Novo;;P1;2;;fiado;cliente novo\n\
3;06/12/2026;;;P2;5;;pix;\n\
4;06/12/2026;;;XYZ;1;;;\n\
5;07/12/2026;;;P1;1;;bitcoin;\n";

#[tokio::test]
async fn imports_sales_as_complete_sales() {
    let (dir, core, _) = onboarded().await;
    let ctx = manager(&core).await;
    let pao = product(&ctx, "P1", "Pão", "1.00", "100").await;
    let bolo = product(&ctx, "P2", "Bolo", "20.00", "2").await;
    customers::create(
        &ctx,
        CustomerInput {
            name: "Maria".into(),
            document: None,
            phone: None,
            email: None,
            city: None,
            state: None,
            notes: None,
        },
    )
    .await
    .unwrap();

    let path = dir.path().join("vendas.csv");
    std::fs::write(&path, CSV).unwrap();
    let prev = sheet::preview(&path, Some("sales")).unwrap();
    let m = &prev.suggested;
    let col = |f: &str| m.get(f).copied();
    assert_eq!(
        [
            col("sale_ref"),
            col("date"),
            col("customer"),
            col("customer_document"),
            col("product"),
            col("qty"),
            col("unit_price"),
            col("payment"),
            col("notes"),
        ],
        [
            Some(0),
            Some(1),
            Some(2),
            Some(3),
            Some(4),
            Some(5),
            Some(6),
            Some(7),
            Some(8)
        ]
    );

    let req = || SalesImportRequest {
        path: path.to_string_lossy().into_owned(),
        mapping: prev.suggested.clone(),
        tz_offset_minutes: Some(-180),
    };
    let r = import_sales(&ctx, req()).await.unwrap();
    assert_eq!(
        (r.sales, r.items, r.customers_created, r.skipped),
        (2, 3, 1, 0)
    );
    let rows: Vec<usize> = r.errors.iter().map(|e| e.row).collect();
    assert_eq!(rows, [5, 6, 7], "{:?}", r.errors);
    assert!(r.errors[0].message.contains("Estoque insuficiente"));
    assert!(r.errors[1].message.contains("XYZ"));
    assert!(r.errors[2].message.contains("bitcoin"));

    // estoque baixado só pelas vendas que entraram
    let list = products::list(&ctx).await.unwrap();
    let stock = |id: &str| list.iter().find(|p| p.id == id).unwrap().stock;
    assert_eq!(stock(&pao.id), d("88"));
    assert_eq!(stock(&bolo.id), d("1"));

    // venda com dois itens, data da planilha (horário de Brasília) e preço da planilha
    let all = sales::list(
        &ctx,
        SaleQuery {
            from: Some("2026-12-01".into()),
            to: Some("2026-12-31".into()),
            ..Default::default()
        },
    )
    .await
    .unwrap();
    assert_eq!(all.len(), 2);
    let first = all.iter().find(|s| s.item_count == 2).unwrap();
    assert_eq!(first.total, d("29"));
    assert_eq!(first.sold_at, "2026-12-05T13:00:00.000Z");
    assert_eq!(first.customer_name.as_deref(), Some("Maria"));
    assert_eq!(first.notes.as_deref(), Some("Importada (ref. 1)"));

    // fiado vira conta a receber do cliente criado
    let second = all.iter().find(|s| s.payment_method == "fiado").unwrap();
    assert_eq!(second.customer_name.as_deref(), Some("João Novo"));
    let status: String = sqlx::query_scalar("SELECT status FROM fin_entries WHERE sale_id = ?")
        .bind(&second.id)
        .fetch_one(&core.pool())
        .await
        .unwrap();
    assert_eq!(status, "aberto");

    // reimportar não duplica (mesmo nº da planilha) e não recria o cliente
    let again = import_sales(&ctx, req()).await.unwrap();
    assert_eq!(
        (again.sales, again.skipped, again.customers_created),
        (0, 2, 0)
    );
    let customers_n = customers::list(&ctx).await.unwrap().len();
    assert_eq!(customers_n, 2);

    let audited: i64 =
        sqlx::query_scalar("SELECT count(*) FROM audit_logs WHERE action = 'sale.import'")
            .fetch_one(&core.pool())
            .await
            .unwrap();
    assert_eq!(audited, 2);
}

#[tokio::test]
async fn product_column_is_required_and_cashier_cannot_import() {
    let (dir, core, _) = onboarded().await;
    let ctx = manager(&core).await;
    let path = dir.path().join("vendas.csv");
    std::fs::write(&path, CSV).unwrap();
    let res = import_sales(
        &ctx,
        SalesImportRequest {
            path: path.to_string_lossy().into_owned(),
            mapping: Default::default(),
            tz_offset_minutes: None,
        },
    )
    .await;
    assert!(matches!(res, Err(CoreError::Validation(f)) if f.contains_key("mapping")));

    create_member(&core, "caixa@padaria.com.br", "user").await;
    login_as(&core, "caixa@padaria.com.br").await;
    assert!(matches!(
        core.require(Module::Sales, Action::Manage).await,
        Err(CoreError::Forbidden(_))
    ));
}
