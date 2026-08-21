"use client";

import type { Canvas, FabricImage } from "fabric";
import { loadFabric } from "./engine";

/**
 * Collage : recadrage, masques, ajustement dans un cadre.
 *
 * Deux mécanismes distincts de Fabric, souvent confondus :
 *
 * - `cropX`/`cropY` + `width`/`height` découpent la source elle-même. Les
 *   pixels hors cadre ne sont plus dessinés du tout ; c'est un vrai recadrage,
 *   destructeur à l'export mais réversible tant qu'on garde l'original.
 * - `clipPath` masque à l'affichage. L'image reste entière dessous, on ne fait
 *   que limiter ce qui se voit — c'est ce qu'il faut pour un masque de forme.
 *
 * Le studio utilise le premier pour « remplir un cadre » (le geste courant du
 * CM : une photo qui doit occuper exactement une zone) et le second pour les
 * masques géométriques.
 */

type FabricModule = typeof import("fabric");

function isImage(o: unknown): o is FabricImage {
  const t = (o as { type?: string } | null)?.type;
  return t === "image" || t === "Image";
}

/** L'image sélectionnée, ou null si la sélection n'en est pas une. */
export function activeImage(canvas: Canvas): FabricImage | null {
  const obj = canvas.getActiveObject();
  return isImage(obj) ? obj : null;
}

/**
 * Remplit un cadre : l'image couvre entièrement la zone, le débord est recadré.
 *
 * C'est le comportement de `object-fit: cover` en CSS — l'image n'est jamais
 * déformée, elle est agrandie au minimum nécessaire puis rognée au centre.
 */
export function fillFrame(
  canvas: Canvas,
  frame: { left: number; top: number; width: number; height: number }
): boolean {
  const img = activeImage(canvas);
  if (!img) return false;

  const source = img.getOriginalSize();
  if (!source.width || !source.height) return false;

  // Le facteur qui couvre les deux dimensions.
  const scale = Math.max(frame.width / source.width, frame.height / source.height);

  // Portion de la source visible dans le cadre, exprimée en pixels source.
  const visibleWidth = frame.width / scale;
  const visibleHeight = frame.height / scale;

  img.set({
    cropX: Math.max(0, (source.width - visibleWidth) / 2),
    cropY: Math.max(0, (source.height - visibleHeight) / 2),
    width: Math.min(source.width, visibleWidth),
    height: Math.min(source.height, visibleHeight),
    scaleX: scale,
    scaleY: scale,
    left: frame.left,
    top: frame.top,
  });
  img.setCoords();
  canvas.requestRenderAll();
  return true;
}

/**
 * Ajuste dans un cadre : l'image tient entièrement, sans rognage.
 *
 * Équivalent de `object-fit: contain`. Le cadre peut rester partiellement vide.
 */
export function fitFrame(
  canvas: Canvas,
  frame: { left: number; top: number; width: number; height: number }
): boolean {
  const img = activeImage(canvas);
  if (!img) return false;

  const source = img.getOriginalSize();
  if (!source.width || !source.height) return false;

  const scale = Math.min(frame.width / source.width, frame.height / source.height);

  img.set({
    // Recadrage annulé : on montre la source entière.
    cropX: 0,
    cropY: 0,
    width: source.width,
    height: source.height,
    scaleX: scale,
    scaleY: scale,
    // Centré dans le cadre.
    left: frame.left + (frame.width - source.width * scale) / 2,
    top: frame.top + (frame.height - source.height * scale) / 2,
  });
  img.setCoords();
  canvas.requestRenderAll();
  return true;
}

/** Annule tout recadrage et rend à l'image sa taille source. */
export function resetCrop(canvas: Canvas): boolean {
  const img = activeImage(canvas);
  if (!img) return false;

  const source = img.getOriginalSize();
  img.set({ cropX: 0, cropY: 0, width: source.width, height: source.height });
  img.setCoords();
  canvas.requestRenderAll();
  return true;
}

/**
 * Rogne l'image aux proportions demandées, en gardant le centre.
 *
 * Utile pour aligner plusieurs photos sur un même rapport dans un collage.
 */
