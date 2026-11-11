import type { WaitlistStatus } from "@/lib/waitlist-store";

/**
 * O status de uma linha da fila, em pilula.
 *
 * Cor NAO e o unico sinal: o rotulo escrito e que informa, e e por isso que o
 * chip tem texto em vez de ser um ponto colorido. Laranja e "ainda aguarda";
 * creme apagado e "ja foi convidado" — o que ainda pede acao chama mais
 * atencao que o que ja esta resolvido.
 */
export function StatusChip({ status }: { status: WaitlistStatus }) {
  const convidado = status === "invited";
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-1 text-[12px] font-medium whitespace-nowrap ${
        convidado
          ? "border-line-strong text-faint"
          : "border-brand/40 text-brand"
      }`}
    >
      {convidado ? "Convidado" : "Aguardando"}
    </span>
  );
}
