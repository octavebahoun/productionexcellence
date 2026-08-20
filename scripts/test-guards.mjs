#!/usr/bin/env node
/**
 * Gardes qui n'ont besoin ni de base ni de R2 :
 * clés d'objet et refus de téléversement.
 */
import { register } from "node:module";

register("./alias-hook.mjs", import.meta.url);

const { ALLOWED_UPLOAD_TYPES, MAX_UPLOAD_BYTES, buildKey, rejectUpload } = await import(
  "../src/lib/storage/keys.ts"
);

let passed = 0;
let failed = 0;

function ok(label, cond, detail = "") {
  if (cond) {
    console.log(`  ✓ ${label}`);
    passed += 1;
  } else {
    console.log(`  ✗ ${label}${detail ? ` — ${detail}` : ""}`);
    failed += 1;
  }
}

console.log("\nCLÉS D'OBJET");
const k1 = buildKey("source", "photo équipe.JPG");
ok("préfixe par nature", k1.startsWith("source/"), k1);
ok("extension minuscule", k1.endsWith(".jpg"), k1);
ok("mois dans le chemin", /^source\/\d{4}-\d{2}\//.test(k1), k1);
ok(
  "pas de nom d'origine (accents, espaces)",
  !k1.includes("équipe") && !k1.includes(" "),
  k1
);
ok("deux appels donnent deux clés", buildKey("source", "a.png") !== buildKey("source", "a.png"));
ok("sans extension → .bin", buildKey("export", "sansext").endsWith(".bin"));

console.log("\nTYPES ACCEPTÉS");
ok("png accepté", ALLOWED_UPLOAD_TYPES.includes("image/png"));
ok("jpeg accepté", ALLOWED_UPLOAD_TYPES.includes("image/jpeg"));
ok("webp accepté", ALLOWED_UPLOAD_TYPES.includes("image/webp"));
ok("pdf refusé", !ALLOWED_UPLOAD_TYPES.includes("application/pdf"));
ok("html refusé", !ALLOWED_UPLOAD_TYPES.includes("text/html"));

console.log("\nPLAFOND DE TAILLE");
ok("plafond à 15 Mo", MAX_UPLOAD_BYTES === 15 * 1024 * 1024, String(MAX_UPLOAD_BYTES));

console.log("\nREFUS DE TÉLÉVERSEMENT");
ok("png de 1 Mo accepté", rejectUpload("image/png", 1024 * 1024) === null);
ok("pdf refusé", rejectUpload("application/pdf", 1000) !== null);
ok("html refusé", rejectUpload("text/html", 1000) !== null);
ok("fichier vide refusé", rejectUpload("image/png", 0) !== null);
ok("taille négative refusée", rejectUpload("image/png", -5) !== null);
ok("NaN refusé", rejectUpload("image/png", Number.NaN) !== null);
ok("au-dessus du plafond refusé", rejectUpload("image/png", MAX_UPLOAD_BYTES + 1) !== null);
ok("pile au plafond accepté", rejectUpload("image/png", MAX_UPLOAD_BYTES) === null);
{
  const msg = rejectUpload("image/png", 40 * 1024 * 1024);
  ok("message dit la taille et le plafond", /40 Mo/.test(msg) && /15 Mo/.test(msg), msg);
}

console.log(`\n${passed} réussis, ${failed} échoués\n`);
process.exit(failed === 0 ? 0 : 1);
