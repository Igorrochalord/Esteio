//! Importação de pessoas (com senha provisória e troca obrigatória) e de clientes; vendas
//! importadas reconhecem o vendedor pelo nome, inclusive quem já foi desativado.

mod common;

use std::collections::BTreeMap;

use common::*;
use nucleo_core::modules::auth::service as auth;
use nucleo_core::modules::customers::service as customers;
use nucleo_core::modules::products::models::ProductInput;
use nucleo_core::modules::products::service as products;
use nucleo_core::modules::spreadsheet::customers_import::{
    import_customers, CustomersImportRequest,
};
use nucleo_core::modules::spreadsheet::people_import::{import_people, PeopleImportRequest};
use nucleo_core::modules::spreadsheet::sales_import::{import_sales, SalesImportRequest};
use nucleo_core::modules::spreadsheet::service as sheet;
use nucleo_core::modules::users::service as users;
use nucleo_core::permissions::{Action, Module};
use nucleo_core::CoreError;
use rust_decimal::Decimal;

/// O formato exportado pela tela Pessoas.
const PEOPLE: &str = "Nome;E-mail;Papel;Último acesso;Situação\n\
Dono da Padaria;dono@padaria.com.br;Proprietário;08/12/2026 10:00;Ativo\n\
Ana Souza;ana@padaria.com.br;Usuário;;Ativo\n\
Carlos Lima;carlos@padaria.com.br;Administrador;;Ativo\n\
Bia Antiga;bia@padaria.com.br;Usuário;01/01/2025 09:00;Inativo\n\
Zé;email-ruim;Usuário;;Ativo\n\
Quem;quem@padaria.com.br;Chefe;;Ativo\n";

#[tokio::test]
async fn people_import_with_temporary_password_that_must_be_changed() {
    let (dir, core, _) = onboarded().await;
    let ctx = core.require(Module::Users, Action::Manage).await.unwrap();
    let path = dir.path().join("pessoas.csv");
    std::fs::write(&path, PEOPLE).unwrap();

    let prev = sheet::preview(&path, Some("people")).unwrap();
    let mapping = prev.suggested.clone();
    assert_eq!(
        (
            mapping["name"],
            mapping["email"],
            mapping["role"],
            mapping["status"]
        ),
        (0, 1, 2, 4),
        "colunas da própria exportação"
    );

    let req = |password: &str| PeopleImportRequest {
        path: path.to_string_lossy().into_owned(),
        mapping: mapping.clone(),
        password: password.into(),
    };
    assert!(matches!(
        import_people(&ctx, req("curta")).await,
        Err(CoreError::Validation(_))
    ));

    let r = import_people(&ctx, req("segredo2026")).await.unwrap();
    // o dono já existe (ignorado), e-mail inválido e papel desconhecido viram erro
    assert_eq!((r.created, r.skipped), (3, 1));
    let rows: Vec<usize> = r.errors.iter().map(|e| e.row).collect();
    assert_eq!(rows, [6, 7]);

    let list = users::list(&ctx).await.unwrap();
    let find = |email: &str| list.iter().find(|u| u.email == email).unwrap().clone();
    assert_eq!(find("carlos@padaria.com.br").role, "admin");
    assert!(!find("bia@padaria.com.br").is_active);
    assert!(find("ana@padaria.com.br").must_change_password);
    assert!(!find(OWNER_EMAIL).must_change_password);

    // de novo: nada duplica
    let r = import_people(&ctx, req("segredo2026")).await.unwrap();
    assert_eq!((r.created, r.skipped), (0, 4));

    // a Ana entra com a senha provisória e precisa trocar
    let me = auth::login(&core, "ana@padaria.com.br", "segredo2026".into())
        .await
        .unwrap();
    assert!(me.user.must_change_password);
    let ana = core.current().await.unwrap();
    assert!(matches!(
        users::change_password(&ana, "errada-123".into(), "nova-senha-1".into()).await,
        Err(CoreError::Validation(_))
    ));
    assert!(matches!(
        users::change_password(&ana, "segredo2026".into(), "segredo2026".into()).await,
        Err(CoreError::Validation(_))
    ));
    let user = users::change_password(&ana, "segredo2026".into(), "nova-senha-1".into())
        .await
        .unwrap();
    assert!(!user.must_change_password);
    let me = auth::login(&core, "ana@padaria.com.br", "nova-senha-1".into())
        .await
        .unwrap();
    assert!(!me.user.must_change_password);
    assert!(
        auth::login(&core, "bia@padaria.com.br", "segredo2026".into())
            .await
            .is_err(),
        "inativa não entra"
    );

    // quem só usa o sistema não importa pessoas
    let user_ctx = core.current().await.unwrap();
    assert!(core.require(Module::Users, Action::Manage).await.is_err());
    drop(user_ctx);
}

