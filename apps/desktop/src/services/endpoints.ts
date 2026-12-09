import { tMsg } from "../i18n";
import { call } from "./api";
import type {
  PixCharge,
  PixProviderOption,
  IntegrationCatalogItem,
  IntegrationJob,
  IntegrationOut,
  IntegrationSave,
  JobStatus,
  QueueSummary,
  TickReport,
  AuditEntry,
  BankAccount,
  BankTx,
  CashFlow,
  Dre,
  EntryKind,
  FinCategory,
  FinEntry,
  FinanceSummary,
  OfxPreview,
  BackupInfo,
  Branding,
  Category,
  Company,
  Customer,
  CustomersReport,
  Dec,
  ImportField,
  ImportPreview,
  ImportResult,
  SalesImportField,
  SalesImportResult,
  Me,
  OsInput,
  OsItemInput,
  OsStatus,
  ServiceOrder,
  Movement,
  Page,
  PlanItem,
  PaymentMethod,
  Product,
  ProductsReport,
  ReportQuery,
  Role,
  Sale,
  SalesSummary,
  SellerOption,
  SellerRow,
  SheetInput,
  StockReport,
  User,
} from "./types";

export const authApi = {
  setupStatus: () => call<{ configured: boolean }>("setup_status"),
  /** nome, cores e logo da empresa para a tela de entrada (sem login) */
  loginBranding: () => call<Branding | null>("login_branding"),
  /** pedido de acesso: fica aguardando aprovação de um administrador */
  register: (data: { name: string; email: string; password: string }) => call<void>("register", { data }),
  login: (email: string, password: string) => call<Me>("login", { email, password }),
  logout: () => call<void>("logout"),
  me: () => call<Me>("me"),
  /** idioma da interface da própria pessoa */
  setLanguage: (language: string) => call<Me>("me_set_language", { language }),
  changePassword: (current_password: string, new_password: string) =>
    call<Me>("me_change_password", { current_password, new_password }),
  plans: () => call<PlanItem[]>("plans_catalog"),
};

export interface OnboardingInput {
  company: { name: string; cnpj: string | null; primary_color: string; secondary_color: string };
  owner: { name: string; email: string; password: string };
}

/** Lê o arquivo como data URL (o núcleo confere se é PNG/JPEG de verdade). */
function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

export const companyApi = {
  onboard: (data: OnboardingInput) => call<Me>("onboard", { data }),
  get: () => call<Company>("company_get"),
  update: (data: { name?: string; cnpj?: string | null }) => call<Company>("company_update", { data }),
  updateBranding: (data: { primary_color?: string; secondary_color?: string }) =>
    call<Branding>("branding_update", { data }),
  uploadLogo: async (file: File) => call<Branding>("logo_upload", { content: await readAsDataUrl(file) }),
  removeLogo: () => call<Branding>("logo_remove"),
};

export const usersApi = {
  list: () => call<User[]>("users_list"),
  create: (data: { name: string; email: string; password: string; role: Exclude<Role, "owner"> }) =>
    call<User>("users_create", { data }),
  update: (id: string, data: { name?: string; role?: Exclude<Role, "owner">; is_active?: boolean }) =>
    call<User>("users_update", { user_id: id, data }),
  approve: (id: string, role: Exclude<Role, "owner">) => call<User>("users_approve", { user_id: id, role }),
  reject: (id: string) => call<void>("users_reject", { user_id: id }),
  resetPassword: (id: string, password: string) =>
    call<void>("users_reset_password", { user_id: id, password }),
};

export const auditApi = {
  list: (query: { limit: number; offset: number; entity?: string }) =>
    call<Page<AuditEntry>>("audit_list", { query }),
};

export const backupApi = {
  list: () => call<BackupInfo[]>("backup_list"),
  /** sem `dest`, salva na pasta de backups do app */
  create: (dest?: string) => call<BackupInfo>("backup_create", { dest: dest ?? null }),
  restore: (path: string) => call<BackupInfo>("backup_restore", { path }),
};

