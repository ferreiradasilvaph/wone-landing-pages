"use client";

import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import { depoisDoLcp } from "@/lib/depoisDoLcp";

const SuporteChat = dynamic(() => import("./SuporteChat").then((m) => m.SuporteChat), { ssr: false });

/** O chat só é baixado depois do LCP: ele não pesa na abertura da página. */
export function Suporte() {
  const [pronto, setPronto] = useState(false);
  useEffect(() => {
    const ctrl = new AbortController();
    depoisDoLcp({ sinal: ctrl.signal }).then(() => setPronto(true));
    return () => ctrl.abort();
  }, []);
  return pronto ? <SuporteChat /> : null;
}
