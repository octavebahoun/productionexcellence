"use client";

import type { Canvas, FabricObject as FabricNativeObject, StaticCanvas } from "fabric";
import type { CanvasDocument, FormatId } from "@/lib/validation/contracts";
import { FORMATS } from "@/lib/validation/contracts";
import { ROLES } from "@/lib/ds/tokens.generated";

/**
 * Enveloppe de Fabric.js.
 *
 * Fabric touche au DOM : il n'est jamais importé au niveau module (le rendu
 * serveur de Next planterait), mais chargé dynamiquement à l'initialisation.
 */

type FabricModule = typeof import("fabric");

let fabricModule: FabricModule | null = null;

export async function loadFabric(): Promise<FabricModule> {
  if (!fabricModule) fabricModule = await import("fabric");
  return fabricModule;
}

/** Propriétés hors du set par défaut de Fabric qu'il faut conserver à la sérialisation. */
const EXTRA_PROPS = ["charSpacing", "lineHeight", "rx", "ry", "selectable", "evented"];

/** Version de format écrite dans les documents sérialisés. */
const FABRIC_VERSION = "7.0.0";

export interface StudioCanvas {
  canvas: Canvas;
  format: FormatId;
  /** Asynchrone : Fabric 7 détache le DOM en plusieurs temps. */
  destroy: () => Promise<void>;
}

export async function createCanvas(
  el: HTMLCanvasElement,
  format: FormatId,
  opts: { onChange?: () => void; onSelection?: () => void } = {}
): Promise<StudioCanvas> {
  const fabric = await loadFabric();
  const spec = FORMATS[format];

  // Fabric marque l'élément qu'il a pris en charge. Le rechargement à chaud
  // peut remplacer ce module sans démonter le composant : l'ancien canevas
  // reste alors accroché à l'élément et Fabric refuse de le réinitialiser.
  const claimed = el as HTMLCanvasElement & { __fabricStudio?: Canvas };
  if (claimed.__fabricStudio) {
    try {
      await claimed.__fabricStudio.dispose();
    } catch {
      // L'ancien canevas était déjà en cours de destruction : rien à faire.
    }
    delete claimed.__fabricStudio;
  }

  const canvas = new fabric.Canvas(el, {
    width: spec.width,
    height: spec.height,
    backgroundColor: ROLES.bg,
    preserveObjectStacking: true,
    // Le système n'a pas de coin arrondi ; les poignées suivent.
    selectionColor: "rgba(236, 48, 19, 0.12)",
    selectionBorderColor: ROLES.accent,
    selectionLineWidth: 2,
  });

  // Poignées de sélection à la marque : carrées, accent, 2px.
  // ownDefaults est muté globalement par Fabric ; on l'étend sans le remplacer.
  //
  // originX/originY : Fabric 7 centre les objets sur left/top par défaut,
  // là où Fabric 5 et 6 les ancraient en haut à gauche. Tout le studio — les
  // templates, la grille d'espacement, le calage — raisonne en coin haut-gauche.
  // On rétablit donc cette convention globalement plutôt que de la répéter
  // sur chaque objet créé.
  Object.assign(fabric.FabricObject.ownDefaults, {
    originX: "left",
    originY: "top",
    borderColor: ROLES.accent,
    cornerColor: ROLES.accent,
    cornerStrokeColor: ROLES.accent,
    cornerStyle: "rect",
    cornerSize: 10,
    transparentCorners: false,
    borderScaleFactor: 2,
  });

  if (opts.onChange) {
    const notify = opts.onChange;
    for (const evt of [
      "object:added",
      "object:removed",
      "object:modified",
      "text:changed",
    ] as const) {
      canvas.on(evt, notify);
    }
  }

  if (opts.onSelection) {
    const notify = opts.onSelection;
    for (const evt of [
      "selection:created",
      "selection:updated",
      "selection:cleared",
    ] as const) {
      canvas.on(evt, notify);
    }
  }

  claimed.__fabricStudio = canvas;

  return {
    canvas,
    format,
    destroy: async () => {
      canvas.off();
      if (claimed.__fabricStudio === canvas) delete claimed.__fabricStudio;
      await canvas.dispose();
    },
  };
}

