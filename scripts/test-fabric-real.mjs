#!/usr/bin/env node
/**
 * Le validateur face au VRAI Fabric.
 *
 * test-roundtrip.mjs travaille sur une reconstitution écrite à la main de ce
 * que Fabric produit. Ce test-ci construit de vrais objets Fabric dans Node,
 * les sérialise avec la même fonction que le studio, et valide le résultat :
 * c'est la preuve que les règles mordent sur la sortie réelle du moteur.
 *
 * Les objets TEXTE en sont absents à dessein. Fabric mesure le texte via un
 * contexte 2D réel, ce qui exige le paquet natif `canvas` (cairo, pango) —
 * une dépendance de compilation lourde pour un seul cas de test. La forme
 * sérialisée du texte reste couverte par test-roundtrip.mjs, dont la
 * reconstitution est validée ici sur tout le reste : mêmes types capitalisés,
 * mêmes champs d'échelle, même champ version.
 */
import { register } from "node:module";

register("./alias-hook.mjs", import.meta.url);

const fabric = await import("fabric/node");

// Le studio ancre tout en haut à gauche (voir engine.ts) ; Fabric 7 centre
// par défaut. Les objets de test doivent refléter ce que le studio produit.
Object.assign(fabric.FabricObject.ownDefaults, { originX: "left", originY: "top" });
const { validateDocument } = await import("../src/lib/validation/contracts.ts");
const { ROLES } = await import("../src/lib/ds/tokens.generated.ts");

let passed = 0;
let failed = 0;

/** Les mêmes propriétés supplémentaires que engine.ts conserve. */
const EXTRA_PROPS = ["charSpacing", "lineHeight", "rx", "ry", "selectable", "evented"];

function serialize(canvas) {
  const json = canvas.toObject(EXTRA_PROPS);
  return {
    version: json.version ?? "7.0.0",
    background: canvas.backgroundColor ?? null,
    objects: json.objects ?? [],
  };
}

function newCanvas(background = ROLES.bg) {
  const c = new fabric.StaticCanvas(null, { width: 1080, height: 1080 });
  c.backgroundColor = background;
  return c;
}

function check(label, build, expect) {
  const canvas = newCanvas(expect.background ?? ROLES.bg);
  build(canvas);
  const doc = serialize(canvas);
  const report = validateDocument(doc, "post-square");

  const got = {
    errors: [...new Set(report.errors.map((e) => e.rule))].sort(),
    warnings: [...new Set(report.warnings.map((e) => e.rule))].sort(),
  };
  const want = {
    errors: [...(expect.errors ?? [])].sort(),
    warnings: [...(expect.warnings ?? [])].sort(),
  };

  const ok =
    JSON.stringify(got.errors) === JSON.stringify(want.errors) &&
    JSON.stringify(got.warnings) === JSON.stringify(want.warnings);

  if (ok) {
    console.log(`  ✓ ${label}`);
    passed += 1;
  } else {
    console.log(`  ✗ ${label}`);
    console.log(`      attendu  errors=[${want.errors}] warnings=[${want.warnings}]`);
    console.log(`      obtenu   errors=[${got.errors}] warnings=[${got.warnings}]`);
    console.log(`      types sérialisés : ${doc.objects.map((o) => o.type).join(", ")}`);
    failed += 1;
  }
}

console.log("\nSÉRIALISATION RÉELLE — CONFORME");

check("Rect filet 2px", (c) => {
  c.add(
    new fabric.Rect({ left: 120, top: 120, width: 840, height: 2, fill: ROLES.ink, rx: 0, ry: 0 })
  );
}, {});

console.log("\nSÉRIALISATION RÉELLE — LES RÈGLES MORDENT");

check("couleur hors système", (c) => {
  c.add(new fabric.Rect({ left: 120, top: 120, width: 400, height: 400, fill: "#3b82f6" }));
}, { errors: ["color/off-system"] });

check("coin arrondi", (c) => {
  c.add(
    new fabric.Rect({ left: 120, top: 120, width: 400, height: 400, fill: ROLES.ink, rx: 8, ry: 8 })
  );
}, { errors: ["shape/no-radius"] });

check("rotation oblique", (c) => {
  c.add(
    new fabric.Rect({
      left: 120,
      top: 120,
      width: 400,
      height: 400,
      fill: ROLES.ink,
      angle: 12,
    })
  );
}, { warnings: ["layout/no-rotation"] });

check("hors grille", (c) => {
  c.add(new fabric.Rect({ left: 37, top: 120, width: 400, height: 400, fill: ROLES.ink }));
}, { warnings: ["layout/grid-alignment"] });

console.log("\nSÉRIALISATION RÉELLE — L'ÉCHELLE");

check("filet aminci par scaleY", (c) => {
  const r = new fabric.Rect({ left: 120, top: 120, width: 840, height: 4, fill: ROLES.ink });
  r.set({ scaleY: 0.25 });
  c.add(r);
}, { errors: ["layout/rule-weight"] });

check("accent étendu par l'échelle", (c) => {
  const r = new fabric.Rect({ left: 0, top: 0, width: 540, height: 200, fill: ROLES.accent });
  r.set({ scaleX: 2, scaleY: 2 });
  c.add(r);
}, { warnings: ["color/accent-restraint"] });

console.log("\nSÉRIALISATION RÉELLE — GROUPE DE FORMES");

check("violation dans un groupe", (c) => {
  const bad = new fabric.Rect({ width: 100, height: 100, fill: "#3b82f6" });
  c.add(new fabric.Group([bad], { left: 0, top: 0 }));
}, { errors: ["color/off-system"] });

console.log("\nSÉRIALISATION RÉELLE — FOND");

check("fond hors système", () => {}, {
  background: "#ffffff",
  errors: ["color/off-system"],
});

check("affiche pleine page (exception)", (c) => {
  c.add(new fabric.Rect({ left: 0, top: 0, width: 1080, height: 1080, fill: ROLES.accent }));
}, {});

console.log(`\n${passed} réussis, ${failed} échoués\n`);
process.exit(failed === 0 ? 0 : 1);
