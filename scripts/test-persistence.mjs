#!/usr/bin/env node
/**
 * Aller-retour réel en base : enregistrer, versionner, publier, nettoyer.
 *
 * Contrairement aux autres suites, celui-ci écrit dans Neon. Il se saute tout
 * seul si DATABASE_URL n'est pas défini, et supprime ce qu'il a créé.
 *
 *   pnpm test:db
 */
import { register } from "node:module";
import { config } from "dotenv";

config({ path: ".env" });
config({ path: ".env.local", override: true });

register("./alias-hook.mjs", import.meta.url);

if (!process.env.DATABASE_URL) {
  console.log("\n⊘ DATABASE_URL non défini — test de persistance ignoré.\n");
  process.exit(0);
}

const { saveDraft, publishDesign, getDesign, listVersions } = await import(
  "../src/lib/actions/designs.ts"
);
const { db, designs } = await import("../src/lib/db/index.ts");
const { templateBySlug } = await import("../src/lib/canvas/templates.ts");
const { eq } = await import("drizzle-orm");

let passed = 0;
let failed = 0;
let createdId = null;

function ok(label, cond, detail = "") {
  if (cond) {
    console.log(`  ✓ ${label}${detail ? ` — ${detail}` : ""}`);
    passed += 1;
  } else {
    console.log(`  ✗ ${label}${detail ? ` — ${detail}` : ""}`);
    failed += 1;
  }
}

try {
  const conforming = templateBySlug("statement-cream").build();

  console.log("\nENREGISTREMENT");
  const saved = await saveDraft({
    title: "__test doctor__",
    format: "post-square",
    document: conforming,
  });
  ok("brouillon enregistré", saved.ok && !!saved.id, saved.error ?? "");
  createdId = saved.id ?? null;

  if (!createdId) throw new Error("pas d'identifiant, le reste du test n'a plus de sens");

  ok("rapport joint", saved.report.valid, `${saved.report.checkedObjects} objets vérifiés`);

  const row = await getDesign(createdId);
  ok("relu depuis la base", row?.id === createdId);
  ok("document intact", row?.document?.objects?.length === conforming.objects.length);
  ok("statut valide", row?.status === "valid", row?.status ?? "?");

  console.log("\nVERSIONNEMENT");
  const v1 = await listVersions(createdId);
  ok("une révision créée", v1.length === 1, `révision ${v1[0]?.revision}`);

  await saveDraft({
    id: createdId,
    title: "__test doctor__ (modifié)",
    format: "post-square",
    document: conforming,
  });
  const v2 = await listVersions(createdId);
  ok("révision incrémentée", v2.length === 2 && v2[0].revision === 2, `max ${v2[0]?.revision}`);

  console.log("\nPUBLICATION");
  const published = await publishDesign({
    id: createdId,
    format: "post-square",
    document: conforming,
  });
  ok("document conforme publié", published.ok, published.error ?? "");

  const after = await getDesign(createdId);
  ok("statut publié", after?.status === "published", after?.status ?? "?");

  console.log("\nLA CONFORMITÉ EST OPPOSABLE CÔTÉ SERVEUR");
  // Le navigateur pourrait envoyer n'importe quoi : c'est le serveur qui tranche.
  const offBrand = {
    version: "7.0.0",
    background: "#f3f2f2",
    objects: [
      { type: "Rect", left: 0, top: 0, width: 400, height: 400, fill: "#3b82f6", rx: 12 },
    ],
  };
  const refused = await publishDesign({
    id: createdId,
    format: "post-square",
    document: offBrand,
  });
  ok("publication refusée", !refused.ok, refused.error ?? "");
  ok(
    "erreurs détaillées",
    refused.report.errors.length >= 2,
    refused.report.errors.map((e) => e.rule).join(", ")
  );

  const stillPublished = await getDesign(createdId);
  ok(
    "le document refusé n'a pas écrasé le précédent",
    stillPublished?.document?.objects?.length === conforming.objects.length
  );
} catch (e) {
  console.log(`\n  ✗ exception : ${e.message}`);
  failed += 1;
} finally {
  if (createdId) {
    // Cascade : versions et validations partent avec le design.
    await db().delete(designs).where(eq(designs.id, createdId));
    console.log(`\n  (nettoyé : ${createdId})`);
  }
}

console.log(`\n${passed} réussis, ${failed} échoués\n`);
process.exit(failed === 0 ? 0 : 1);
