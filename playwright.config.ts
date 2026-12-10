import { defineConfig, devices } from "@playwright/test";

// Passeio de ponta a ponta no app real. Usa um banco próprio (e2e.db) e um build de produção (o servidor de desenvolvimento compila rotas sob demanda e corre com as ações).
const PORT = 3100;

export default defineConfig({
  testDir: "e2e",
  timeout: 90_000,
  expect: { timeout: 20_000 },
  fullyParallel: false,
  workers: 1,
  reporter: "list",
  use: { baseURL: `http://localhost:${PORT}`, trace: "off", ...devices["Desktop Chrome"] },
  webServer: {
    command: `npx prisma db push --skip-generate --accept-data-loss && npx tsx prisma/seed.ts && npx next build && npx next start -p ${PORT}`,
    url: `http://localhost:${PORT}/entrar`,
    timeout: 420_000,
    reuseExistingServer: false,
    env: { DATABASE_URL: "file:./e2e.db", LLM_MODE: "fixture", WHATSAPP_MODE: "mock", SESSION_SECRET: "e2e", MONITOR: "off" },
  },
});
