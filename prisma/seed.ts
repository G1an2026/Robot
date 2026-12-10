import { seedDatabase } from "../src/lib/seed";
import { db } from "../src/lib/db";
import { verifyChain } from "../src/lib/audit";

async function main() {
  const { counts } = await seedDatabase();
  const chain = await verifyChain();
  console.log("Seed concluído:", counts, `auditoria: ${chain.count} eventos, cadeia ${chain.ok ? "íntegra" : "quebrada"}`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(() => db.$disconnect());
