import { anel } from "./geometria";

/**
 * A NASCENTE do fio da margem: os dois anéis da marca, pequenos (27 px), em
 * traço — o fio sai do logotipo e desce pela página. Estático, sem JavaScript
 * (o `Section` é componente de servidor).
 */
export const ANEIS_NASCENTE = (
  <svg className="fio-margem-nasce" viewBox="-40 -40 918 602" width={27} height={18} fill="none" aria-hidden focusable="false">
    <g stroke="#ff9a3c" strokeWidth={46} strokeLinecap="round" opacity={0.85}>
      <path d={anel("A")} />
      <path d={anel("B")} />
    </g>
  </svg>
);
