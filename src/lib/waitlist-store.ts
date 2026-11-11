/**
 * O contrato da fila de espera: o que se grava, o que se le, e quem guarda.
 *
 * Este modulo e a fronteira entre a rota publica (`POST /api/waitlist`), a
 * area do administrador (`/admin`) e o lugar onde o cadastro de fato mora.
 * Ele NAO sabe de SQLite: so define o tipo da linha, a interface do store e
 * um registro para trocar a implementacao. A implementacao de producao esta
 * em `src/lib/waitlist-sqlite.ts`; a de memoria, logo abaixo, serve aos testes
 * e a qualquer ambiente sem disco.
 *
 * Por que uma interface e nao o banco direto: os testes de integracao da area
 * admin e os de regressao do formulario nao precisam de um arquivo `.db` para
 * provar o que provam, e a rota publica nao deve saber se por baixo ha SQLite,
 * Postgres ou um Map. Trocar de banco e escrever outra classe aqui dentro.
 */

import type { Nationality } from "./waitlist";

/** Em que pe esta o cadastro. `pending` e quem ainda aguarda convite. */
export const WAITLIST_STATUSES = ["pending", "invited"] as const;
export type WaitlistStatus = (typeof WAITLIST_STATUSES)[number];

export function isWaitlistStatus(value: unknown): value is WaitlistStatus {
  return (
    typeof value === "string" &&
    (WAITLIST_STATUSES as readonly string[]).includes(value)
  );
}

/** O que a rota publica entrega para gravar. */
export type NewWaitlistEntry = {
  name: string;
  /** Ja normalizado: `trim()` + minusculas. A unicidade e sobre este valor. */
  email: string;
  telegram?: string;
  nationality?: Nationality;
  phone?: string;
};

/** A linha como sai do banco. */
export type WaitlistRecord = NewWaitlistEntry & {
  id: number;
  status: WaitlistStatus;
  /** ISO 8601, UTC. */
  createdAt: string;
  updatedAt: string;
  invitedAt: string | null;
};

export type WaitlistQuery = {
  /** Sem `status`, vem tudo. */
  status?: WaitlistStatus;
  /** Busca por trecho, sem diferenciar maiusculas, em nome e e-mail. */
  search?: string;
  /** Comeca em 1. */
  page?: number;
  pageSize?: number;
};

export type WaitlistPage = {
  items: WaitlistRecord[];
  total: number;
  page: number;
  pageSize: number;
};

export type AddResult =
  | { created: true; record: WaitlistRecord }
  /** E-mail ja estava na fila: nada foi gravado, e isto NAO e erro. */
  | { created: false; record: WaitlistRecord };

export interface WaitlistStore {
  /** Grava; se o e-mail ja existir, devolve a linha existente sem alterar. */
  add(entry: NewWaitlistEntry, now?: Date): Promise<AddResult>;
  list(query?: WaitlistQuery): Promise<WaitlistPage>;
  get(id: number): Promise<WaitlistRecord | null>;
  findByEmail(email: string): Promise<WaitlistRecord | null>;
  /** Devolve a linha atualizada, ou `null` se o id nao existe. */
  setStatus(
    id: number,
    status: WaitlistStatus,
    now?: Date,
  ): Promise<WaitlistRecord | null>;
  /** Quantos ha em cada status, para o cabecalho da tela do admin. */
  counts(): Promise<Record<WaitlistStatus, number>>;
  /** Tudo, na ordem de chegada, para a exportacao CSV. */
  all(): Promise<WaitlistRecord[]>;
}

export const DEFAULT_PAGE_SIZE = 50;
export const MAX_PAGE_SIZE = 200;

/** Normaliza paginacao e busca para as duas implementacoes se comportarem igual. */
export function normalizeQuery(query: WaitlistQuery = {}): Required<
  Pick<WaitlistQuery, "page" | "pageSize">
> &
  Pick<WaitlistQuery, "status" | "search"> {
  const page =
    Number.isInteger(query.page) && (query.page as number) > 0 ? (query.page as number) : 1;
  const requested =
    Number.isInteger(query.pageSize) && (query.pageSize as number) > 0
      ? (query.pageSize as number)
      : DEFAULT_PAGE_SIZE;
  const pageSize = Math.min(requested, MAX_PAGE_SIZE);
  const search = query.search?.trim().toLowerCase() || undefined;
  return { page, pageSize, status: query.status, search };
}

