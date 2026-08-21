#!/usr/bin/env node
/**
 * Vérifie que chaque contrat du design system attrape bien sa violation.
 * Sans dépendance de test : node scripts/test-validator.mjs
 */
import { register } from "node:module";

register("./alias-hook.mjs", import.meta.url);

const { validateDocument } = await import("../src/lib/validation/contracts.ts");

let passed = 0;
let failed = 0;

function expectRule(label, doc, rule, { severity = "error", format = "post-square" } = {}) {
  const report = validateDocument(doc, format);
  const pool = severity === "error" ? report.errors : report.warnings;
  const hit = pool.find((v) => v.rule === rule);
  if (hit) {
    console.log(`  ✓ ${label}`);
    console.log(`      → ${hit.message}`);
    passed += 1;
  } else {
    console.log(`  ✗ ${label} — règle « ${rule} » non déclenchée`);
    console.log(`      errors: ${report.errors.map((e) => e.rule).join(", ") || "aucune"}`);
    console.log(`      warnings: ${report.warnings.map((e) => e.rule).join(", ") || "aucune"}`);
    failed += 1;
  }
}

function expectClean(label, doc, format = "post-square") {
  const report = validateDocument(doc, format);
  if (report.valid && report.warnings.length === 0) {
    console.log(`  ✓ ${label} (${report.checkedObjects} objets)`);
    passed += 1;
  } else {
    console.log(`  ✗ ${label} — devrait être conforme`);
    [...report.errors, ...report.warnings].forEach((v) =>
      console.log(`      [${v.severity}] ${v.rule} — ${v.message}`)
    );
    failed += 1;
  }
}

const doc = (objects, background = "#f3f2f2") => ({ version: "6.0.0", background, objects });

console.log("\nCOULEUR");
expectRule("couleur hors système", doc([{ type: "rect", fill: "#3b82f6", width: 100, height: 100 }]), "color/off-system");
expectRule("dégradé interdit", doc([{ type: "rect", fill: { type: "linear" }, width: 100, height: 100 }]), "color/no-gradient");
expectRule(
  "fond de canevas hors système",
  doc([], "#ffffff"),
  "color/off-system"
);
expectRule(
  "accent pur en petit corps",
  doc([{ type: "textbox", text: "Bonjour", fill: "#ec3013", fontSize: 16, fontFamily: "Archivo", textAlign: "left", left: 0, top: 0 }]),
  "color/accent-body-text"
);

console.log("\nFORME");
expectRule("coin arrondi", doc([{ type: "rect", fill: "#ec3013", rx: 8, ry: 8, width: 100, height: 100, left: 0, top: 0 }]), "shape/no-radius");

console.log("\nTYPOGRAPHIE");
expectRule(
  "police hors système",
  doc([{ type: "textbox", text: "X", fontFamily: "Helvetica", fill: "#201e1d", textAlign: "left", left: 0, top: 0 }]),
  "type/font-family"
);
expectRule(
  "texte centré",
  doc([{ type: "textbox", text: "X", fontFamily: "Archivo", fill: "#201e1d", textAlign: "center", left: 0, top: 0 }]),
  "type/flush-left"
);

console.log("\nIMAGE");
expectRule(
  "image sans grayscale",
  doc([{ type: "image", src: "https://ex.com/p.jpg", width: 400, height: 400, left: 0, top: 0, filters: [] }]),
  "image/grayscale"
);
expectClean(
  "image avec grayscale",
  doc([{ type: "image", src: "https://ex.com/p.jpg", width: 400, height: 400, left: 0, top: 0, filters: [{ type: "Grayscale" }] }])
);

console.log("\nMISE EN PAGE");
expectRule(
  "filet trop fin",
  doc([{ type: "rect", fill: "#201e1d", width: 800, height: 1, left: 0, top: 0 }]),
  "layout/rule-weight"
);
expectRule(
  "hors grille",
  doc([{ type: "rect", fill: "#201e1d", width: 100, height: 100, left: 37, top: 0 }]),
  "layout/grid-alignment",
  { severity: "warning" }
);
expectRule(
  "rotation oblique",
  doc([{ type: "rect", fill: "#201e1d", width: 100, height: 100, left: 0, top: 0, angle: 12 }]),
  "layout/no-rotation",
  { severity: "warning" }
);

console.log("\nANCRAGE ET CADRE");
expectRule(
  "objet centré sur left/top",
  doc([{ type: "textbox", originX: "center", originY: "center", text: "X", fontFamily: "Archivo", fill: "#201e1d", textAlign: "left", left: 120, top: 120, width: 400 }]),
  "layout/origin"
);
expectRule(
  "déborde à droite",
  doc([{ type: "rect", fill: "#201e1d", width: 600, height: 200, left: 800, top: 120 }]),
  "layout/out-of-bounds"
);
expectRule(
  "déborde en bas",
  doc([{ type: "rect", fill: "#201e1d", width: 400, height: 400, left: 120, top: 900 }]),
  "layout/out-of-bounds"
);
expectRule(
  "position négative",
  doc([{ type: "rect", fill: "#201e1d", width: 400, height: 400, left: -80, top: 120 }]),
  "layout/out-of-bounds"
);
expectRule(
  "texte long qui sort du cadre",
  doc([{ type: "textbox", text: "Un paragraphe interminable. ".repeat(30), fontFamily: "Archivo", fontSize: 40, fill: "#201e1d", textAlign: "left", left: 120, top: 800, width: 840 }]),
  "layout/out-of-bounds"
);

console.log("\nPARCIMONIE DE L'ACCENT");
expectRule(
  "accent trop étendu",
  doc([{ type: "rect", fill: "#ec3013", width: 1080, height: 600, left: 0, top: 0 }]),
  "color/accent-restraint",
  { severity: "warning" }
);
expectClean(
  "affiche pleine page (exception)",
  doc([{ type: "rect", fill: "#ec3013", width: 1080, height: 1080, left: 0, top: 0 }])
);

console.log("\nDOCUMENT CONFORME");
expectClean(
  "post complet",
  doc([
    { type: "rect", fill: "#201e1d", width: 1016, height: 2, left: 32, top: 120 },
    { type: "textbox", text: "MODERNIST", fontFamily: "Archivo", fontSize: 72, fontWeight: 800, fill: "#201e1d", textAlign: "left", left: 32, top: 160 },
    { type: "textbox", text: "Une ligne de corps.", fontFamily: "Archivo", fontSize: 28, fill: "#ae1800", textAlign: "left", left: 32, top: 320 },
    { type: "image", src: "https://ex.com/p.jpg", width: 400, height: 400, left: 32, top: 480, filters: [{ type: "Grayscale" }] },
  ])
);

console.log(`\n${passed} réussis, ${failed} échoués\n`);
process.exit(failed === 0 ? 0 : 1);
