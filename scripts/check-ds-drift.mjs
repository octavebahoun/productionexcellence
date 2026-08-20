#!/usr/bin/env node
/**
 * Compare la copie du design system (ds/) à une source externe.
 *
 * Le studio embarque sa propre copie et n'a besoin de rien d'autre ; le prix
 * de cette autonomie est la dérive : la marque évolue ailleurs et le validateur
 * continue de valider contre l'ancienne, sans rien dire. Ce script le dit —
 * mais seulement si on lui désigne une source, car le studio ne présume
 * l'existence d'aucun dossier hors du sien.
 *
 *   DS_SOURCE=../_ds pnpm ds:check     compare à cette source
 *   pnpm ds:check                      sans DS_SOURCE : ne fait rien
 */
import { readFileSync, readdirSync, existsSync, statSync } from "node:fs";
import { createHash } from "node:crypto";
import { join, resolve } from "node:path";

const LOCAL = resolve(process.cwd(), "ds");

// Aucune source par défaut : le studio ne regarde pas hors de son dossier.
if (!process.env.DS_SOURCE) {
  console.log("⊘ Aucune source de comparaison (DS_SOURCE non défini).");
  console.log("  Le studio tourne sur sa copie embarquée dans ds/ — rien à vérifier.");
  console.log("  Pour comparer :  DS_SOURCE=../_ds pnpm ds:check");
  process.exit(0);
}

const SOURCE = resolve(process.env.DS_SOURCE);

function findManifestDir(root) {
  if (!existsSync(root)) return null;
  if (existsSync(join(root, "_ds_manifest.json"))) return root;
  for (const e of readdirSync(root, { withFileTypes: true })) {
    if (!e.isDirectory()) continue;
    if (existsSync(join(root, e.name, "_ds_manifest.json"))) return join(root, e.name);
  }
  return null;
}

const hash = (p) => createHash("sha256").update(readFileSync(p)).digest("hex");

const localDir = findManifestDir(LOCAL);
if (!localDir) {
  console.error(`✗ Copie locale introuvable : ${LOCAL}`);
  process.exit(1);
}

const sourceDir = findManifestDir(SOURCE);
if (!sourceDir) {
  console.log(`⊘ Source indisponible (${SOURCE}) — comparaison ignorée.`);
  console.log(`  Normal hors du poste de développement : le studio tourne sur sa copie.`);
  process.exit(0);
}

const filesOf = (dir) =>
  readdirSync(dir).filter((f) => statSync(join(dir, f)).isFile()).sort();

const localFiles = filesOf(localDir);
const sourceFiles = filesOf(sourceDir);
const all = [...new Set([...localFiles, ...sourceFiles])].sort();

const drift = [];
for (const f of all) {
  const lp = join(localDir, f);
  const sp = join(sourceDir, f);
  const inLocal = existsSync(lp);
  const inSource = existsSync(sp);

  if (!inLocal) drift.push({ file: f, kind: "absent de la copie" });
  else if (!inSource) drift.push({ file: f, kind: "absent de la source" });
  else if (hash(lp) !== hash(sp)) drift.push({ file: f, kind: "contenu différent" });
}

console.log(`copie   : ${localDir}`);
console.log(`source  : ${sourceDir}`);

if (drift.length === 0) {
  console.log(`\n✓ Aucune dérive — ${all.length} fichiers identiques.`);
  process.exit(0);
}

console.log(`\n✗ Dérive détectée sur ${drift.length} fichier(s) :\n`);
for (const d of drift) console.log(`   ${d.file} — ${d.kind}`);

const manifestDrifted = drift.some((d) => d.file === "_ds_manifest.json");
if (manifestDrifted) {
  console.log(`\n  Le manifest a changé : les contrats du validateur sont périmés.`);
  console.log(`  Resynchroniser :`);
  console.log(`     cp -r ${sourceDir}/. ds/ && pnpm ds:sync`);
} else {
  console.log(`\n  Le manifest est intact — les contrats restent valides.`);
  console.log(`  Resynchroniser la copie :  cp -r ${sourceDir}/. ds/`);
}

process.exit(1);