#[tokio::test]
async fn reset_and_created_passwords_are_temporary() {
    let (_dir, core, _) = onboarded().await;
    let member = create_member(&core, "caixa@padaria.com.br", "user").await;
    assert!(
        member.must_change_password,
        "senha criada pelo administrador"
    );
    let ctx = core.current().await.unwrap();
    users::reset_password(&ctx, &member.id, "provisoria-1".into())
        .await
        .unwrap();
    let me = auth::login(&core, "caixa@padaria.com.br", "provisoria-1".into())
        .await
        .unwrap();
    assert!(me.user.must_change_password);
}

const CUSTOMERS: &str = "Nome;CPF/CNPJ;Telefone;E-mail;Cidade;UF;Observações;Cadastro;Ativo\n\
Maria Silva;529.982.247-25;(11) 99999-0000;maria@ex.com;São Paulo;SP;;01/12/2026;sim\n\
Loja do Zé;;;;Campinas;sp;cliente antigo;;não\n\
Doc Ruim;111.111.111-11;;;;;;;sim\n\
;;;;;;;;\n\
Sem UF;;;;;XX;;;sim\n\
Maria Duplicada;529.982.247-25;;;;;;;sim\n";

#[tokio::test]
async fn customers_import_from_the_exported_sheet() {
    let (dir, core, _) = onboarded().await;
    let ctx = core
        .require(Module::Customers, Action::Write)
        .await
        .unwrap();
    let path = dir.path().join("clientes.csv");
    std::fs::write(&path, CUSTOMERS).unwrap();
    let prev = sheet::preview(&path, Some("customers")).unwrap();
    let mapping: BTreeMap<String, usize> = prev.suggested.clone();
    assert_eq!(
        (
            mapping["name"],
            mapping["document"],
            mapping["state"],
            mapping["active"]
        ),
        (0, 1, 5, 8)
    );
    assert!(!mapping.contains_key("notes") || mapping["notes"] == 6);

    let req = || CustomersImportRequest {
        path: path.to_string_lossy().into_owned(),
        mapping: mapping.clone(),
    };
    let r = import_customers(&ctx, req()).await.unwrap();
    assert_eq!((r.created, r.skipped), (2, 1), "Maria duplicada pelo CPF");
    let rows: Vec<usize> = r.errors.iter().map(|e| e.row).collect();
    assert_eq!(rows, [4, 6], "CPF inválido e UF inválida");

    let list = customers::list(&ctx).await.unwrap();
    let maria = list.iter().find(|c| c.name == "Maria Silva").unwrap();
    assert_eq!(maria.document.as_deref(), Some("52998224725"));
    let ze = list.iter().find(|c| c.name == "Loja do Zé").unwrap();
    assert_eq!((ze.state.as_deref(), ze.active), (Some("SP"), false));

    let r = import_customers(&ctx, req()).await.unwrap();
    assert_eq!((r.created, r.skipped), (0, 3), "nada duplica");
}

#[tokio::test]
async fn sales_import_finds_sellers_by_name_even_if_inactive() {
    let (dir, core, _) = onboarded().await;
    let ctx = core.require(Module::Sales, Action::Manage).await.unwrap();
    products::create(
        &ctx,
        ProductInput {
            code: "P1".into(),
            barcode: None,
            name: "Pão".into(),
            category_id: None,
            unit: None,
            price: Decimal::ONE,
            cost: None,
            track_stock: None,
            min_stock: None,
            initial_stock: Some(Decimal::from(100)),
        },
    )
    .await
    .unwrap();
    let people = dir.path().join("pessoas.csv");
    std::fs::write(&people, PEOPLE).unwrap();
    let mapping = sheet::preview(&people, Some("people")).unwrap().suggested;
    import_people(
        &core.require(Module::Users, Action::Manage).await.unwrap(),
        PeopleImportRequest {
            path: people.to_string_lossy().into_owned(),
            mapping,
            password: "segredo2026".into(),
        },
    )
    .await
    .unwrap();

    let path = dir.path().join("vendas.csv");
    std::fs::write(
        &path,
        "Venda;Data;Produto;Vendedor\n\
         1;01/12/2026;P1;ANA SOUZA\n\
         2;01/12/2026;P1;Carlos\n\
         3;01/06/2025;P1;Bia Antiga\n\
         4;01/12/2026;P1;Fulano\n",
    )
    .unwrap();
    let mapping = sheet::preview(&path, Some("sales")).unwrap().suggested;
    assert_eq!(mapping["seller"], 3);
    let r = import_sales(
        &ctx,
        SalesImportRequest {
            path: path.to_string_lossy().into_owned(),
            mapping,
            tz_offset_minutes: Some(-180),
        },
    )
    .await
    .unwrap();
    assert_eq!(
        r.sales,
        3,
        "{:?}",
        r.errors.iter().map(|e| &e.message).collect::<Vec<_>>()
    );
    assert_eq!(r.errors.len(), 1);
    assert!(r.errors[0].message.contains("Vendedor não encontrado"));
}