/**
 * Rend un document dans un canevas non interactif.
 *
 * Un aperçu n'a pas besoin de sélection, de poignées ni d'événements : on
 * utilise `StaticCanvas`, bien plus léger, et on le dimensionne à la taille
 * d'affichage voulue via le zoom plutôt qu'en redimensionnant les objets.
 *
 * Retourne une fonction de démontage — sans elle, changer d'aperçu laisserait
 * des canevas orphelins accrochés au DOM.
 */
export async function renderPreview(
  el: HTMLCanvasElement,
  doc: CanvasDocument,
  format: FormatId,
  displayWidth: number
): Promise<() => Promise<void>> {
  const fabric = await loadFabric();
  const spec = FORMATS[format];
  const scale = displayWidth / spec.width;

  // Même garde que loadDocument : une image sans source casse le rendu.
  const safe: CanvasDocument = {
    ...doc,
    objects: doc.objects.filter(
      (o) => !(/^image$/i.test(o.type) && !String(o.src ?? "").trim())
    ),
  };

  const claimed = el as HTMLCanvasElement & { __fabricPreview?: StaticCanvas };
  if (claimed.__fabricPreview) {
    try {
      await claimed.__fabricPreview.dispose();
    } catch {
      /* déjà en cours de destruction */
    }
    delete claimed.__fabricPreview;
  }

  const canvas = new fabric.StaticCanvas(el, {
    width: Math.round(spec.width * scale),
    height: Math.round(spec.height * scale),
    backgroundColor: (safe.background as string) ?? ROLES.bg,
    renderOnAddRemove: false,
  });
  claimed.__fabricPreview = canvas;

  await canvas.loadFromJSON(safe);
  if (typeof safe.background === "string") canvas.backgroundColor = safe.background;
  // Le zoom réduit l'ensemble sans toucher aux coordonnées des objets.
  canvas.setZoom(scale);
  canvas.renderAll();

  return async () => {
    if (claimed.__fabricPreview === canvas) delete claimed.__fabricPreview;
    await canvas.dispose();
  };
}

/**
 * Sérialise pour la base et pour le validateur.
 *
 * En Fabric 7, `toJSON()` ne prend plus d'argument : c'est `toObject()` qui
 * accepte la liste des propriétés à conserver au-delà du jeu par défaut.
 */
export function toDocument(canvas: Canvas): CanvasDocument {
  const json = canvas.toObject([...EXTRA_PROPS]) as unknown as CanvasDocument;
  return {
    version: json.version ?? FABRIC_VERSION,
    background: (canvas.backgroundColor as string) ?? null,
    objects: json.objects ?? [],
  };
}

export async function loadDocument(canvas: Canvas, doc: CanvasDocument): Promise<void> {
  // Une image sans source produit un élément de dimension zéro, et Fabric
  // échoue au rendu (« drawImage : width or height of 0 »). On les écarte
  // plutôt que de laisser le canevas planter.
  const safe: CanvasDocument = {
    ...doc,
    objects: doc.objects.filter(
      (o) => !(/^image$/i.test(o.type) && !String(o.src ?? "").trim())
    ),
  };
  await canvas.loadFromJSON(safe);
  if (typeof doc.background === "string") canvas.backgroundColor = doc.background;
  canvas.requestRenderAll();
}

/* ------------------------------------------------------------------ *
 * Ajout d'objets — toujours conformes par construction
 * ------------------------------------------------------------------ */

export interface TextOptions {
  fontSize?: number;
  fontWeight?: number;
  charSpacing?: number;
  lineHeight?: number;
  fill?: string;
  left?: number;
  top?: number;
  width?: number;
  /** Passe directement en édition — pour une zone que le CM vient de dessiner. */
  editNow?: boolean;
}

/**
 * Trouve une place libre pour un nouvel objet.
 *
 * Sans ça, chaque ajout atterrit au même endroit et les objets s'empilent
 * en un tas illisible. On décale vers le bas tant que la position est prise.
 */
function freeSlot(canvas: Canvas, left: number, top: number, step = 40): number {
  const taken = canvas.getObjects().map((o) => ({ l: o.left ?? 0, t: o.top ?? 0 }));
  let candidate = top;
  let guard = 0;
  while (
    guard < 40 &&
    taken.some((p) => Math.abs(p.l - left) < 24 && Math.abs(p.t - candidate) < 24)
  ) {
    candidate += step;
    guard += 1;
  }
  // Rester sur la grille d'espacement.
  return Math.round(candidate / 4) * 4;
}

