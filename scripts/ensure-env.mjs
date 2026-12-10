// Primeiro uso: cria o .env a partir do .env.example, para `npm install && npm run setup && npm run dev` bastar.
import { copyFileSync, existsSync } from "node:fs";

if (!existsSync(".env")) {
  copyFileSync(".env.example", ".env");
  console.log("Criado .env a partir de .env.example (modo fixture, sem rede).");
}
