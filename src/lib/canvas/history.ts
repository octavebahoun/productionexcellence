"use client";

import type { Canvas } from "fabric";
import type { CanvasDocument } from "@/lib/validation/contracts";
import { loadDocument, toDocument } from "./engine";

/**
 * Historique d'édition — annuler / rétablir.
 *
 * Le modèle est celui d'une pile d'états complets du document plutôt qu'un
 * journal de commandes inversibles : un canevas a trop d'opérations
 * différentes (déplacement, échelle, rotation, saisie, filtre, ordre de
 * calque) pour qu'écrire l'inverse de chacune soit fiable. Un document
 * sérialisé pèse quelques dizaines de kilo-octets, et la pile est bornée.
 *
 * Le piège à éviter : restaurer un état déclenche les mêmes événements
 * Fabric qu'une modification de l'utilisateur. Sans le drapeau `restoring`,
 * chaque annulation s'enregistrerait elle-même et l'historique tournerait
 * en rond.
 */

const LIMIT = 60;

/**
 * La pile d'états, sans dépendance à Fabric ni au DOM.
 *
 * Séparée de `History` pour être testable : `loadFromJSON` exige un contexte
 * 2D réel, indisponible sous Node, ce qui rendrait la logique de pile —
 * la partie subtile — impossible à éprouver autrement.
 */
export class HistoryStack {
  private past: string[] = [];
  private future: string[] = [];
  private present: string | null = null;
  private restoring = false;

  get canUndo(): boolean {
    return this.past.length > 0;
  }

  get canRedo(): boolean {
    return this.future.length > 0;
  }

  get size(): number {
    return this.past.length;
  }

  get isRestoring(): boolean {
    return this.restoring;
  }

  reset(snapshot: string): void {
    this.past = [];
    this.future = [];
    this.present = snapshot;
  }

  /** Empile l'état. Retourne false s'il est identique au courant. */
  push(snapshot: string): boolean {
    if (this.restoring) return false;
    if (snapshot === this.present) return false;

    if (this.present !== null) {
      this.past.push(this.present);
      // Pile bornée : au-delà, on oublie les états les plus anciens.
      if (this.past.length > LIMIT) this.past.shift();
    }
    this.present = snapshot;
    // Une nouvelle action rend caduc tout ce qui avait été annulé.
    this.future = [];
    return true;
  }

  /**
   * L'état à restaurer pour annuler, ou null.
   *
   * `present` avance ici même : la pile doit rester cohérente à elle seule,
   * sans dépendre d'un appel ultérieur à `beginRestore`. Sans cela, deux
   * annulations d'affilée empilent deux fois le même état dans le futur.
   */
  stepBack(): string | null {
    const previous = this.past.pop();
    if (previous === undefined) return null;
    if (this.present !== null) this.future.push(this.present);
    this.present = previous;
    return previous;
  }

  /** L'état à restaurer pour rétablir, ou null. */
  stepForward(): string | null {
    const next = this.future.pop();
    if (next === undefined) return null;
    if (this.present !== null) this.past.push(this.present);
    this.present = next;
    return next;
  }

  beginRestore(snapshot: string): void {
    this.restoring = true;
    this.present = snapshot;
  }

  endRestore(): void {
    this.restoring = false;
  }
}

export class History {
  private readonly stack = new HistoryStack();

  get canUndo(): boolean {
    return this.stack.canUndo;
  }

  get canRedo(): boolean {
    return this.stack.canRedo;
  }

  get size(): number {
    return this.stack.size;
  }

  /** Vrai pendant une restauration : les appelants doivent ignorer les événements. */
  get isRestoring(): boolean {
    return this.stack.isRestoring;
  }

  /** Fixe l'état initial sans créer d'entrée annulable. */
  reset(canvas: Canvas): void {
    this.stack.reset(JSON.stringify(toDocument(canvas)));
  }

  /**
   * Enregistre l'état courant.
   * Retourne false si rien n'a changé — inutile d'empiler des doublons.
   */
  record(canvas: Canvas): boolean {
    return this.stack.push(JSON.stringify(toDocument(canvas)));
  }

  async undo(canvas: Canvas): Promise<boolean> {
    const previous = this.stack.stepBack();
    if (previous === null) return false;
    await this.restore(canvas, previous);
    return true;
  }

  async redo(canvas: Canvas): Promise<boolean> {
    const next = this.stack.stepForward();
    if (next === null) return false;
    await this.restore(canvas, next);
    return true;
  }

  private async restore(canvas: Canvas, snapshot: string): Promise<void> {
    this.stack.beginRestore(snapshot);
    try {
      await loadDocument(canvas, JSON.parse(snapshot) as CanvasDocument);
    } finally {
      // Fabric émet ses événements de rendu de façon asynchrone : on relâche
      // le drapeau au tour suivant pour ne pas ré-enregistrer la restauration.
      setTimeout(() => this.stack.endRestore(), 0);
    }
  }
}