export async function addText(
  canvas: Canvas,
  value: string,
  opts: TextOptions = {}
): Promise<void> {
  const fabric = await loadFabric();
  const left = opts.left ?? 120;
  const top = opts.top ?? freeSlot(canvas, left, 120);

  const box = new fabric.Textbox(value, {
    fontFamily: "Archivo",
    fontSize: opts.fontSize ?? 48,
    fontWeight: opts.fontWeight ?? 400,
    charSpacing: opts.charSpacing ?? 0,
    lineHeight: opts.lineHeight ?? 1.2,
    // Fer à gauche : le système n'admet rien d'autre.
    textAlign: "left",
    fill: opts.fill ?? ROLES.ink,
    left,
    top,
    width: opts.width ?? canvas.getWidth() - 240,
  });
  canvas.add(box);
  canvas.setActiveObject(box);

  if (opts.editNow) {
    box.enterEditing();
    box.selectAll();
  }
  canvas.requestRenderAll();
}

/**
 * Outil « zone de texte » : le CM trace un rectangle, la zone s'y crée.
 *
 * C'est le geste attendu d'un éditeur graphique — on désigne l'emplacement
 * et la largeur d'un glissé, au lieu de recevoir un bloc à une place imposée.
 * Retourne une fonction pour interrompre l'outil.
 */
export async function beginTextBoxTool(
  canvas: Canvas,
  opts: {
    onDone?: () => void;
    fill?: string;
    fontSize?: number;
    fontWeight?: number;
    charSpacing?: number;
    lineHeight?: number;
  } = {}
): Promise<() => void> {
  const fabric = await loadFabric();

  let origin: { x: number; y: number } | null = null;
  let preview: InstanceType<FabricModule["Rect"]> | null = null;

  // Pendant le tracé, la sélection normale gênerait.
  const previousSelection = canvas.selection;
  canvas.selection = false;
  canvas.discardActiveObject();
  canvas.defaultCursor = "crosshair";
  canvas.requestRenderAll();

  const clearPreview = () => {
    if (preview) {
      canvas.remove(preview);
      preview = null;
    }
  };

  const onDown = (e: { scenePoint: { x: number; y: number } }) => {
    origin = { x: e.scenePoint.x, y: e.scenePoint.y };
    preview = new fabric.Rect({
      left: origin.x,
      top: origin.y,
      width: 1,
      height: 1,
      fill: "transparent",
      stroke: ROLES.accent,
      strokeWidth: 2,
      strokeDashArray: [8, 6],
      selectable: false,
      evented: false,
      rx: 0,
      ry: 0,
    });
    canvas.add(preview);
  };

  const onMove = (e: { scenePoint: { x: number; y: number } }) => {
    if (!origin || !preview) return;
    const x = e.scenePoint.x;
    const y = e.scenePoint.y;
    preview.set({
      left: Math.min(origin.x, x),
      top: Math.min(origin.y, y),
      width: Math.abs(x - origin.x),
      height: Math.abs(y - origin.y),
    });
    canvas.requestRenderAll();
  };

  const onUp = async () => {
    if (!origin || !preview) return;

    const snap = (n: number) => Math.round(n / 4) * 4;
    const left = snap(preview.left ?? 0);
    const top = snap(preview.top ?? 0);
    const width = snap(preview.width ?? 0);

    clearPreview();
    const start = origin;
    origin = null;

    // Un simple clic (sans glissé) ne dessine rien : on pose une zone par défaut.
    const isClick = width < 40;
    stop();

    await addText(canvas, "Votre texte", {
      left: isClick ? snap(start.x) : left,
      top: isClick ? snap(start.y) : top,
      width: isClick ? Math.min(600, canvas.getWidth() - snap(start.x) - 40) : width,
      fill: opts.fill ?? ROLES.ink,
      fontSize: opts.fontSize,
      fontWeight: opts.fontWeight,
      charSpacing: opts.charSpacing,
      lineHeight: opts.lineHeight,
      editNow: true,
    });

    opts.onDone?.();
  };

  function stop() {
    canvas.off("mouse:down", onDown as never);
    canvas.off("mouse:move", onMove as never);
    canvas.off("mouse:up", onUp as never);
    clearPreview();
    origin = null;
    canvas.selection = previousSelection;
    canvas.defaultCursor = "default";
    canvas.requestRenderAll();
  }

  canvas.on("mouse:down", onDown as never);
  canvas.on("mouse:move", onMove as never);
  canvas.on("mouse:up", onUp as never);

  return stop;
}

