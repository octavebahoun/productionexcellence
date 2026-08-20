/**
 * Résout l'alias "@/" hors de Next (scripts, tests).
 * Next le résout via tsconfig paths ; Node a besoin qu'on le lui dise.
 */
import { pathToFileURL } from "node:url";

const ROOT = pathToFileURL(`${process.cwd()}/src/`).href;

import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

export function resolve(specifier, context, next) {
  if (specifier.startsWith("@/")) {
    const base = ROOT + specifier.slice(2);

    // Extension déjà explicite : on passe tel quel.
    if (/\.(ts|tsx|js|mjs|cjs|json)$/.test(base)) return next(base, context);

    // Un dossier s'importe par son index — "@/lib/db" → "lib/db/index.ts".
    // ("tokens.generated" porte un point sans être une extension : d'où ce test
    // sur l'existence du fichier plutôt que sur la forme du nom.)
    for (const candidate of [`${base}.ts`, `${base}.tsx`, `${base}/index.ts`]) {
      if (existsSync(fileURLToPath(candidate))) return next(candidate, context);
    }
    return next(`${base}.ts`, context);
  }

  // Imports relatifs sans extension ("./schema") : TypeScript les autorise,
  // Node exige le chemin complet.
  if (specifier.startsWith(".") && !/\.(ts|tsx|js|mjs|cjs|json)$/.test(specifier)) {
    const base = new URL(specifier, context.parentURL).href;
    for (const candidate of [`${base}.ts`, `${base}.tsx`, `${base}/index.ts`]) {
      if (existsSync(fileURLToPath(candidate))) return next(candidate, context);
    }
  }

  return next(specifier, context);
}
