#!/usr/bin/env node
/**
 * Les calculs de recadrage, sur de vraies images Fabric.
 *
 * Cover et contain se ressemblent au point qu'on les inverse sans s'en
 * apercevoir : l'un agrandit au maximum et rogne, l'autre réduit au minimum
 * et laisse du vide. Ce test fixe la différence.
 */
import { register } from "node:module";

register("./alias-hook.mjs", import.meta.url);

const fabric = await import("fabric/node");
Object.assign(fabric.FabricObject.ownDefaults, { originX: "left", originY: "top" });

const { fillFrame, fitFrame, cropToRatio, resetCrop, activeImage } = await import(
  "../src/lib/canvas/collage.ts"
);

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

const near = (a, b, tol = 0.5) => Math.abs(a - b) <= tol;

/**
 * Une image factice : Fabric accepte n'importe quel élément portant
 * naturalWidth/naturalHeight, ce qui évite de charger un vrai fichier.
 */
function fakeImage(canvas, w, h) {
  const element = { width: w, height: h, naturalWidth: w, naturalHeight: h };
  const img = new fabric.FabricImage(element, { left: 0, top: 0 });
  canvas.add(img);
  canvas.setActiveObject(img);
  return img;
}

function newCanvas() {
  const c = new fabric.StaticCanvas(null, { width: 1080, height: 1080 });
  // StaticCanvas n'a pas de sélection : on simule l'objet actif.
  let active = null;
  c.setActiveObject = (o) => {
    active = o;
    return c;
  };
  c.getActiveObject = () => active;
  return c;
}

console.log("\nREMPLIR LE CADRE (cover)");
{
  // Source paysage 1600×900 dans un cadre carré 1080×1080.
  const canvas = newCanvas();
  const img = fakeImage(canvas, 1600, 900);
  const done = fillFrame(canvas, { left: 0, top: 0, width: 1080, height: 1080 });

  ok("appliqué", done);
  // Il faut couvrir la hauteur : 1080/900 = 1.2
  ok("échelle = max des ratios", near(img.scaleX, 1.2), `${img.scaleX}`);
  ok("échelles égales (pas de déformation)", img.scaleX === img.scaleY);

  const shownWidth = img.width * img.scaleX;
  const shownHeight = img.height * img.scaleY;
  ok("le cadre est rempli en largeur", near(shownWidth, 1080), `${Math.round(shownWidth)}`);
  ok("le cadre est rempli en hauteur", near(shownHeight, 1080), `${Math.round(shownHeight)}`);

  ok("rognage horizontal (source trop large)", img.cropX > 0, `cropX ${Math.round(img.cropX)}`);
  ok("pas de rognage vertical", near(img.cropY, 0), `cropY ${img.cropY}`);
  ok("recadrage centré", near(img.cropX, (1600 - 1080 / 1.2) / 2), `${Math.round(img.cropX)}`);
}

console.log("\nAJUSTER DANS LE CADRE (contain)");
{
  const canvas = newCanvas();
  const img = fakeImage(canvas, 1600, 900);
  const done = fitFrame(canvas, { left: 0, top: 0, width: 1080, height: 1080 });

  ok("appliqué", done);
  // Il faut tenir en largeur : 1080/1600 = 0.675
  ok("échelle = min des ratios", near(img.scaleX, 0.675), `${img.scaleX}`);
  ok("aucun rognage", img.cropX === 0 && img.cropY === 0);

  const shownWidth = img.width * img.scaleX;
  const shownHeight = img.height * img.scaleY;
  ok("tient en largeur", near(shownWidth, 1080), `${Math.round(shownWidth)}`);
  ok("tient en hauteur", shownHeight <= 1080 + 0.5, `${Math.round(shownHeight)}`);
  ok("centré verticalement", near(img.top, (1080 - shownHeight) / 2), `top ${Math.round(img.top)}`);
}

console.log("\nRECADRER À UN RAPPORT");
{
  const canvas = newCanvas();
  const img = fakeImage(canvas, 1600, 900);

  cropToRatio(canvas, 1); // carré
  ok("rapport carré obtenu", near(img.width / img.height, 1), `${(img.width / img.height).toFixed(3)}`);
  ok("la hauteur source est conservée", near(img.height, 900), `${img.height}`);
  ok("rogné sur les côtés", near(img.width, 900), `${Math.round(img.width)}`);
  ok("centré", near(img.cropX, (1600 - 900) / 2), `${Math.round(img.cropX)}`);
}

{
  const canvas = newCanvas();
  const img = fakeImage(canvas, 900, 1600); // portrait
  cropToRatio(canvas, 16 / 9);
  ok(
    "source portrait → rognage haut/bas",
    img.cropY > 0 && near(img.cropX, 0),
    `cropY ${Math.round(img.cropY)}`
  );
  ok("rapport 16:9 obtenu", near(img.width / img.height, 16 / 9, 0.01));
}

console.log("\nANNULER LE RECADRAGE");
{
  const canvas = newCanvas();
  const img = fakeImage(canvas, 1600, 900);
  fillFrame(canvas, { left: 0, top: 0, width: 1080, height: 1080 });
  ok("recadré avant", img.cropX > 0);

  resetCrop(canvas);
  ok("recadrage annulé", img.cropX === 0 && img.cropY === 0);
  ok("dimensions source rendues", img.width === 1600 && img.height === 900, `${img.width}×${img.height}`);
}

console.log("\nCAS LIMITES");
{
  const canvas = newCanvas();
  ok("sans sélection : aucune image active", activeImage(canvas) === null);
  ok("remplir sans image ne casse rien", fillFrame(canvas, { left: 0, top: 0, width: 100, height: 100 }) === false);
  ok("ajuster sans image ne casse rien", fitFrame(canvas, { left: 0, top: 0, width: 100, height: 100 }) === false);
  ok("annuler sans image ne casse rien", resetCrop(canvas) === false);

  const c2 = newCanvas();
  fakeImage(c2, 1600, 900);
  ok("rapport nul refusé", cropToRatio(c2, 0) === false);
}

console.log("\nSOURCE CARRÉE DANS UN CADRE LARGE");
{
  const canvas = newCanvas();
  const img = fakeImage(canvas, 1000, 1000);
  fillFrame(canvas, { left: 0, top: 0, width: 1128, height: 191 });

  const shownWidth = img.width * img.scaleX;
  const shownHeight = img.height * img.scaleY;
  ok("bannière remplie en largeur", near(shownWidth, 1128), `${Math.round(shownWidth)}`);
  ok("bannière remplie en hauteur", near(shownHeight, 191), `${Math.round(shownHeight)}`);
  ok("rognage vertical franc", img.cropY > 300, `cropY ${Math.round(img.cropY)}`);
}

console.log(`\n${passed} réussis, ${failed} échoués\n`);
process.exit(failed === 0 ? 0 : 1);