export interface ProductInput {
  code?: string;
  barcode?: string | null;
  name: string;
  category_id?: string | null;
  unit?: string;
  price: Dec;
  cost?: Dec | null;
  track_stock?: boolean;
  min_stock?: Dec | null;
  initial_stock?: Dec | null;
}

/** Edição parcial: só os campos enviados mudam; `null` limpa campos opcionais. */
export type ProductPatch = Partial<{
  code: string;
  barcode: string | null;
  name: string;
  category_id: string | null;
  unit: string;
  price: Dec;
  cost: Dec;
  track_stock: boolean;
  min_stock: Dec;
  active: boolean;
}>;

export const productsApi = {
  list: () => call<Product[]>("products_list"),
  create: (data: ProductInput) => call<Product>("products_create", { data }),
  update: (id: string, data: ProductPatch) => call<Product>("products_update", { id, data }),
  moveStock: (data: { product_id: string; kind: "entrada" | "saida" | "ajuste"; qty: Dec; unit_cost?: Dec | null; note?: string | null }) =>
    call<Product>("stock_move", { data }),
  movements: (query: { product_id?: string; from?: string; to?: string; limit?: number }) =>
    call<Movement[]>("stock_movements", { query }),
  categories: () => call<Category[]>("categories_list"),
  createCategory: (name: string) => call<Category>("categories_create", { name }),
  renameCategory: (id: string, name: string) => call<void>("categories_rename", { id, name }),
  deleteCategory: (id: string) => call<void>("categories_delete", { id }),
};

export type CustomerInput = Omit<Customer, "id" | "active" | "created_at" | "updated_at">;

export const customersApi = {
  list: () => call<Customer[]>("customers_list"),
  create: (data: Partial<CustomerInput> & { name: string }) => call<Customer>("customers_create", { data }),
  update: (id: string, data: Partial<CustomerInput & { active: boolean }>) =>
    call<Customer>("customers_update", { id, data }),
};

export interface SaleInput {
  customer_id?: string | null;
  seller_id?: string | null;
  payment_method: PaymentMethod;
  discount?: Dec | null;
  notes?: string | null;
  sold_at?: string | null;
  tz_offset_minutes?: number;
  /** serviço que cobra o PIX (baixa automática); ausente = PIX já recebido */
  pix_provider?: string | null;
  items: { product_id: string; qty: Dec; unit_price?: Dec | null; discount?: Dec | null }[];
}

export const salesApi = {
  list: (query: { from?: string; to?: string; status?: string; customer_id?: string; seller_id?: string; limit?: number }) =>
    call<Sale[]>("sales_list", { query }),
  get: (id: string) => call<Sale>("sales_get", { id }),
  create: (data: SaleInput) => call<Sale>("sales_create", { data }),
  cancel: (id: string, reason: string) => call<Sale>("sales_cancel", { id, reason }),
  sellers: () => call<SellerOption[]>("sellers_list"),
};

// textos montados no núcleo (em português) saem no idioma de quem usa
const pixOut = (c: PixCharge): PixCharge => ({ ...c, provider_name: tMsg(c.provider_name), error: c.error && tMsg(c.error) });
const integrationOut = (i: IntegrationOut): IntegrationOut => ({ ...i, status_detail: i.status_detail && tMsg(i.status_detail) });

export const pixApi = {
  providers: () =>
    call<PixProviderOption[]>("pix_providers").then((list) => list.map((p) => ({ ...p, name: tMsg(p.name) }))),
  forSale: (sale_id: string) => call<PixCharge | null>("pix_for_sale", { sale_id }).then((c) => c && pixOut(c)),
  check: (id: string) => call<PixCharge>("pix_check", { id }).then(pixOut),
  paidSince: (since: string) => call<PixCharge[]>("pix_paid_since", { since }).then((l) => l.map(pixOut)),
  cancel: (id: string) => call<PixCharge>("pix_cancel", { id }).then(pixOut),
  create: (sale_id: string, provider: string) => call<PixCharge>("pix_new", { sale_id, provider }).then(pixOut),
};