export async function addRect(
  canvas: Canvas,
  opts: { left?: number; top?: number; width?: number; height?: number; fill?: string } = {}
): Promise<void> {
  const fabric = await loadFabric();
  const left = opts.left ?? 120;
  const rect = new fabric.Rect({
    left,
    top: opts.top ?? freeSlot(canvas, left, 120),
    width: opts.width ?? 400,
    height: opts.height ?? 400,
    fill: opts.fill ?? ROLES.ink,
    // Radius 0 : non négociable dans ce système.
    rx: 0,
    ry: 0,
  });
  canvas.add(rect);
  canvas.setActiveObject(rect);
  canvas.requestRenderAll();
}

/** Filet horizontal — 2px, l'épaisseur imposée par le système. */
export async function addRule(
  canvas: Canvas,
  opts: { left?: number; top?: number; width?: number; fill?: string } = {}
): Promise<void> {
  const fabric = await loadFabric();
  const ruleLeft = opts.left ?? 120;
  const line = new fabric.Rect({
    left: ruleLeft,
    top: opts.top ?? freeSlot(canvas, ruleLeft, 120),
    width: opts.width ?? canvas.getWidth() - 240,
    height: 2,
    fill: opts.fill ?? ROLES.ink,
    rx: 0,
    ry: 0,
    lockScalingY: true,
  });
  canvas.add(line);
  canvas.setActiveObject(line);
  canvas.requestRenderAll();
}

/**
 * Ajoute une image en appliquant d'emblée le filtre Grayscale.
 * Le système imprime les photographies en noir et blanc : plutôt que de laisser
 * le CM ajouter en couleur puis se faire refuser, on désature à l'insertion.
 */
export async function addImage(
  canvas: Canvas,
  url: string,
  opts: { left?: number; top?: number; maxWidth?: number } = {}
): Promise<void> {
  const fabric = await loadFabric();
  const img = await fabric.FabricImage.fromURL(url, { crossOrigin: "anonymous" });

  const maxW = opts.maxWidth ?? canvas.getWidth() - 240;
  if (img.width > maxW) img.scale(maxW / img.width);

  img.set({ left: opts.left ?? 120, top: opts.top ?? 120 });
  img.filters = [new fabric.filters.Grayscale()];
  img.applyFilters();

  canvas.add(img);
  canvas.setActiveObject(img);
  canvas.requestRenderAll();
}

/** Remet le filtre Grayscale sur toutes les images — réparation en un geste. */
export async function desaturateAll(canvas: Canvas): Promise<number> {
  const fabric = await loadFabric();
  let touched = 0;
  for (const obj of canvas.getObjects()) {
    if (obj.type !== "image") continue;
    const img = obj as InstanceType<FabricModule["FabricImage"]>;
    const has = img.filters?.some((f) => f instanceof fabric.filters.Grayscale);
    if (has) continue;
    img.filters = [new fabric.filters.Grayscale()];
    img.applyFilters();
    touched += 1;
  }
  if (touched) canvas.requestRenderAll();
  return touched;
}

/* ------------------------------------------------------------------ *
 * Manipulation
 * ------------------------------------------------------------------ */

export function removeActive(canvas: Canvas): void {
  const actives = canvas.getActiveObjects();
  if (!actives.length) return;
  actives.forEach((o) => canvas.remove(o));
  canvas.discardActiveObject();
  canvas.requestRenderAll();
}

/**
 * Duplique la sélection.
 *
 * `clone()` est asynchrone en Fabric 7 : une image doit recharger sa source
 * avant que la copie soit utilisable. Le décalage évite que la copie se
 * confonde avec l'original.
 */
export async function duplicateActive(canvas: Canvas, offset = 24): Promise<void> {
  const active = canvas.getActiveObject();
  if (!active) return;

  const copy = await active.clone();
  copy.set({
    left: (active.left ?? 0) + offset,
    top: (active.top ?? 0) + offset,
  });

  // Une sélection multiple se clone en groupe temporaire : on le dissout
  // pour que chaque objet reste manipulable séparément.
  if (copy.type === "activeselection" || copy.type === "ActiveSelection") {
    const group = copy as unknown as { forEachObject?: (fn: (o: FabricNativeObject) => void) => void };
    group.forEachObject?.((o) => canvas.add(o));
  } else {
    canvas.add(copy);
  }

  canvas.setActiveObject(copy);
  canvas.requestRenderAll();
}

