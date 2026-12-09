import type { PlanCode } from "./types";
import { t } from "../i18n";

/** Textos dos planos (preços e limites vêm do núcleo: plans.rs). */
export const PLAN_COPY: Record<PlanCode, { name: string; tagline: string; audience: string; features: string[]; missing?: string[] }> = {
  gratuito: {
    name: t("Gratuito"),
    tagline: t("Para organizar a gestão"),
    audience: t("Pessoa física ou jurídica"),
    features: [t("Gestão financeira"), "Cadastros, vendas e estoque", t("Até 3 contas bancárias"), t("Usuários ilimitados"), t("Suporte por e-mail")],
    missing: [t("Emissão de NFS-e"), t("Ordens de serviço")],
  },
  starter: {
    name: t("Starter"),
    tagline: t("Para quem está começando"),
    audience: t("Autônomos e pequenas empresas"),
    features: [
      t("Tudo do Gratuito"),
      t("Emissão de NFS-e (25 por mês)"),
      t("Ordens de serviço ilimitadas"),
      t("Contas bancárias ilimitadas"),
      t("Conciliação bancária"),
      t("Até 5 CNPJs adicionais"),
      t("Suporte por e-mail, WhatsApp e telefone"),
    ],
  },
  platinum: {
    name: t("Platinum"),
    tagline: t("Para crescer com volume"),
    audience: t("Empresas em expansão"),
    features: [t("Tudo do Starter"), t("100 NFS-e por mês"), t("Relatórios avançados com DRE"), t("Até 10 CNPJs adicionais"), t("Suporte prioritário")],
  },
  infinite: {
    name: t("Infinite"),
    tagline: t("Para quem não pode parar"),
    audience: t("Alto volume e atendimento exclusivo"),
    features: [t("Tudo do Platinum"), t("1.000 NFS-e por mês"), t("CNPJs adicionais ilimitados"), t("Suporte prioritário dedicado")],
  },
};