export const reportsApi = {
  sales: (query: ReportQuery) => call<SalesSummary>("report_sales", { query }),
  products: (query: ReportQuery) => call<ProductsReport>("report_products", { query }),
  stock: (query: ReportQuery) => call<StockReport>("report_stock", { query }),
  customers: (query: ReportQuery) => call<CustomersReport>("report_customers", { query }),
  sellers: (query: ReportQuery) => call<SellerRow[]>("report_sellers", { query }),
};

const rowError = (e: { row: number; message: string }) => ({ ...e, message: tMsg(e.message) });

export const sheetApi = {
  exportXlsx: (path: string, sheets: SheetInput[]) => call<void>("export_xlsx", { path, sheets }),
  preview: (path: string, kind?: "products" | "sales" | "people" | "customers") => call<ImportPreview>("import_preview", { path, kind }),
  importProducts: (data: { path: string; mapping: Partial<Record<ImportField, number>>; update_existing: boolean }) =>
    call<ImportResult>("import_products", { data }).then((r) => ({ ...r, errors: r.errors.map(rowError) })),
  importSales: (data: { path: string; mapping: Partial<Record<SalesImportField, number>>; tz_offset_minutes: number }) =>
    call<SalesImportResult>("import_sales", { data }).then((r) => ({ ...r, errors: r.errors.map(rowError) })),
  importPeople: (data: { path: string; mapping: Record<string, number>; password: string }) =>
    call<ImportResult>("import_people", { data }).then((r) => ({ ...r, errors: r.errors.map(rowError) })),
  importCustomers: (data: { path: string; mapping: Record<string, number> }) =>
    call<ImportResult>("import_customers", { data }).then((r) => ({ ...r, errors: r.errors.map(rowError) })),
};

export interface EntryInput {
  kind: EntryKind;
  description: string;
  category_id: string;
  customer_id?: string | null;
  counterparty?: string | null;
  amount: Dec;
  issue_date?: string | null;
  due_date: string;
  installments?: number | null;
  repeat_months?: number | null;
  document?: string | null;
  notes?: string | null;
}

export const financeApi = {
  accounts: () => call<BankAccount[]>("fin_accounts"),
  createAccount: (data: { name: string; kind: string; bank_name?: string | null; agency?: string | null; account_number?: string | null; initial_balance?: Dec | null; opening_date?: string | null; is_default?: boolean }) =>
    call<BankAccount>("fin_account_create", { data }),
  updateAccount: (id: string, data: Record<string, unknown>) => call<BankAccount>("fin_account_update", { id, data }),
  categories: () => call<FinCategory[]>("fin_categories"),
  createCategory: (data: { name: string; kind: string; dre_group: string }) => call<FinCategory>("fin_category_create", { data }),
  updateCategory: (id: string, data: { name?: string; dre_group?: string; active?: boolean }) => call<void>("fin_category_update", { id, data }),
  entries: (query: { kind?: EntryKind; status?: string; due_from?: string; due_to?: string; customer_id?: string }) =>
    call<FinEntry[]>("fin_entries", { query }),
  createEntry: (data: EntryInput) => call<FinEntry[]>("fin_entry_create", { data }),
  updateEntry: (id: string, data: Record<string, unknown>) => call<FinEntry>("fin_entry_update", { id, data }),
  pay: (id: string, data: { date: string; amount?: Dec | null; bank_account_id?: string | null; payment_method?: string | null }) =>
    call<FinEntry>("fin_entry_pay", { id, data }),
  unpay: (id: string) => call<FinEntry>("fin_entry_unpay", { id }),
  cancel: (id: string) => call<FinEntry>("fin_entry_cancel", { id }),
  transactions: (query: { bank_account_id?: string; from?: string; to?: string }) => call<BankTx[]>("fin_transactions", { query }),
  createTransaction: (data: { bank_account_id: string; date: string; kind: "entrada" | "saida"; amount: Dec; description: string; category_id?: string | null }) =>
    call<void>("fin_transaction_create", { data }),
  transfer: (data: { from_account_id: string; to_account_id: string; date: string; amount: Dec; description?: string | null }) =>
    call<void>("fin_transfer", { data }),
  deleteTransaction: (id: string) => call<void>("fin_transaction_delete", { id }),
  ofxPreview: (bank_account_id: string, path: string) => call<OfxPreview>("fin_ofx_preview", { bank_account_id, path }),
  ofxImport: (data: { bank_account_id: string; path: string; create_new: boolean; income_category_id?: string | null; expense_category_id?: string | null }) =>
    call<{ reconciled: number; created: number; skipped: number }>("fin_ofx_import", { data }),
  cashFlow: (query: { from: string; to: string; group?: "day" | "month" }) => call<CashFlow>("fin_cash_flow", { query }),
  dre: (query: { from_month: string; to_month: string; tz_offset_minutes: number }) =>
    call<Dre>("fin_dre", { query }).then((d) => ({ ...d, lines: d.lines.map((l) => ({ ...l, label: tMsg(l.label) })) })),
  summary: (today: string) => call<FinanceSummary>("fin_summary", { today }),
};

