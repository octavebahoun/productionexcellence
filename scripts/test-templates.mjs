#!/usr/bin/env node
/**
 * Les templates livrés doivent passer le validateur.
 * Un canevas de départ non conforme mettrait le CM en faute dès l'ouverture.
 */
import { register } from "node:module";

register("./alias-hook.mjs", import.meta.url);

const { TEMPLATES, TYPO } = await import("../src/lib/canvas/templates.ts");
const { validateDocument, FORMATS } = await import("../src/lib/validation/contracts.ts");

let failed = 0;

/**
 * Hauteur estimée d'un texte — même modèle que templates.ts, volontairement
 * généreux : on cherche les chevauchements francs, pas le pixel près.
 */
function textHeight(o) {
  const size = o.fontSize ?? 16;
  const weight = Number(o.fontWeight ?? 400);
  const perGlyph = size * (weight >= 800 ? 0.5 : 0.54);
  const advance = perGlyph + size * ((o.charSpacing ?? 0) / 1000);
  const width = o.width ?? 1080;
  const lines = String(o.text ?? "").split("\n").reduce((total, para) => {
    const perLine = Math.max(1, Math.floor(width / Math.max(1, advance)));
    return total + Math.max(1, Math.ceil(para.length / perLine));
  }, 0);
  return Math.ceil(lines * size * (o.lineHeight ?? 1.2));
}

const isText = (o) => /^(i-?text|text|textbox)$/i.test(o.type);

/** Deux textes qui se recouvrent verticalement dans la même colonne. */
function overlaps(doc) {
  const texts = doc.objects.filter(isText).map((o, i) => ({
    i,
    left: o.left ?? 0,
    top: o.top ?? 0,
    bottom: (o.top ?? 0) + textHeight(o),
    width: o.width ?? 0,
    text: String(o.text ?? "").slice(0, 24),
  }));

  const hits = [];
  for (let a = 0; a < texts.length; a += 1) {
    for (let b = a + 1; b < texts.length; b += 1) {
      const A = texts[a];
      const B = texts[b];
      // Colonnes disjointes : pas de conflit possible.
      const sameColumn = A.left < B.left + B.width && B.left < A.left + A.width;
      if (!sameColumn) continue;
      const vertical = A.top < B.bottom && B.top < A.bottom;
      if (vertical) hits.push(`« ${A.text}… » ⇄ « ${B.text}… »`);
    }
  }
  return hits;
}

/** Un objet qui sort du cadre. */
function outOfBounds(doc, spec) {
  const out = [];
  for (const o of doc.objects) {
    const left = o.left ?? 0;
    const top = o.top ?? 0;
    const w = (o.width ?? 0) * (o.scaleX ?? 1);
    const h = isText(o) ? textHeight(o) : (o.height ?? 0) * (o.scaleY ?? 1);
    const label = isText(o) ? `« ${String(o.text ?? "").slice(0, 20)}… »` : o.type;

    if (left < 0 || top < 0) out.push(`${label} déborde en haut/à gauche (${left}, ${top})`);
    if (left + w > spec.width + 1) {
      out.push(`${label} déborde à droite (${Math.round(left + w)} > ${spec.width})`);
    }
    if (top + h > spec.height + 1) {
      out.push(`${label} déborde en bas (${Math.round(top + h)} > ${spec.height})`);
    }
  }
  return out;
}

for (const t of TEMPLATES) {
  const doc = t.build();
  const report = validateDocument(doc, t.format);
  const spec = FORMATS[t.format];

  const head = `${t.slug.padEnd(20)} ${String(spec.width).padStart(4)}×${spec.height}`;

  const collisions = overlaps(doc);
  const bounds = outOfBounds(doc, spec);
  const clean =
    report.valid && report.warnings.length === 0 && collisions.length === 0 && bounds.length === 0;

  if (clean) {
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
  for (const c of collisions) console.log(`      [collision] ${c}`);
  for (const b of bounds) console.log(`      [cadre] ${b}`);
}

console.log(
  failed === 0
    ? `\n${TEMPLATES.length} templates conformes\n`
    : `\n${failed}/${TEMPLATES.length} templates non conformes\n`
);
process.exit(failed === 0 ? 0 : 1);
