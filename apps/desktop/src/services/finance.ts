// Regras de exibição do financeiro (compartilhadas entre telas).
import { isoDay } from "./format";
import type { FinEntry } from "./types";
import { t } from "../i18n";

const today = () => isoDay(new Date());

/** Situação exibida: vencido = em aberto com vencimento antes de hoje. */
export function entryStatus(e: FinEntry): { label: string; tone: "ok" | "warn" | "danger" | "" } {
  if (e.status === "pago") return { label: e.kind === "receber" ? t("Recebido") : t("Pago"), tone: "ok" };
  if (e.status === "cancelado") return { label: t("Cancelado"), tone: "" };
  if (e.due_date < today()) return { label: t("Vencido"), tone: "danger" };
  if (e.due_date === today()) return { label: t("Vence hoje"), tone: "warn" };
  return { label: t("Em aberto"), tone: "" };
}
