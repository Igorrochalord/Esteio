use std::path::Path;

use nucleo_core::modules::spreadsheet::customers_import::{self, CustomersImportRequest};
use nucleo_core::modules::spreadsheet::models::{
    ImportPreview, ImportRequest, ImportResult, SheetInput,
};
use nucleo_core::modules::spreadsheet::people_import::{self, PeopleImportRequest};
use nucleo_core::modules::spreadsheet::sales_import::{
    self, SalesImportRequest, SalesImportResult,
};
use nucleo_core::modules::spreadsheet::service as sheet;
use nucleo_core::permissions::{Action, Module};
use nucleo_core::Core;
use tauri::State;

use super::Res;

/// Exporta o que a tela mostra; qualquer pessoa logada exporta o que já pode ver.
#[tauri::command(rename_all = "snake_case")]
pub async fn export_xlsx(core: State<'_, Core>, path: String, sheets: Vec<SheetInput>) -> Res<()> {
    core.current().await?;
    sheet::export_xlsx(Path::new(&path), &sheets)
}

#[tauri::command(rename_all = "snake_case")]
pub async fn import_preview(
    core: State<'_, Core>,
    path: String,
    kind: Option<String>,
) -> Res<ImportPreview> {
    match kind.as_deref() {
        Some("sales") => core.require(Module::Sales, Action::Manage).await?,
        Some("people") => core.require(Module::Users, Action::Manage).await?,
        Some("customers") => core.require(Module::Customers, Action::Write).await?,
        _ => core.require(Module::Products, Action::Write).await?,
    };
    sheet::preview(Path::new(&path), kind.as_deref())
}

/// Vendas de planilha: cada uma vira venda completa (estoque + financeiro), com outra data.
#[tauri::command(rename_all = "snake_case")]
pub async fn import_sales(
    core: State<'_, Core>,
    data: SalesImportRequest,
) -> Res<SalesImportResult> {
    let ctx = core.require(Module::Sales, Action::Manage).await?;
    sales_import::import_sales(&ctx, data).await
}

#[tauri::command(rename_all = "snake_case")]
pub async fn import_products(core: State<'_, Core>, data: ImportRequest) -> Res<ImportResult> {
    let ctx = core.require(Module::Products, Action::Write).await?;
    sheet::import_products(&ctx, data).await
}

/// Pessoas de planilha, todas com a mesma senha provisória (trocada no primeiro acesso).
#[tauri::command(rename_all = "snake_case")]
pub async fn import_people(core: State<'_, Core>, data: PeopleImportRequest) -> Res<ImportResult> {
    let ctx = core.require(Module::Users, Action::Manage).await?;
    people_import::import_people(&ctx, data).await
}

#[tauri::command(rename_all = "snake_case")]
pub async fn import_customers(
    core: State<'_, Core>,
    data: CustomersImportRequest,
) -> Res<ImportResult> {
    let ctx = core.require(Module::Customers, Action::Write).await?;
    customers_import::import_customers(&ctx, data).await
}
