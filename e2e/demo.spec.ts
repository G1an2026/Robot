import { expect, test, type Page } from "@playwright/test";

// O roteiro de demonstração em versão automática: entrar num assento, liberar pela conversa,
// conferir a plataforma, a governança e o portal do cliente.

async function enter(page: Page, name: string) {
  await page.goto("/entrar");
  await page.getByRole("button", { name: new RegExp(`Entrar como ${name}`) }).click();
  await page.waitForURL(/\/conversas\//);
}

test("cenário C: o financeiro prepara cobranças pela conversa, dentro da alçada", async ({ page }) => {
  await page.goto("/demo");
  await page.getByRole("button", { name: "Reiniciar demonstração" }).click();
  await page.waitForURL(/ok=reiniciada/);
  const card = page.locator("form", { hasText: "Iniciar como Paulo" }).first();
  await card.getByRole("button", { name: /Iniciar como Paulo/ }).click();
  await page.waitForURL(/\/conversas\//);
  const prepare = page.locator("button:not([disabled])", { hasText: "Preparar cobranças" }).last();
  await expect(prepare).toBeVisible();
  // Nenhuma mensagem tem mais de três botões.
  const groups = page.locator("[data-actions]");
  for (const g of await groups.all()) expect(await g.locator("button, a").count()).toBeLessThanOrEqual(3);
  await prepare.click();
  await expect(page.getByText(/foram para Helena Prado, pela alçada/)).toBeVisible();
});

test("governança: alçadas, assistente e trilha íntegra", async ({ page }) => {
  await enter(page, "Helena Prado");
  await page.goto("/governanca?aba=alcadas");
  await expect(page.getByRole("heading", { name: "Emitir cobrança" })).toBeVisible();
  await page.goto("/governanca?aba=novo");
  await page.getByLabel("Nome do assento").fill("Especialista em Agronegócio");
  await page.getByRole("button", { name: "Continuar" }).click();
  await page.getByRole("button", { name: "Continuar" }).click();
  await page.getByLabel("Motivo (fica na auditoria)").fill("Nova carteira de agronegócio em janeiro");
  await page.getByRole("button", { name: "Criar assento e agente" }).click();
  await page.waitForURL(/\/agentes\/especialista_em_agronegocio/);
  await expect(page.getByText(/modo assistido/).first()).toBeVisible();
  await page.goto("/governanca/auditoria?acao=governance");
  await expect(page.getByText(/Cadeia íntegra/)).toBeVisible();
  await expect(page.getByText("governance.seat_created")).toBeVisible();
});

test("plataforma é leitura: agentes e portal sem custo nem nome de agente", async ({ page }) => {
  await enter(page, "Rafael");
  await page.goto("/agentes");
  await expect(page.getByRole("heading", { name: "Agentes" })).toBeVisible();
  await expect(page.locator("main form")).toHaveCount(0);
  await page.goto("/portal");
  await page.locator("a[href^='/portal/']").first().click();
  await expect(page.getByText(/Conteúdo fictício|DEMO/).first()).toBeVisible();
  const body = await page.locator("main").innerText();
  expect(body).not.toMatch(/R\$|Xerife|custo de IA/i);
});
