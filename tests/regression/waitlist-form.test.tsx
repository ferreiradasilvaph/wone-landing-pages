// @vitest-environment jsdom
/**
 * O formulario da landing, renderizado de verdade.
 *
 * As quatro primeiras afirmacoes sao travas de defeitos que ja aconteceram:
 * envio com campos vazios saia do navegador e voltava 400 dizendo o que ja se
 * sabia; o erro vinha em portugues num site em ingles; o `maxLength` dos campos
 * tinha de bater com o limite da rota. A quinta e nova e e a mais delicada do
 * pacote: a armadilha nao pode existir para quem usa leitor de tela.
 *
 * `wone:locale` e escrito antes de montar porque o provedor, sem escolha
 * salva, segue o idioma do NAVEGADOR — e o do jsdom e "en-US". Sem isto o
 * dicionario viraria ingles no meio do teste, por rede, e as frases conferidas
 * aqui (que sao as de `pt.ts`) chegariam no outro idioma.
 */
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LanguageProvider } from "@/i18n";
import { pt } from "@/i18n/pt";
import { WaitlistForm } from "@/components/WaitlistForm";

function montar(onSuccess = vi.fn()) {
  const user = userEvent.setup();
  render(
    <LanguageProvider>
      <WaitlistForm onSuccess={onSuccess} />
    </LanguageProvider>,
  );
  return { user, onSuccess };
}

function campo(name: string) {
  return document.querySelector<HTMLInputElement>(`[name="${name}"]`)!;
}

const enviar = () => screen.getByRole("button", { name: pt.form.submit });

function respostaDe(status: number, body: unknown) {
  return vi.fn(async () => new Response(JSON.stringify(body), { status }));
}

beforeEach(() => {
  window.localStorage.setItem("wone:locale", "pt");
});

/* A limpeza da arvore e na mao porque a suite roda sem os globais do Vitest
   (`globals` nao esta ligado em `vitest.config.mts`): sem `globals`, a Testing
   Library nao acha o `afterEach` do ambiente e nao registra a dela, e o segundo
   teste encontraria DOIS formularios no documento. */
afterEach(() => {
  cleanup();
});

describe("WaitlistForm, validacao antes da rede", () => {
  it("com nome e e-mail vazios nao chama `fetch` e foca o nome", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const { user } = montar();

    await user.click(enviar());

    expect(fetchMock).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(campo("name"));
    expect(screen.getByText(pt.form.errors.name_missing)).toBeInTheDocument();
  });

  it("com o nome certo e o e-mail invalido, mostra a frase do dicionario", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const { user } = montar();

    await user.type(campo("name"), "Ana Souza");
    await user.type(campo("email"), "ana-sem-arroba");
    await user.click(enviar());

    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.getByText(pt.form.errors.email_invalid)).toBeInTheDocument();
    /* O foco vai para o primeiro campo reprovado, que aqui e o e-mail. */
    expect(document.activeElement).toBe(campo("email"));
  });

  it("os quatro campos de texto param em 120 caracteres", async () => {
    montar();

    for (const name of ["name", "email", "telegram", "phone"]) {
      expect(campo(name).maxLength, name).toBe(120);
    }
  });
});

describe("WaitlistForm, a armadilha", () => {
  it("nao esta na arvore de acessibilidade", async () => {
    montar();

    /* Nome, e-mail, telegram e telefone. O `website` nao entra: `getAllByRole`
       ignora o que esta sob `aria-hidden`, e e exatamente essa a garantia que
       interessa — um campo invisivel que o leitor de tela anunciasse seria uma
       armadilha para o visitante, nao para o robo. */
    const textos = screen.getAllByRole("textbox");
    expect(textos).toHaveLength(4);
    expect(textos.map((input) => input.getAttribute("name"))).toEqual([
      "name",
      "email",
      "telegram",
      "phone",
    ]);

    /* Nem pelo rotulo: `queryByLabelText` enxergaria o campo (ele busca no DOM,
       nao na arvore de acessibilidade), e por isso a pergunta e feita por
       papel + nome acessivel, que e como o leitor de tela ve a pagina. */
    expect(screen.queryByRole("textbox", { name: "Site" })).not.toBeInTheDocument();
  });

  it("existe no HTML, vazia, fora do Tab, e viaja no POST", async () => {
    const fetchMock = respostaDe(201, { ok: true });
    vi.stubGlobal("fetch", fetchMock);
    const { user } = montar();

    const armadilha = campo("website");
    expect(armadilha).toBeTruthy();
    expect(armadilha.value).toBe("");
    expect(armadilha.tabIndex).toBe(-1);
    expect(armadilha.autocomplete).toBe("off");
    expect(armadilha.closest("[aria-hidden]")).toBeTruthy();

    await user.type(campo("name"), "Ana Souza");
    await user.type(campo("email"), "ana@exemplo.com");
    await user.click(enviar());

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(JSON.parse(String(init.body))).toMatchObject({
      name: "Ana Souza",
      email: "ana@exemplo.com",
      website: "",
    });
  });
});

describe("WaitlistForm, resposta da rota", () => {
  it("201 chama `onSuccess`", async () => {
    vi.stubGlobal("fetch", respostaDe(201, { ok: true }));
    const { user, onSuccess } = montar();

    await user.type(campo("name"), "Ana Souza");
    await user.type(campo("email"), "ana@exemplo.com");
    await user.click(enviar());

    await waitFor(() => expect(onSuccess).toHaveBeenCalledTimes(1));
    /* Sem `NEXT_PUBLIC_TELEGRAM_URL` no build do teste, nenhuma aba e prometida. */
    expect(onSuccess).toHaveBeenCalledWith({ telegramOpened: false });
  });

  it("429 mostra a frase de `rate_limited`", async () => {
    vi.stubGlobal("fetch", respostaDe(429, { code: "rate_limited" }));
    const { user, onSuccess } = montar();

    await user.type(campo("name"), "Ana Souza");
    await user.type(campo("email"), "ana@exemplo.com");
    await user.click(enviar());

    await waitFor(() =>
      expect(screen.getByText(pt.form.errors.rate_limited)).toBeInTheDocument(),
    );
    expect(onSuccess).not.toHaveBeenCalled();
  });

  it("codigo que este build nao conhece cai na frase `unknown`", async () => {
    vi.stubGlobal("fetch", respostaDe(500, { code: "algo_novo_do_servidor" }));
    const { user } = montar();

    await user.type(campo("name"), "Ana Souza");
    await user.type(campo("email"), "ana@exemplo.com");
    await user.click(enviar());

    await waitFor(() =>
      expect(screen.getByText(pt.form.errors.unknown)).toBeInTheDocument(),
    );
  });
});