export const osApi = {
  list: (query: { status?: string; customer_id?: string; technician_id?: string } = {}) => call<ServiceOrder[]>("os_list", { query }),
  get: (id: string) => call<ServiceOrder>("os_get", { id }),
  create: (data: OsInput) => call<ServiceOrder>("os_create", { data }),
  update: (id: string, data: Record<string, unknown>) => call<ServiceOrder>("os_update", { id, data }),
  setItems: (id: string, items: OsItemInput[]) => call<ServiceOrder>("os_set_items", { id, items }),
  changeStatus: (id: string, status: OsStatus, note?: string | null) => call<ServiceOrder>("os_change_status", { id, status, note: note ?? null }),
  addNote: (id: string, note: string) => call<ServiceOrder>("os_add_note", { id, note }),
  invoice: (id: string, data: { payment_method: PaymentMethod; seller_id?: string | null; tz_offset_minutes: number }) =>
    call<ServiceOrder>("os_invoice", { id, data }),
  cancel: (id: string, reason: string) => call<ServiceOrder>("os_cancel", { id, reason }),
};

export const integrationsApi = {
  catalog: () =>
    call<IntegrationCatalogItem[]>("integrations_catalog").then((items) =>
      items.map((it) => ({
        ...it,
        name: tMsg(it.name),
        description: tMsg(it.description),
        fields: it.fields.map((f) => ({ ...f, label: tMsg(f.label), help: f.help && tMsg(f.help) })),
        integration: it.integration && integrationOut(it.integration),
      })),
    ),
  save: (data: IntegrationSave) => call<IntegrationOut>("integrations_save", { data }).then(integrationOut),
  test: (provider: string) => call<IntegrationOut>("integrations_test", { provider }).then(integrationOut),
  remove: (provider: string) => call<void>("integrations_remove", { provider }),
  jobs: (status?: JobStatus | "") =>
    call<IntegrationJob[]>("integrations_jobs", { filter: { status: status || null } }).then((l) =>
      l.map((j) => ({ ...j, last_error: j.last_error && tMsg(j.last_error) })),
    ),
  summary: () => call<QueueSummary>("integrations_summary"),
  retry: (id: string) => call<void>("integrations_job_retry", { id }),
  cancel: (id: string) => call<void>("integrations_job_cancel", { id }),
  runNow: () => call<TickReport>("integrations_run_now"),
  authorize: (provider: string) => call<string>("integrations_authorize", { provider }),
  oauthCode: (provider: string, code: string) =>
    call<IntegrationOut>("integrations_oauth_code", { provider, code }).then(integrationOut),
};
