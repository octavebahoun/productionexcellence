#!/usr/bin/env node
/**
 * Vérifie que le validateur tient face à ce que Fabric produit réellement.
 *
 * Fabric ne sérialise pas exactement ce qu'on lui donne : il ajoute des
 * propriétés, capitalise les types (« Textbox », « Rect », « Image »),
 * exprime la taille par width/height + scaleX/scaleY, et sérialise les
 * filtres en { type: "Grayscale", mode: ... }. Les règles doivent tenir
 * sur cette forme-là, pas seulement sur la forme idéale des templates.
 */
import { register } from "node:module";

register("./alias-hook.mjs", import.meta.url);

const { validateDocument } = await import("../src/lib/validation/contracts.ts");

let passed = 0;
let failed = 0;

function check(label, doc, expect) {
  const report = validateDocument(doc, "post-square");
  const got = {
    errors: report.errors.map((e) => e.rule).sort(),
    warnings: report.warnings.map((e) => e.rule).sort(),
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
    failed += 1;
  }
}

/** Ce que Fabric v6 recrache réellement pour un Textbox. */
const fabricTextbox = (over = {}) => ({
  type: "Textbox",
  version: "6.0.0",
  originX: "left",
  originY: "top",
  left: 120,
  top: 120,
  width: 840,
  height: 60,
  fill: "#201e1d",
  stroke: null,
  strokeWidth: 1,
  scaleX: 1,
  scaleY: 1,
  angle: 0,
  opacity: 1,
  visible: true,
  fontFamily: "Archivo",
  fontWeight: 800,
  fontSize: 104,
  text: "Un titre.",
  textAlign: "left",
  charSpacing: -25,
  lineHeight: 0.95,
  ...over,
});

const fabricRect = (over = {}) => ({
  type: "Rect",
  version: "6.0.0",
  left: 120,
  top: 120,
  width: 840,
  height: 2,
  fill: "#201e1d",
  stroke: null,
  strokeWidth: 1,
  scaleX: 1,
  scaleY: 1,
  angle: 0,
  rx: 0,
  ry: 0,
  ...over,
});

const fabricImage = (over = {}) => ({
  type: "Image",
  version: "6.0.0",
  left: 120,
  top: 120,
  width: 1600,
  height: 1200,
  scaleX: 0.525,
  scaleY: 0.525,
  angle: 0,
  src: "https://example.com/p.jpg",
  crossOrigin: "anonymous",
  filters: [{ type: "Grayscale", mode: "average" }],
  ...over,
});

const doc = (objects, background = "#f3f2f2") => ({ version: "6.0.0", background, objects });

console.log("\nTYPES CAPITALISÉS PAR FABRIC");
check("Textbox conforme", doc([fabricTextbox()]), {});
check("Rect conforme (filet 2px)", doc([fabricRect()]), {});
check("Image conforme (filtre sérialisé)", doc([fabricImage()]), {});

console.log("\nLES RÈGLES MORDENT SUR LA FORME FABRIC");
check("Textbox centré", doc([fabricTextbox({ textAlign: "center" })]), {
  errors: ["type/flush-left"],
});
check("Textbox hors police", doc([fabricTextbox({ fontFamily: "Inter" })]), {
  errors: ["type/font-family"],
});
check("Rect arrondi", doc([fabricRect({ rx: 6, ry: 6, height: 200 })]), {
  errors: ["shape/no-radius"],
});
check("Image sans filtre", doc([fabricImage({ filters: [] })]), {
  errors: ["image/grayscale"],
});
check("Image filtre non-grayscale", doc([fabricImage({ filters: [{ type: "Sepia" }] })]), {
  errors: ["image/grayscale"],
});

console.log("\nL'ÉCHELLE EST PRISE EN COMPTE");
// Un filet de 4px réduit à scaleY 0.25 fait 1px à l'écran : la règle doit le voir.
check(
  "filet aminci par scaleY",
  doc([fabricRect({ height: 4, scaleY: 0.25 })]),
  { errors: ["layout/rule-weight"] }
);
// Un bloc accent 1080×400 mis à l'échelle 2 couvre tout : la parcimonie doit réagir.
check(
  // Depuis l'origine, pour rester dans le cadre : 540×2 = 1080 de large.
  "accent étendu par scaleX/scaleY",
  doc([
    fabricRect({
      left: 0,
      top: 0,
      fill: "#ec3013",
      width: 540,
      height: 200,
      scaleX: 2,
      scaleY: 2,
      rx: 0,
    }),
  ]),
  { warnings: ["color/accent-restraint"] }
);

console.log("\nOBJETS IMBRIQUÉS (groupes)");
check(
  "violation dans un groupe",
  doc([
    {
      type: "Group",
      left: 0,
      top: 0,
      width: 400,
      height: 400,
      objects: [fabricTextbox({ fontFamily: "Comic Sans MS" })],
    },
  ]),
  { errors: ["type/font-family"] }
);

console.log("\nCAS LIMITES");
check("document vide", doc([]), {});
check("fill null (objet transparent)", doc([fabricRect({ fill: null })]), {});
check("couleur en rgb()", doc([fabricRect({ fill: "rgb(32, 30, 29)", height: 200 })]), {});
check("couleur hex courte", doc([fabricRect({ fill: "#FFF", height: 200 })]), {
  errors: ["color/off-system"],
});

console.log(`\n${passed} réussis, ${failed} échoués\n`);
process.exit(failed === 0 ? 0 : 1);
