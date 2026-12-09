import { CheckCircle2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { pixApi } from "../services/endpoints";
import { dateTime, money } from "../services/format";
import type { PixCharge } from "../services/types";
import { Dialog } from "./Dialog";
import { t } from "../i18n";

/** De quanto em quanto tempo procura PIX pagos (a fila confere a cada 15 s). */
const POLL_MS = 5000;
/** Folga entre uma consulta e outra, para não perder pagamento gravado no meio da conta. */
const OVERLAP_MS = 3000;

/**
 * Aviso em janela quando um PIX de venda é pago, em qualquer tela do sistema e mesmo com
 * a venda já fechada (a baixa é feita pela fila em segundo plano). Só avisa pagamentos
 * que acontecem com o sistema aberto.
 */
export function PixPaidAlert({ enabled }: { enabled: boolean }) {
  const [queue, setQueue] = useState<PixCharge[]>([]);
  const seen = useRef(new Set<string>());

  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    let since = new Date().toISOString();
    const tick = async () => {
      const startedAt = Date.now();
      try {
        const paid = await pixApi.paidSince(since);
        if (!alive) return;
        since = new Date(startedAt - OVERLAP_MS).toISOString();
        const fresh = paid.filter((c) => !seen.current.has(c.id));
        if (!fresh.length) return;
        fresh.forEach((c) => seen.current.add(c.id));
        setQueue((q) => [...q, ...fresh]);
      } catch {
        // sem permissão ou sem conexão com o núcleo: tenta de novo na próxima rodada
      }
    };
    const timer = window.setInterval(tick, POLL_MS);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [enabled]);

  const current = queue[0];
  const close = () => setQueue((q) => q.slice(1));

  return (
    <Dialog open={!!current} title={t("PIX recebido")} onClose={close}>
      {current && (
        <div className="stack">
          <div className="pix-paid">
            <CheckCircle2 aria-hidden />
            <div>
              <strong>
                {t("Venda nº {sale_number} paga: {amount}", { sale_number: current.sale_number, amount: money(current.amount) })}
              </strong>
              <p className="muted">
                {t("{provider_name}{valor} · baixa feita no financeiro.", { provider_name: current.provider_name, valor: current.paid_at ? ` · ${dateTime(current.paid_at)}` : "" })}
              </p>
            </div>
          </div>
          {current.sandbox && (
            <p className="pix-sandbox">{t("Ambiente de teste: este pagamento é fictício.")}</p>
          )}
          <div className="row row--end">
            {queue.length > 1 && <span className="muted">{t("Mais {length} pagamento(s) recebido(s)", { length: queue.length - 1 })}</span>}
            <button type="button" className="btn btn--primary" onClick={close}>
              {t("OK")}
            </button>
          </div>
        </div>
      )}
    </Dialog>
  );
}
