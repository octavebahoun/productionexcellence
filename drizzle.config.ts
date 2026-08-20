import { config } from "dotenv";
import type { Config } from "drizzle-kit";

/**
 * Migrations Neon.
 *
 *   pnpm db:generate   écrit le SQL dans drizzle/
 *   pnpm db:push       applique le schéma directement (pratique en développement)
 *
 * Next charge .env tout seul, pas drizzle-kit : on le fait ici, sinon la
 * commande échoue sur une URL vide sans dire pourquoi. .env.local est lu
 * ensuite s'il existe, pour un éventuel écrasement local.
 */
config({ path: ".env" });
config({ path: ".env.local", override: true });

export default {
  schema: "./src/lib/db/schema.ts",
  out: "./drizzle",
  dialect: "postgresql",
  dbCredentials: {
    url: process.env.DATABASE_URL ?? "",
  },
  strict: true,
  verbose: true,
} satisfies Config;