/**
 * Store em memoria. E a referencia de comportamento: o que ela faz, a de
 * SQLite tem de fazer igual, e os testes de contrato rodam contra as duas.
 */
export class MemoryWaitlistStore implements WaitlistStore {
  private rows: WaitlistRecord[] = [];
  private nextId = 1;

  async add(entry: NewWaitlistEntry, now = new Date()): Promise<AddResult> {
    const existing = this.rows.find((row) => row.email === entry.email);
    if (existing) return { created: false, record: { ...existing } };

    const iso = now.toISOString();
    const record: WaitlistRecord = {
      id: this.nextId++,
      name: entry.name,
      email: entry.email,
      telegram: entry.telegram,
      nationality: entry.nationality,
      phone: entry.phone,
      status: "pending",
      createdAt: iso,
      updatedAt: iso,
      invitedAt: null,
    };
    this.rows.push(record);
    return { created: true, record: { ...record } };
  }

  async list(query?: WaitlistQuery): Promise<WaitlistPage> {
    const { page, pageSize, status, search } = normalizeQuery(query);
    const filtered = this.rows.filter(
      (row) =>
        (!status || row.status === status) &&
        (!search ||
          row.name.toLowerCase().includes(search) ||
          row.email.includes(search)),
    );
    /* Mais recente primeiro: e o que o administrador quer ver ao abrir. */
    const sorted = [...filtered].sort((a, b) => b.id - a.id);
    const start = (page - 1) * pageSize;
    return {
      items: sorted.slice(start, start + pageSize).map((row) => ({ ...row })),
      total: filtered.length,
      page,
      pageSize,
    };
  }

  async get(id: number): Promise<WaitlistRecord | null> {
    const row = this.rows.find((candidate) => candidate.id === id);
    return row ? { ...row } : null;
  }

  async findByEmail(email: string): Promise<WaitlistRecord | null> {
    const row = this.rows.find((candidate) => candidate.email === email);
    return row ? { ...row } : null;
  }

  async setStatus(
    id: number,
    status: WaitlistStatus,
    now = new Date(),
  ): Promise<WaitlistRecord | null> {
    const row = this.rows.find((candidate) => candidate.id === id);
    if (!row) return null;
    row.status = status;
    row.updatedAt = now.toISOString();
    row.invitedAt = status === "invited" ? now.toISOString() : null;
    return { ...row };
  }

  async counts(): Promise<Record<WaitlistStatus, number>> {
    const counts: Record<WaitlistStatus, number> = { pending: 0, invited: 0 };
    for (const row of this.rows) counts[row.status] += 1;
    return counts;
  }

  async all(): Promise<WaitlistRecord[]> {
    return this.rows.map((row) => ({ ...row }));
  }
}

/* ------------------------------------------------------------------------ */
/* Registro: quem e o store deste processo.                                  */
/* ------------------------------------------------------------------------ */

type Registry = { store: WaitlistStore | null; factory: (() => WaitlistStore) | null };

/* Em `globalThis` para sobreviver ao HMR do `next dev`: cada recarga do modulo
   criaria outro store (e, no caso do SQLite, outra conexao). */
const REGISTRY_KEY = Symbol.for("wone.waitlist-store");
const registry: Registry = ((globalThis as Record<symbol, unknown>)[REGISTRY_KEY] ??=
  { store: null, factory: null }) as Registry;

/**
 * A implementacao de producao se registra aqui ao ser importada
 * (`src/lib/waitlist-sqlite.ts` chama isto no topo). Assim este modulo, que o
 * formulario tambem alcanca por tipos, nunca importa `node:sqlite`.
 */
export function registerWaitlistStoreFactory(factory: () => WaitlistStore) {
  registry.factory = factory;
}

/** Testes trocam o store por um de memoria; `null` volta ao de producao. */
export function setWaitlistStoreForTests(store: WaitlistStore | null) {
  registry.store = store;
}

export function getWaitlistStore(): WaitlistStore {
  if (registry.store) return registry.store;
  if (!registry.factory) {
    throw new Error(
      "[waitlist] nenhum store registrado: importe `@/lib/waitlist-sqlite` " +
        "no servidor ou chame setWaitlistStoreForTests nos testes.",
    );
  }
  registry.store = registry.factory();
  return registry.store;
}
