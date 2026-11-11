/**
 * Onde a fila de espera realmente mora: um arquivo SQLite no disco do
 * container.
 *
 * Antes do banco, `POST /api/waitlist` so tinha dois destinos: o webhook, se
 * `WAITLIST_WEBHOOK_URL` estivesse definida, e o `console.log`. Sem a variavel
 * — que e o estado do deploy que esta no ar —, todo cadastro feito em producao
 * morria no log do container: o visitante lia "voce esta na fila" e nao havia
 * fila nenhuma.
 *
 * Por que `node:sqlite` e nao Postgres, Redis ou um JSON: o site e um container
 * so no Easypanel e a fila e uma tabela de algumas centenas de linhas que so o
 * administrador le. `node:sqlite` e MODULO DO NODE (estavel desde a 22.13, sem
 * flag; producao roda 22.14, local 24), então o banco nao acrescenta
 * dependencia ao `package.json`, nao precisa compilar nativo no Nixpacks e nao
 * acrescenta um servico ao deploy. O que ele exige e um volume montado em
 * `/app/data` — sem isso, o arquivo vai embora no proximo deploy, e e so por
 * isso que `DATA_DIR` existe.
 *
 * Por que `process.getBuiltinModule` e nao `import { DatabaseSync }`: o import
 * atravessa o bundler, e um modulo nativo do Node no grafo do Turbopack e
 * pedido para o build quebrar no pior momento (e nao da para conferir aqui: a
 * maquina nao tem memoria para `next build`). `getBuiltinModule` passa por fora
 * do bundler e pega o modulo do runtime, que e o que se quer de qualquer forma.
 * O `import type` continua dando os tipos, sem gerar import nenhum.
 */

import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import type * as Sqlite from "node:sqlite";
import {
  normalizeQuery,
  registerWaitlistStoreFactory,
  type AddResult,
  type NewWaitlistEntry,
  type WaitlistPage,
  type WaitlistQuery,
  type WaitlistRecord,
  type WaitlistStatus,
  type WaitlistStore,
} from "./waitlist-store";
import { isNationality } from "./waitlist";

const { DatabaseSync } = process.getBuiltinModule("node:sqlite") as typeof Sqlite;

/** Banco em memoria: sem arquivo, sem pasta, sem WAL. */
const IN_MEMORY = ":memory:";

/** Versao do esquema que este codigo espera. Ver `migrate`. */
const SCHEMA_VERSION = 1;

/**
 * Conexoes abertas, por caminho de arquivo.
 *
 * Em `globalThis` porque o HMR do `next dev` reavalia o modulo a cada
 * salvamento: sem isto, cada edicao abriria OUTRA conexao com o mesmo arquivo e
 * as antigas ficariam penduradas ate o processo morrer. `Symbol.for` e o que
 * faz duas copias do modulo (a antiga e a nova) encontrarem o mesmo registro.
 */
const POOL_KEY = Symbol.for("wone.waitlist-sqlite");
const pool: Map<string, Sqlite.DatabaseSync> = ((
  globalThis as Record<symbol, unknown>
)[POOL_KEY] ??= new Map()) as Map<string, Sqlite.DatabaseSync>;

/** O arquivo de producao. Lido na construcao, não no topo, por causa dos testes. */
function defaultPath(): string {
  return `${process.env.DATA_DIR ?? "./data"}/wone.db`;
}

function open(path: string): Sqlite.DatabaseSync {
  const existente = pool.get(path);
  if (existente) return existente;

  if (path !== IN_MEMORY) {
    /* A pasta pode nao existir: volume novo no Easypanel, `git clone` limpo. */
    mkdirSync(dirname(path), { recursive: true });
  }

  const db = new DatabaseSync(path);

  try {
    /* WAL: leitura (a tela do admin) nao espera escrita (o cadastro). Em
       `:memory:` o SQLite ignora o pedido e devolve "memory"; o try/catch e
       para o caso de a build do Node recusar o PRAGMA em vez de ignora-lo. */
    db.exec("PRAGMA journal_mode = WAL");
  } catch {
    /* Sem WAL o banco funciona igual, so serializa mais. */
  }
  /* Em vez de devolver SQLITE_BUSY na hora, espera 5 s pelo lock. Dois pedidos
     simultaneos sao comuns; erro por disputa de lock seria 500 gratuito. */
  db.exec("PRAGMA busy_timeout = 5000");
  db.exec("PRAGMA foreign_keys = ON");

  migrate(db);
  pool.set(path, db);
  return db;
}

