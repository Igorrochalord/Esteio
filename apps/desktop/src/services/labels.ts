import type { Role } from "./types";
import { t } from "../i18n";

export const ROLE_LABEL: Record<Role, string> = {
  owner: t("Proprietário"),
  admin: t("Administrador"),
  user: t("Usuário"),
};

export const ACTION_LABEL: Record<string, string> = {
  "company.create": t("Empresa criada"),
  "company.update": t("Dados da empresa alterados"),
  "branding.update": t("Cores alteradas"),
  "branding.logo_upload": t("Logo enviado"),
  "branding.logo_remove": t("Logo removido"),
  "user.create": t("Pessoa adicionada"),
  "user.update": t("Pessoa alterada"),
  "user.deactivate": t("Pessoa desativada"),
  "user.register": t("Pediu cadastro"),
  "user.approve": t("Cadastro aprovado"),
  "user.reject": t("Cadastro recusado"),
  "user.password_reset": t("Senha redefinida"),
  "auth.login": t("Entrou no sistema"),
  "backup.create": t("Cópia de segurança criada"),
  "backup.restore": t("Cópia de segurança restaurada"),
  "product.create": t("Produto cadastrado"),
  "product.update": t("Produto alterado"),
  "product.import": t("Produtos importados de planilha"),
  "category.create": t("Categoria criada"),
  "customer.create": t("Cliente cadastrado"),
  "customer.update": t("Cliente alterado"),
  "sale.create": t("Venda registrada"),
  "sale.cancel": t("Venda cancelada"),
  "bank_account.create": t("Conta bancária criada"),
  "bank_account.update": t("Conta bancária alterada"),
  "fin_category.create": t("Categoria financeira criada"),
  "fin_category.update": t("Categoria financeira alterada"),
  "fin_entry.create": t("Título lançado"),
  "fin_entry.update": t("Título alterado"),
  "fin_entry.receive": t("Recebimento registrado"),
  "fin_entry.pay": t("Pagamento registrado"),
  "fin_entry.unpay": t("Baixa estornada"),
  "fin_entry.cancel": t("Título cancelado"),
  "bank_tx.create": t("Lançamento avulso"),
  "bank_tx.transfer": t("Transferência entre contas"),
  "bank_tx.delete": t("Lançamento excluído"),
  "bank_tx.ofx_import": t("Extrato importado"),
  "os.create": t("Ordem de serviço aberta"),
  "os.invoice": t("Ordem de serviço faturada"),
  "os.cancel": t("Ordem de serviço cancelada"),
  "integration.create": t("Integração configurada"),
  "integration.update": t("Integração alterada"),
  "integration.delete": t("Integração removida"),
  "integration.job_retry": t("Envio repetido"),
  "integration.job_cancel": t("Envio cancelado"),
  "integration.authorize": t("Integração autorizada no navegador"),
  "user.language": t("Idioma alterado"),
  "sale.import": t("Vendas importadas de planilha"),
  "user.import": t("Pessoas importadas de planilha"),
  "customer.import": t("Clientes importados de planilha"),
  "user.password_change": t("Senha trocada pela própria pessoa"),
  "pix_charge.create": t("Cobrança PIX gerada"),
  "pix_charge.paid": t("PIX recebido"),
  "pix_charge.cancel": t("Cobrança PIX cancelada"),
};

const dateTime = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short" });
export const formatDateTime = (iso: string | null) => (iso ? dateTime.format(new Date(iso)) : "—");

export function formatCnpj(digits: string | null): string {
  if (!digits || digits.length !== 14) return digits ?? "—";
  return digits.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5");
}

/** Campos mostrados no histórico, com nome legível. Os demais (ids, chaves internas) ficam ocultos. */
export const FIELD_LABEL: Record<string, string> = {
  name: t("nome"),
  provider: t("integração"),
  environment: t("ambiente"),
  enabled: t("ativada"),
  credenciais: t("credenciais"),
  kind: t("tipo"),
  email: t("e-mail"),
  role: t("papel"),
  is_active: t("ativo"),
  cnpj: t("CNPJ"),
  primary_color: t("cor principal"),
  secondary_color: t("cor do menu"),
  file: t("arquivo"),
  code: t("código"),
  price: t("preço"),
  cost: t("custo"),
  unit: t("unidade"),
  min_stock: t("estoque mínimo"),
  track_stock: t("controla estoque"),
  active: t("ativo"),
  document: t("CPF/CNPJ"),
  phone: t("telefone"),
  city: t("cidade"),
  state: t("UF"),
  number: t("nº"),
  total: t("total"),
  payment_method: t("pagamento"),
  reason: t("motivo"),
  created: t("criados"),
  updated: t("atualizados"),
  safety_copy: t("cópia do estado anterior"),
};

