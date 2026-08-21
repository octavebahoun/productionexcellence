#!/usr/bin/env node
/**
 * L'historique d'édition — la logique de pile.
 *
 * Les pièges couverts : ne pas empiler de doublons, purger le futur après une
 * nouvelle action, borner la pile, et refuser d'enregistrer pendant une
 * restauration (sinon chaque annulation s'enregistre elle-même et l'historique
 * tourne en rond).
 *
 * La restauration effective passe par `loadFromJSON`, qui exige un contexte 2D
 * réel : elle se vérifie dans le navigateur, pas ici.
 */
import { register } from "node:module";

register("./alias-hook.mjs", import.meta.url);

const { HistoryStack } = await import("../src/lib/canvas/history.ts");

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

/** Un état, représenté par le nombre d'objets qu'il contient. */
const state = (n) => JSON.stringify({ objects: Array.from({ length: n }, (_, i) => ({ i })) });
const count = (snapshot) => JSON.parse(snapshot).objects.length;

console.log("\nÉTAT INITIAL");
{
  const h = new HistoryStack();
  h.reset(state(0));
  ok("rien à annuler au départ", !h.canUndo && !h.canRedo);
  ok("pile vide", h.size === 0);
}

console.log("\nENREGISTREMENT");
{
  const h = new HistoryStack();
  h.reset(state(0));

  ok("un changement est empilé", h.push(state(1)));
  ok("annulable", h.canUndo);
  ok("un état identique est refusé", !h.push(state(1)));
  ok("la pile n'a pas grossi", h.size === 1, `taille ${h.size}`);
}

console.log("\nANNULER / RÉTABLIR");
{
  const h = new HistoryStack();
  h.reset(state(0));
  h.push(state(1));

  const back = h.stepBack();
  ok("annuler rend l'état précédent", back !== null && count(back) === 0, `${count(back)} objets`);
  ok("rétablissable", h.canRedo);
  ok("plus rien à annuler", !h.canUndo);

  const forward = h.stepForward();
  ok("rétablir rend l'état suivant", forward !== null && count(forward) === 1);
  ok("plus rien à rétablir", !h.canRedo);
  ok("de nouveau annulable", h.canUndo);
}

console.log("\nPLUSIEURS ÉTAPES");
{
  const h = new HistoryStack();
  h.reset(state(0));
  for (let i = 1; i <= 3; i += 1) h.push(state(i));
  ok("trois états empilés", h.size === 3, `taille ${h.size}`);

  ok("première annulation → 2", count(h.stepBack()) === 2);
  ok("deuxième annulation → 1", count(h.stepBack()) === 1);
  ok("rétablissement → 2", count(h.stepForward()) === 2);
  ok("annulations et rétablissements se compensent", h.canUndo && h.canRedo);
}

console.log("\nLE FUTUR EST PURGÉ PAR UNE NOUVELLE ACTION");
{
  const h = new HistoryStack();
  h.reset(state(0));
  h.push(state(1));
  h.stepBack();
  ok("rétablissement disponible après annulation", h.canRedo);

  h.push(state(9));
  ok("une nouvelle action efface le futur", !h.canRedo);
  ok("l'action reste annulable", h.canUndo);
}

console.log("\nLA RESTAURATION NE S'AUTO-ENREGISTRE PAS");
{
  const h = new HistoryStack();
  h.reset(state(0));
  h.push(state(1));
  const before = h.size;

  h.beginRestore(state(0));
  ok("push() refusé pendant la restauration", !h.push(state(5)));
  ok("la pile n'a pas été polluée", h.size === before, `avant ${before}, après ${h.size}`);

  h.endRestore();
  ok("push() de nouveau accepté après", h.push(state(5)));
}

console.log("\nBORNES");
{
  const h = new HistoryStack();
  h.reset(state(0));

  ok("annuler sans historique rend null", h.stepBack() === null);
  ok("rétablir sans futur rend null", h.stepForward() === null);

  for (let i = 1; i <= 75; i += 1) h.push(state(i));
  ok("pile bornée à 60", h.size === 60, `taille ${h.size}`);

  // Les plus anciens sont oubliés, les récents conservés.
  const oldest = h.stepBack();
  ok("l'état le plus récent reste accessible", count(oldest) === 74, `${count(oldest)}`);
}

console.log(`\n${passed} réussis, ${failed} échoués\n`);
process.exit(failed === 0 ? 0 : 1);