/**
 * Migracoes em codigo, numeradas por `PRAGMA user_version`.
 *
 * Nao e framework de migracao: e um `if` por versao, rodando a cada abertura.
 * Com uma tabela e um container, uma pasta de arquivos `.sql` com ferramenta de
 * CLI seria mais cerimonia do que o problema pede — e esta forma tem a
 * propriedade que importa: o banco diz em que versao esta, então subir o deploy
 * com o volume antigo aplica so o que falta.
 */
function migrate(db: Sqlite.DatabaseSync) {
  const row = db.prepare("PRAGMA user_version").get() as { user_version: number };
  let version = Number(row?.user_version ?? 0);

  if (version < 1) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS waitlist (
        id          INTEGER PRIMARY KEY AUTOINCREMENT,
        name        TEXT    NOT NULL,
        /* UNIQUE e o que faz o cadastro repetido nao criar linha — a regra mora
           no banco, nao na aplicacao, porque dois pedidos simultaneos do mesmo
           e-mail passariam por qualquer "SELECT antes de INSERT". */
        email       TEXT    NOT NULL UNIQUE,
        telegram    TEXT,
        nationality TEXT,
        phone       TEXT,
        status      TEXT    NOT NULL DEFAULT 'pending'
                            CHECK (status IN ('pending', 'invited')),
        /* ISO 8601 em texto: e o que a interface expoe e o que o CSV exporta.
           Ordenar por texto ISO em UTC da a mesma ordem que por tempo. */
        created_at  TEXT    NOT NULL,
        updated_at  TEXT    NOT NULL,
        invited_at  TEXT
      );

      /* (status, id DESC) e exatamente a consulta da tela do admin: filtra por
         status e ordena por id decrescente. Sem ele o SQLite varre a tabela e
         ordena na memoria a cada paginacao. */
      CREATE INDEX IF NOT EXISTS waitlist_status_id ON waitlist (status, id DESC);
    `);
    version = 1;
  }

  db.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`);
  if (version !== SCHEMA_VERSION) {
    /* Banco de uma versao futura (deploy revertido com o volume ja migrado):
       avisa alto, mas nao impede de subir — a landing nao deve cair por isso. */
    console.warn(
      `[waitlist] banco na versao ${version}, codigo na ${SCHEMA_VERSION}`,
    );
  }
}

/** O que o SQLite devolve. Datas e opcionais vem como `null`. */
type Row = {
  id: number;
  name: string;
  email: string;
  telegram: string | null;
  nationality: string | null;
  phone: string | null;
  status: string;
  created_at: string;
  updated_at: string;
  invited_at: string | null;
};

/**
 * Linha do banco -> linha do contrato.
 *
 * `null` vira `undefined` nos opcionais de proposito: o store de memoria guarda
 * `undefined` e os testes de contrato comparam os dois retornos. Divergir aqui
 * faria `telegram` chegar ao CSV como "null" escrito.
 */
function toRecord(row: Row): WaitlistRecord {
  return {
    id: Number(row.id),
    name: row.name,
    email: row.email,
    telegram: row.telegram ?? undefined,
    /* Guarda de tipo e nao `as`: a coluna e texto livre e um banco editado na
       mao (ou uma lista de nacionalidades que encolheu) nao deve injetar um
       codigo fora de `NATIONALITIES` no resto do sistema. */
    nationality:
      row.nationality && isNationality(row.nationality) ? row.nationality : undefined,
    phone: row.phone ?? undefined,
    status: row.status === "invited" ? "invited" : "pending",
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    invitedAt: row.invited_at ?? null,
  };
}

/**
 * Escapa o que o `LIKE` do SQLite trata como curinga.
 *
 * Sem isto, buscar `%` na tela do admin listaria a fila inteira e `_` casaria
 * com qualquer caractere — comportamento que ninguem pediu e que o store de
 * memoria (`String.includes`) nao tem. O `\` do fim e o proprio escape, que
 * tambem precisa ser escapado.
 */
function escapeLike(term: string): string {
  return term.replace(/[\\%_]/g, "\\$&");
}

export class SqliteWaitlistStore implements WaitlistStore {
  private readonly db: Sqlite.DatabaseSync;
  private readonly path: string;

  constructor(path: string = defaultPath()) {
    this.path = path;
    this.db = open(path);
  }

