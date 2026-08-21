#!/usr/bin/env node
/**
 * La rédaction assistée, contre la vraie API DeepSeek.
 *
 * Ce test consomme des tokens. Il se saute tout seul sans clé configurée.
 *
 *   pnpm test:ai
 */
import { register } from "node:module";
import { config } from "dotenv";

config({ path: ".env" });
config({ path: ".env.local", override: true });

register("./alias-hook.mjs", import.meta.url);

const { isConfigured, extractJson } = await import("../src/lib/ai/deepseek.ts");

let passed = 0;
let failed = 0;

function ok(label, cond, detail = "") {
  if (cond) {
    console.log(`  ✓ ${label}${detail ? ` — ${detail}` : ""}`);
    passed += 1;
  } else {
    console.log(`  ✗ ${label}${detail ? ` — ${detail}` : ""}`);
    failed += 1;
  }
}

console.log("\nEXTRACTION DU JSON");
{
  ok("objet nu", extractJson('{"a":1}')?.a === 1);
  ok("bloc de code balisé", extractJson('```json\n{"a":2}\n```')?.a === 2);
  ok("bloc de code sans balise", extractJson('```\n{"a":3}\n```')?.a === 3);
  ok(
    "phrase avant l'objet",
    extractJson('Voici le résultat :\n{"a":4}')?.a === 4
  );
  ok("réponse illisible → null", extractJson("pas de json ici") === null);
  ok("objet tronqué → null", extractJson('{"a":') === null);
}

if (!isConfigured()) {
  console.log("\n⊘ Clé DeepSeek absente — appels réels ignorés.");
  console.log(`\n${passed} réussis, ${failed} échoués\n`);
  process.exit(failed === 0 ? 0 : 1);
}

const { generateCopy, copyableTemplates } = await import("../src/lib/ai/copywriter.ts");
const { validateDocument } = await import("../src/lib/validation/contracts.ts");
const { templateBySlug } = await import("../src/lib/canvas/templates.ts");

console.log("\nMODÈLES PROPOSABLES");
{
  const list = await copyableTemplates();
  ok("au moins dix modèles rédigeables", list.length >= 10, `${list.length}`);
  ok("le canevas vierge est écarté", !list.some((t) => t.slug === "blank"));
}

console.log("\nGARDES");
{
  const empty = await generateCopy({ brief: "  ", templateSlug: "statement-cream" });
  ok("brief vide refusé", !empty.ok, empty.error ?? "");

  const unknown = await generateCopy({ brief: "Un sujet", templateSlug: "nexistepas" });
  ok("modèle inconnu refusé", !unknown.ok, unknown.error ?? "");
}

console.log("\nGÉNÉRATION RÉELLE");
{
  const res = await generateCopy({
    brief:
      "Annonce du recrutement de Yannick, développeur backend, quatre ans d'expérience en Go et Kubernetes.",
    templateSlug: "statement-cream",
  });

  ok("génération réussie", res.ok, res.error ?? "");

  if (res.ok && res.fields) {
    const f = res.fields;
    console.log(`      kicker : « ${f.kicker} »`);
    console.log(`      titre  : « ${f.title} »`);
    console.log(`      corps  : « ${f.body} »`);
    console.log(`      tag    : « ${f.tag} »`);
    if (res.usage) console.log(`      tokens : ${res.usage.total}`);

    ok("un titre est produit", f.title.length > 0);
    ok("un corps est produit", f.body.length > 0);
    ok("pas d'emoji", !/\p{Extended_Pictographic}/u.test(`${f.kicker}${f.title}${f.body}`));
    ok("pas de hashtag", !`${f.title}${f.body}`.includes("#"));

    // Le budget est calculé sur le template : le texte doit y tenir.
    const template = templateBySlug("statement-cream");
    const report = validateDocument(res.document, template.format);
    ok(
      "le document rempli reste dans le cadre",
      !report.errors.some((e) => e.rule === "layout/out-of-bounds"),
      report.errors.map((e) => e.rule).join(", ") || "aucune erreur"
    );
    ok(
      "le document rempli reste à la marque",
      report.valid,
      report.errors.map((e) => e.rule).join(", ") || "conforme"
    );
  }
}

console.log("\nUN AUTRE FORMAT");
{
  const res = await generateCopy({
    brief: "Bilan de l'année : 37 projets livrés.",
    templateSlug: "stat-single",
  });
  ok("génération sur chiffre-clé", res.ok, res.error ?? "");
  if (res.ok && res.fields) {
    console.log(`      kicker : « ${res.fields.kicker} »`);
    console.log(`      titre  : « ${res.fields.title} »`);
    const report = validateDocument(res.document, "post-square");
    ok("document conforme", report.valid, report.errors.map((e) => e.rule).join(", ") || "ok");
  }
}

console.log(`\n${passed} réussis, ${failed} échoués\n`);
process.exit(failed === 0 ? 0 : 1);