export function moveActive(canvas: Canvas, dir: "front" | "back"): void {
  const obj = canvas.getActiveObject();
  if (!obj) return;
  if (dir === "front") canvas.bringObjectToFront(obj);
  else canvas.sendObjectToBack(obj);
  canvas.requestRenderAll();
}

/** Cale l'objet actif sur la grille d'espacement — corrige un avertissement en un clic. */
export function snapActive(canvas: Canvas, base = 4): void {
  const obj = canvas.getActiveObject();
  if (!obj) return;
  obj.set({
    left: Math.round((obj.left ?? 0) / base) * base,
    top: Math.round((obj.top ?? 0) / base) * base,
  });
  obj.setCoords();
  canvas.requestRenderAll();
}

/** Remet l'objet actif d'aplomb — le système est strictement orthogonal. */
export function straightenActive(canvas: Canvas): void {
  const obj = canvas.getActiveObject();
  if (!obj) return;
  const a = (((obj.angle ?? 0) % 360) + 360) % 360;
  const nearest = [0, 90, 180, 270, 360].reduce((best, t) =>
    Math.abs(a - t) < Math.abs(a - best) ? t : best
  );
  obj.set({ angle: nearest % 360 });
  obj.setCoords();
  canvas.requestRenderAll();
}

/** Sélectionne l'objet désigné par un chemin de violation ("objects[3]"). */
export function selectByPath(canvas: Canvas, path: string): boolean {
  const m = path.match(/^objects\[(\d+)\]$/);
  if (!m) return false;
  const obj = canvas.getObjects()[Number(m[1])] as FabricNativeObject | undefined;
  if (!obj) return false;
  canvas.setActiveObject(obj);
  canvas.requestRenderAll();
  return true;
}

/* ------------------------------------------------------------------ *
 * Export
 * ------------------------------------------------------------------ */

/**
 * PNG à l'échelle réelle du format.
 *
 * Le canevas est créé aux dimensions réelles (1080) et seulement réduit en CSS
 * pour l'affichage : le multiplicateur se calcule donc sur la largeur interne,
 * pas sur la taille à l'écran. Il vaut 1 dans le cas normal, et rattrape
 * l'écart si le canevas a été instancié à une autre taille.
 */
export function exportPNG(canvas: Canvas, format: FormatId): string {
  const spec = FORMATS[format];
  const internalWidth = canvas.getWidth() || spec.width;
  try {
    return canvas.toDataURL({
      format: "png",
      multiplier: spec.width / internalWidth,
    });
  } catch (e) {
    // Une image servie sans en-tête CORS « contamine » le canevas : le
    // navigateur refuse alors toute lecture des pixels. L'erreur brute
    // (SecurityError) n'apprend rien au CM, donc on dit ce qu'il faut faire.
    if (e instanceof DOMException && e.name === "SecurityError") {
      throw new Error(
        "Export impossible : une image est servie sans autorisation CORS. " +
          "Configurer la règle CORS du bucket R2 (voir README) puis réimporter l'image."
      );
    }
    throw e;
  }
}

export async function exportBlob(canvas: Canvas, format: FormatId): Promise<Blob> {
  const dataUrl = exportPNG(canvas, format);
  const res = await fetch(dataUrl);
  return res.blob();
}

/**
 * Miniature pour la bibliothèque.
 *
 * En JPEG plutôt qu'en PNG : une vignette de 480px pèse ~30 Ko contre ~300 Ko,
 * et la bibliothèque en charge des dizaines. La qualité importe peu à cette
 * taille, le volume oui.
 *
 * Renvoie null si le canevas est contaminé par une image sans CORS — une
 * miniature manquante ne doit pas empêcher d'enregistrer.
 */
export function exportThumbnail(canvas: Canvas, format: FormatId, maxEdge = 480): string | null {
  const spec = FORMATS[format];
  const internalWidth = canvas.getWidth() || spec.width;
  const scale = maxEdge / Math.max(spec.width, spec.height);

  try {
    return canvas.toDataURL({
      format: "jpeg",
      quality: 0.72,
      multiplier: (spec.width / internalWidth) * scale,
    });
  } catch {
    return null;
  }
}
