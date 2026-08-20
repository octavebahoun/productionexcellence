#!/usr/bin/env node
/**
 * Les templates livrés doivent passer le validateur.
 * Un canevas de départ non conforme mettrait le CM en faute dès l'ouverture.
 */
import { register } from "node:module";

register("./alias-hook.mjs", import.meta.url);

const { TEMPLATES } = await import("../src/lib/canvas/templates.ts");
const { validateDocument, FORMATS } = await import("../src/lib/validation/contracts.ts");

let failed = 0;

for (const t of TEMPLATES) {
  const doc = t.build();
  const report = validateDocument(doc, t.format);
  const spec = FORMATS[t.format];

  const head = `${t.slug.padEnd(20)} ${String(spec.width).padStart(4)}×${spec.height}`;

  if (report.valid && report.warnings.length === 0) {
    console.log(`  ✓ ${head}  ${report.checkedObjects} objets`);
    continue;
  }

  failed += 1;
  console.log(`  ✗ ${head}`);
  for (const v of [...report.errors, ...report.warnings]) {
    console.log(`      [${v.severity}] ${v.path} ${v.rule}`);
    console.log(`        ${v.message}`);
    if (v.hint) console.log(`        → ${v.hint}`);
  }
}

console.log(
  failed === 0
    ? `\n${TEMPLATES.length} templates conformes\n`
    : `\n${failed}/${TEMPLATES.length} templates non conformes\n`
);
process.exit(failed === 0 ? 0 : 1);
