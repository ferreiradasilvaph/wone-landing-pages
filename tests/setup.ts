/**
 * Roda antes de cada arquivo de teste.
 *
 * `jest-dom` so faz sentido no jsdom, mas registrar os matchers no node nao
 * custa nada e poupa um setup por ambiente. O `afterEach` devolve o registro
 * do store ao estado inicial para um arquivo nao herdar o Map do anterior.
 */
import "@testing-library/jest-dom/vitest";
import { afterEach } from "vitest";
import { setWaitlistStoreForTests } from "@/lib/waitlist-store";

afterEach(() => {
  setWaitlistStoreForTests(null);
});