  async add(entry: NewWaitlistEntry, now = new Date()): Promise<AddResult> {
    const iso = now.toISOString();

    /* `ON CONFLICT DO NOTHING` + `SELECT` em vez de "procura e, se nao achar,
       insere": o segundo tem janela de corrida entre as duas consultas, e com
       `after()` e dois visitantes no mesmo instante essa janela e real. Aqui
       quem decide e o indice UNIQUE, e `changes` diz qual dos dois caminhos
       aconteceu — que e justo o `created` do contrato. */
    const result = this.db
      .prepare(
        `INSERT INTO waitlist
           (name, email, telegram, nationality, phone, status, created_at, updated_at, invited_at)
         VALUES (?, ?, ?, ?, ?, 'pending', ?, ?, NULL)
         ON CONFLICT (email) DO NOTHING`,
      )
      .run(
        entry.name,
        entry.email,
        entry.telegram ?? null,
        entry.nationality ?? null,
        entry.phone ?? null,
        iso,
        iso,
      );

    const record = await this.findByEmail(entry.email);
    if (!record) {
      /* Nao acontece: ou o INSERT gravou, ou ja havia linha com este e-mail. */
      throw new Error(`[waitlist] cadastro desapareceu depois do INSERT`);
    }

    return Number(result.changes) === 1
      ? { created: true, record }
      : { created: false, record };
  }

  async list(query?: WaitlistQuery): Promise<WaitlistPage> {
    const { page, pageSize, status, search } = normalizeQuery(query);

    const where: string[] = [];
    const params: (string | number)[] = [];

    if (status) {
      where.push("status = ?");
      params.push(status);
    }
    if (search) {
      /* `lower()` nas duas colunas: o e-mail ja e gravado em minusculas, mas o
         nome vem como o visitante escreveu, e o `LIKE` do SQLite so e
         insensivel para ASCII — "SOUZA" acharia "souza" e "JOSÉ" nao acharia
         "josé". `normalizeQuery` ja entrega o termo em minusculas. */
      where.push("(lower(name) LIKE ? ESCAPE '\\' OR lower(email) LIKE ? ESCAPE '\\')");
      const like = `%${escapeLike(search)}%`;
      params.push(like, like);
    }

    const filtro = where.length ? `WHERE ${where.join(" AND ")}` : "";

    const total = this.db
      .prepare(`SELECT COUNT(*) AS total FROM waitlist ${filtro}`)
      .get(...params) as { total: number };

    const rows = this.db
      .prepare(
        `SELECT * FROM waitlist ${filtro} ORDER BY id DESC LIMIT ? OFFSET ?`,
      )
      .all(...params, pageSize, (page - 1) * pageSize) as Row[];

    return {
      items: rows.map(toRecord),
      total: Number(total.total),
      page,
      pageSize,
    };
  }

  async get(id: number): Promise<WaitlistRecord | null> {
    const row = this.db.prepare("SELECT * FROM waitlist WHERE id = ?").get(id) as
      | Row
      | undefined;
    return row ? toRecord(row) : null;
  }

  async findByEmail(email: string): Promise<WaitlistRecord | null> {
    const row = this.db
      .prepare("SELECT * FROM waitlist WHERE email = ?")
      .get(email) as Row | undefined;
    return row ? toRecord(row) : null;
  }

  async setStatus(
    id: number,
    status: WaitlistStatus,
    now = new Date(),
  ): Promise<WaitlistRecord | null> {
    const iso = now.toISOString();
    /* `invited_at` volta a NULL ao desconvidar: a data tem de dizer "convidado
       nesta hora", e uma data presa de um convite desfeito mentiria no CSV. */
    this.db
      .prepare(
        "UPDATE waitlist SET status = ?, updated_at = ?, invited_at = ? WHERE id = ?",
      )
      .run(status, iso, status === "invited" ? iso : null, id);

    return this.get(id);
  }

  async counts(): Promise<Record<WaitlistStatus, number>> {
    const rows = this.db
      .prepare("SELECT status, COUNT(*) AS total FROM waitlist GROUP BY status")
      .all() as { status: string; total: number }[];

    /* Comeca em zero nos dois: `GROUP BY` nao devolve linha para status sem
       ninguem, e o cabecalho do admin precisa escrever "0 convidados". */
    const counts: Record<WaitlistStatus, number> = { pending: 0, invited: 0 };
    for (const row of rows) {
      if (row.status === "pending" || row.status === "invited") {
        counts[row.status] = Number(row.total);
      }
    }
    return counts;
  }

  async all(): Promise<WaitlistRecord[]> {
    const rows = this.db
      .prepare("SELECT * FROM waitlist ORDER BY id ASC")
      .all() as Row[];
    return rows.map(toRecord);
  }

  /** Fecha a conexao e sai do registro. Os testes chamam; a producao, nunca. */
  close() {
    pool.delete(this.path);
    this.db.close();
  }
}

/* A fabrica, e nao uma instancia: importar este modulo nao pode abrir arquivo
   nenhum. Quem abre e `getWaitlistStore()`, na primeira vez que alguem grava —
   e os testes, que trocam o store antes disso, nunca chegam a abrir. */
registerWaitlistStoreFactory(() => new SqliteWaitlistStore());