export function formatValue(field: string, value: unknown): string {
  if (value === null || value === undefined || value === "") return t("vazio");
  if (field === "role" && typeof value === "string" && value in ROLE_LABEL) {
    return ROLE_LABEL[value as Role].toLowerCase();
  }
  if (typeof value === "boolean") return value ? t("sim") : t("não");
  if (field === "cnpj") return formatCnpj(String(value));
  return String(value);
}

export const UNIT_OPTIONS = [
  { value: "un", label: "un" },
  { value: "kg", label: "kg" },
  { value: "g", label: "g" },
  { value: "l", label: "l" },
  { value: "ml", label: "ml" },
  { value: "cx", label: "cx" },
  { value: "pct", label: "pct" },
  { value: "m", label: "m" },
  { value: "h", label: "h" },
  { value: "kit", label: "kit" },
  { value: "serv", label: "serv" },
];

export const OS_STATUS_LABEL: Record<string, string> = {
  aberta: t("Aberta"),
  em_andamento: t("Em andamento"),
  aguardando: t("Aguardando"),
  concluida: t("Concluída"),
  faturada: t("Faturada"),
  cancelada: t("Cancelada"),
};

export const PAYMENT_LABEL: Record<string, string> = {
  dinheiro: t("Dinheiro"),
  pix: t("Pix"),
  credito: t("Cartão de crédito"),
  debito: t("Cartão de débito"),
  fiado: t("Fiado"),
  outro: t("Outro"),
};

export const PIX_STATUS_LABEL: Record<string, string> = {
  gerando: t("Gerando"),
  aguardando: t("Aguardando pagamento"),
  pago: t("Pago"),
  expirado: t("Expirado"),
  cancelado: t("Cancelado"),
  erro: t("Erro"),
};

export const MOVEMENT_LABEL: Record<string, string> = {
  entrada: t("Entrada"),
  saida: t("Saída"),
  ajuste: t("Ajuste (contagem)"),
  venda: t("Venda"),
  estorno_venda: t("Cancelamento de venda"),
};

export const UF_OPTIONS = [
  "AC", "AL", "AP", "AM", "BA", "CE", "DF", "ES", "GO", "MA", "MT", "MS", "MG", "PA",
  "PB", "PR", "PE", "PI", "RJ", "RN", "RS", "RO", "RR", "SC", "SP", "SE", "TO",
].map((uf) => ({ value: uf, label: uf }));

export function formatDocument(doc: string | null): string {
  if (!doc) return "";
  if (doc.length === 11) return doc.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, "$1.$2.$3-$4");
  return formatCnpj(doc);
}

export const ACCOUNT_KIND_LABEL: Record<string, string> = {
  caixa: t("Caixa (dinheiro)"),
  corrente: t("Conta corrente"),
  poupanca: t("Poupança"),
  carteira: t("Carteira digital"),
};

export const DRE_GROUP_LABEL: Record<string, string> = {
  receita_vendas: t("Receita de vendas e serviços"),
  outras_receitas: t("Outras receitas"),
  receitas_financeiras: t("Receitas financeiras"),
  deducoes: t("Deduções"),
  impostos: t("Impostos"),
  custos: t("Custos (compras)"),
  despesas_operacionais: t("Despesas operacionais"),
  despesas_pessoal: t("Despesas com pessoal"),
  despesas_financeiras: t("Despesas financeiras"),
  investimentos: t("Investimentos"),
  compras_estoque: t("Compras de mercadoria (estoque)"),
};

/** Nome legível de cada tipo de trabalho da fila de integrações. */
export const JOB_KIND_LABEL: Record<string, string> = {
  "pix.create": t("Gerar cobrança PIX"),
  "pix.poll": t("Conferir pagamento PIX"),
  "pix.cancel": t("Cancelar cobrança PIX"),
  "orders.sync": t("Buscar pedidos on-line"),
  "nfse.emit": t("Emitir NFS-e"),
};