export function cropToRatio(canvas: Canvas, ratio: number): boolean {
  const img = activeImage(canvas);
  if (!img) return false;

  const source = img.getOriginalSize();
  if (!source.width || !source.height || ratio <= 0) return false;

  const sourceRatio = source.width / source.height;
  let width = source.width;
  let height = source.height;

  if (sourceRatio > ratio) {
    // Source trop large : on rogne sur les côtés.
    width = source.height * ratio;
  } else {
    // Source trop haute : on rogne en haut et en bas.
    height = source.width / ratio;
  }

  img.set({
    cropX: (source.width - width) / 2,
    cropY: (source.height - height) / 2,
    width,
    height,
  });
  img.setCoords();
  canvas.requestRenderAll();
  return true;
}

export type MaskShape = "rect" | "circle" | "square";

/**
 * Applique un masque de forme à l'image sélectionnée.
 *
 * Le masque est relatif au centre de l'objet (`absolutePositioned: false`),
 * donc il suit l'image quand on la déplace — un masque qui reste en arrière
 * quand on bouge la photo serait inutilisable.
 *
 * Le cercle est le seul arrondi toléré du système : c'est une découpe
 * d'image, pas un coin de composant, et le readme n'interdit que les
 * corner-radius.
 */
export async function applyMask(canvas: Canvas, shape: MaskShape): Promise<boolean> {
  const img = activeImage(canvas);
  if (!img) return false;

  const fabric = await loadFabric();
  const width = (img.width ?? 0);
  const height = (img.height ?? 0);
  if (!width || !height) return false;

  const side = Math.min(width, height);

  let clip;
  if (shape === "circle") {
    clip = new fabric.Circle({
      radius: side / 2,
      originX: "center",
      originY: "center",
      left: 0,
      top: 0,
    });
  } else if (shape === "square") {
    clip = new fabric.Rect({
      width: side,
      height: side,
      originX: "center",
      originY: "center",
      left: 0,
      top: 0,
      rx: 0,
      ry: 0,
    });
  } else {
    clip = new fabric.Rect({
      width,
      height,
      originX: "center",
      originY: "center",
      left: 0,
      top: 0,
      rx: 0,
      ry: 0,
    });
  }

  img.clipPath = clip;
  canvas.requestRenderAll();
  return true;
}

/** Retire le masque. */
export function clearMask(canvas: Canvas): boolean {
  const img = activeImage(canvas);
  if (!img) return false;
  img.clipPath = undefined;
  canvas.requestRenderAll();
  return true;
}

/**
 * Compose une grille de collage à partir des images sélectionnées.
 *
 * Chaque image remplit sa cellule (recadrage « cover ») et les cellules sont
 * séparées par la gouttière — c'est le montage que le système appelle « grille
 * modulaire », avec la structure visible.
 */
export async function arrangeGrid(
  canvas: Canvas,
  opts: {
    columns?: number;
    gutter?: number;
    frame?: { left: number; top: number; width: number; height: number };
  } = {}
): Promise<number> {
  const images = canvas.getObjects().filter(isImage);
  if (images.length === 0) return 0;

  const columns = Math.max(1, opts.columns ?? 2);
  const gutter = opts.gutter ?? 8;
  const frame = opts.frame ?? {
    left: 0,
    top: 0,
    width: canvas.getWidth(),
    height: canvas.getHeight(),
  };

  const rows = Math.ceil(images.length / columns);
  const cellWidth = (frame.width - gutter * (columns - 1)) / columns;
  const cellHeight = (frame.height - gutter * (rows - 1)) / rows;

  images.forEach((img, i) => {
    const col = i % columns;
    const row = Math.floor(i / columns);
    const left = frame.left + col * (cellWidth + gutter);
    const top = frame.top + row * (cellHeight + gutter);

    const source = img.getOriginalSize();
    if (!source.width || !source.height) return;

    const scale = Math.max(cellWidth / source.width, cellHeight / source.height);
    const visibleWidth = cellWidth / scale;
    const visibleHeight = cellHeight / scale;

    img.set({
      cropX: Math.max(0, (source.width - visibleWidth) / 2),
      cropY: Math.max(0, (source.height - visibleHeight) / 2),
      width: Math.min(source.width, visibleWidth),
      height: Math.min(source.height, visibleHeight),
      scaleX: scale,
      scaleY: scale,
      left,
      top,
    });
    img.setCoords();
  });

  canvas.requestRenderAll();
  return images.length;
}

/** Le cadre du canevas entier — cible par défaut d'un remplissage. */
export function canvasFrame(canvas: Canvas) {
  return { left: 0, top: 0, width: canvas.getWidth(), height: canvas.getHeight() };
}

export type { FabricModule };
