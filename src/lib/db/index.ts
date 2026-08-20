import { neon } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-http";
import * as schema from "./schema";

/**
 * Neon en HTTP : une requête = un aller-retour, sans pool à maintenir.
 * C'est le mode adapté aux fonctions serverless de Vercel.
 */
function connectionString(): string {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error(
      "DATABASE_URL manquant — copier la chaîne de connexion depuis le tableau de bord Neon."
    );
  }
  return url;
}

let instance: ReturnType<typeof drizzle<typeof schema>> | null = null;

export function db() {
  if (!instance) {
    instance = drizzle(neon(connectionString()), { schema });
  }
  return instance;
}

export { schema };
export * from "./schema";
