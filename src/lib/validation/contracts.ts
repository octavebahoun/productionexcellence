import {
  ALLOWED_COLORS,
  COLOR_NAMES,
  FONT_FAMILIES,
  MAX_RADIUS,
  SPACING_BASE,
  ROLES,
  RULE_WEIGHT,
  ACCENT_AREA_MAX,
  ACCENT_TEXT_MIN_SIZE,
} from "@/lib/ds/tokens.generated";

/* ------------------------------------------------------------------ *
 * Formats de sortie
 * ------------------------------------------------------------------ */

export const FORMATS = {
  "post-square": { label: "Post carré", width: 1080, height: 1080 },
  "post-portrait": { label: "Post portrait", width: 1080, height: 1350 },
  "story": { label: "Story", width: 1080, height: 1920 },
  "banner-linkedin": { label: "Bannière LinkedIn", width: 1128, height: 191 },
  "avatar": { label: "Avatar", width: 400, height: 400 },
} as const;

export type FormatId = keyof typeof FORMATS;

/* ------------------------------------------------------------------ *
 * Le document Fabric
 *
 * On décrit la forme sans dépendance externe : la validation qui compte ici
 * porte sur la marque, pas sur la structure Fabric. Une garde de forme suffit,
 * et le studio reste testable sans installation.
 * ------------------------------------------------------------------ */

export interface FabricObject {
  type: string;
  left?: number;
  top?: number;
  width?: number;
  height?: number;
  scaleX?: number;
  scaleY?: number;
  angle?: number;
  fill?: string | Record<string, unknown> | null;
  stroke?: string | null;
  strokeWidth?: number;
  rx?: number;
  ry?: number;
  opacity?: number;
  fontFamily?: string;
  fontSize?: number;
  fontWeight?: string | number;
  textAlign?: string;
  text?: string;
  charSpacing?: number;
  lineHeight?: number;
  originX?: string;
  originY?: string;
  src?: string;
  filters?: Array<Record<string, unknown>>;
  objects?: FabricObject[];
  [key: string]: unknown;
}

export interface CanvasDocument {
  version?: string;
  background?: string | null;
  objects: FabricObject[];
}

function isObjectLike(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** Garde de forme : un document exploitable a un tableau d'objets typés. */
export function parseDocument(
  input: unknown
): { ok: true; doc: CanvasDocument } | { ok: false; reason: string } {
  if (!isObjectLike(input)) return { ok: false, reason: "le document n'est pas un objet" };
  const objects = (input as { objects?: unknown }).objects;
  if (!Array.isArray(objects)) return { ok: false, reason: "champ « objects » absent ou non tableau" };

  for (let i = 0; i < objects.length; i += 1) {
    const o = objects[i];
    if (!isObjectLike(o)) return { ok: false, reason: `objects[${i}] n'est pas un objet` };
    if (typeof (o as { type?: unknown }).type !== "string") {
      return { ok: false, reason: `objects[${i}].type manquant` };
    }
  }
  return { ok: true, doc: input as unknown as CanvasDocument };
}

/* ------------------------------------------------------------------ *
 * Rapport de validation
 * ------------------------------------------------------------------ */

export type Severity = "error" | "warning";

export interface Violation {
  rule: string;
  severity: Severity;
  message: string;
  /** Chemin dans l'arbre, ex. "objects[3]" — pour surligner l'objet fautif. */
  path: string;
  hint?: string;
}

export interface ValidationReport {
  valid: boolean;
  errors: Violation[];
  warnings: Violation[];
  checkedObjects: number;
}

/* ------------------------------------------------------------------ *
 * Utilitaires
 * ------------------------------------------------------------------ */

const allowed = new Set<string>(ALLOWED_COLORS);

/** Normalise une couleur en hex minuscule 6 chiffres. Retourne null si non résoluble. */
export function normalizeColor(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const v = input.trim().toLowerCase();
  if (v === "" || v === "transparent" || v === "none") return null;

  if (/^#[0-9a-f]{3}$/.test(v)) {
    return `#${v[1]}${v[1]}${v[2]}${v[2]}${v[3]}${v[3]}`;
  }
  if (/^#[0-9a-f]{6}$/.test(v)) return v;
  // #rrggbbaa : on compare sur la partie RGB.
  if (/^#[0-9a-f]{8}$/.test(v)) return v.slice(0, 7);

  const rgb = v.match(/^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/);
  if (rgb) {
    const hex = (n: string) =>
      Math.max(0, Math.min(255, Math.round(Number.parseFloat(n))))
        .toString(16)
        .padStart(2, "0");
    return `#${hex(rgb[1])}${hex(rgb[2])}${hex(rgb[3])}`;
  }
  return v; // couleur nommée ou gradient : signalée comme hors-système
}

function describeColor(hex: string): string {
  const name = COLOR_NAMES[hex];
  return name ? `${hex} (${name})` : hex;
}

const familyOf = (stack: string) => stack.split(",")[0].replace(/["']/g, "").trim();

/** Surface effective d'un objet, échelle comprise. */
function areaOf(o: FabricObject): number {
  const w = (o.width ?? 0) * (o.scaleX ?? 1);
  const h = (o.height ?? 0) * (o.scaleY ?? 1);
  return Math.max(0, w) * Math.max(0, h);
}

function isImage(o: FabricObject): boolean {
  return o.type === "image" || o.type === "Image";
}

function isText(o: FabricObject): boolean {
  return /^(i-?text|text|textbox)$/i.test(o.type);
}

/** Un rectangle très fin joue le rôle de filet. */
function isRule(o: FabricObject): boolean {
  if (!/^(rect|line)$/i.test(o.type)) return false;
  const w = (o.width ?? 0) * (o.scaleX ?? 1);
  const h = (o.height ?? 0) * (o.scaleY ?? 1);
  const thin = Math.min(w, h);
  const long = Math.max(w, h);
  return thin > 0 && thin <= 6 && long >= thin * 8;
}

/* ------------------------------------------------------------------ *
 * Les règles
 *
 * Chaque règle correspond à une ligne du readme.md du design system.
 * ------------------------------------------------------------------ */

interface RuleContext {
  format: FormatId;
  canvasArea: number;
  isPoster: boolean;
  /** Vrai pour les objets imbriqués dans un groupe. */
  nested: boolean;
}

type Rule = (o: FabricObject, path: string, ctx: RuleContext) => Violation[];

/** « Ne jamais coder en dur une couleur hors tokens. » */
const ruleColors: Rule = (o, path) => {
  const out: Violation[] = [];
  const check = (raw: unknown, prop: string) => {
    if (raw == null) return;
    if (typeof raw === "object") {
      out.push({
        rule: "color/no-gradient",
        severity: "error",
        message: `Dégradé sur « ${prop} » — le système est plat, sans dégradés.`,
        path,
        hint: "Utiliser un aplat pris dans les tokens.",
      });
      return;
    }
    const hex = normalizeColor(raw);
    if (hex === null) return;
    if (!allowed.has(hex)) {
      out.push({
        rule: "color/off-system",
        severity: "error",
        message: `Couleur hors système sur « ${prop} » : ${hex}`,
        path,
        hint: `Choisir un token du design system (${ALLOWED_COLORS.length} disponibles).`,
      });
    }
  };
  check(o.fill, "fill");
  check(o.stroke, "stroke");
  return out;
};

/** « Ne jamais arrondir un coin — --radius-md vaut 0 volontairement. » */
const ruleRadius: Rule = (o, path) => {
  const r = Math.max(o.rx ?? 0, o.ry ?? 0);
  if (r > MAX_RADIUS) {
    return [
      {
        rule: "shape/no-radius",
        severity: "error",
        message: `Coin arrondi de ${r}px — le système impose ${MAX_RADIUS}px.`,
        path,
        hint: "Mettre rx et ry à 0.",
      },
    ];
  }
  return [];
};

/** « Archivo pour les titres comme pour le texte. » */
const ruleFont: Rule = (o, path) => {
  if (!isText(o) || !o.fontFamily) return [];
  const fam = familyOf(o.fontFamily);
  if (!FONT_FAMILIES.some((f) => f.toLowerCase() === fam.toLowerCase())) {
    return [
      {
        rule: "type/font-family",
        severity: "error",
        message: `Police « ${fam} » hors système.`,
        path,
        hint: `Autorisé : ${FONT_FAMILIES.join(", ")}.`,
      },
    ];
  }
  return [];
};

/** « Tout reste aligné à gauche — titres, copie, et libellés de boutons. » */
const ruleAlign: Rule = (o, path) => {
  if (!isText(o) || !o.textAlign) return [];
  if (o.textAlign !== "left") {
    return [
      {
        rule: "type/flush-left",
        severity: "error",
        message: `Texte aligné « ${o.textAlign} » — le système est entièrement fer à gauche.`,
        path,
        hint: "Passer textAlign à « left ».",
      },
    ];
  }
  return [];
};

/** « Les photographies s'impriment en noir et blanc via .grayscale. » */
const ruleGrayscale: Rule = (o, path) => {
  if (!isImage(o)) return [];
  const filters = o.filters ?? [];
  const hasGrayscale = filters.some((f) => {
    const t = String((f as { type?: string }).type ?? "").toLowerCase();
    return t === "grayscale";
  });
  if (!hasGrayscale) {
    return [
      {
        rule: "image/grayscale",
        severity: "error",
        message: "Image en couleur — les photographies s'impriment en noir et blanc.",
        path,
        hint: "Appliquer le filtre Grayscale.",
      },
    ];
  }
  return [];
};

/** « Ne pas affaiblir les filets en hairlines. » */
const ruleRuleWeight: Rule = (o, path) => {
  if (!isRule(o)) return [];
  const w = (o.width ?? 0) * (o.scaleX ?? 1);
  const h = (o.height ?? 0) * (o.scaleY ?? 1);
  const thin = Math.round(Math.min(w, h) * 10) / 10;
  if (thin > 0 && thin < RULE_WEIGHT) {
    return [
      {
        rule: "layout/rule-weight",
        severity: "error",
        message: `Filet de ${thin}px — le système impose ${RULE_WEIGHT}px.`,
        path,
        hint: "Épaissir le filet à 2px.",
      },
    ];
  }
  return [];
};

/** « Pour du texte en corps de page dans l'accent, utiliser --color-accent-700. » */
const ruleAccentText: Rule = (o, path) => {
  if (!isText(o)) return [];
  const fill = normalizeColor(o.fill);
  if (fill !== ROLES.accent) return [];
  const size = (o.fontSize ?? 0) * (o.scaleY ?? 1);
  if (size > 0 && size < ACCENT_TEXT_MIN_SIZE) {
    return [
      {
        rule: "color/accent-body-text",
        severity: "error",
        message: `Texte de ${Math.round(size)}px dans l'accent pur — contraste insuffisant (3:1).`,
        path,
        hint: `Utiliser ${describeColor(ROLES.accentDeep)} pour le texte de petite taille.`,
      },
    ];
  }
  return [];
};

/** Le grid modulaire suppose des positions sur l'échelle d'espacement. */
const ruleGrid: Rule = (o, path, ctx) => {
  // Idem : les positions internes d'un groupe ne sont pas sur la grille du canevas.
  if (ctx.nested) return [];

  const out: Violation[] = [];
  const off = (v: number | undefined, prop: string) => {
    if (v == null) return;
    const r = Math.abs(v % SPACING_BASE);
    if (r > 0.5 && r < SPACING_BASE - 0.5) {
      out.push({
        rule: "layout/grid-alignment",
        severity: "warning",
        message: `« ${prop} » à ${Math.round(v)}px, hors de l'échelle de ${SPACING_BASE}px.`,
        path,
        hint: `Caler sur un multiple de ${SPACING_BASE}.`,
      });
    }
  };
  off(o.left, "left");
  off(o.top, "top");
  return out;
};

/** Le système est plat : rien ne flotte, rien n'est décoré. */
const ruleRotation: Rule = (o, path) => {
  const a = ((o.angle ?? 0) % 360 + 360) % 360;
  const onAxis = [0, 90, 180, 270].some((t) => Math.abs(a - t) < 0.5);
  if (!onAxis) {
    return [
      {
        rule: "layout/no-rotation",
        severity: "warning",
        message: `Rotation de ${Math.round(a)}° — le système est strictement orthogonal.`,
        path,
        hint: "Rester à 0°, 90°, 180° ou 270°.",
      },
    ];
  }
  return [];
};

/**
 * Hauteur estimée d'un texte.
 *
 * Fabric ne renseigne `height` sur un Textbox qu'une fois le texte mesuré sur
 * un canevas monté ; un document sérialisé ou fabriqué à la main ne l'a pas.
 * On estime donc, généreusement — on cherche les débordements francs.
 */
function estimatedHeight(o: FabricObject): number {
  const declared = (o.height ?? 0) * (o.scaleY ?? 1);
  if (!isText(o)) return declared;

  const size = (o.fontSize ?? 16) * (o.scaleY ?? 1);
  const weight = Number(o.fontWeight ?? 400);
  const advance = size * (weight >= 800 ? 0.5 : 0.54) + size * ((o.charSpacing ?? 0) / 1000);
  const width = (o.width ?? 0) * (o.scaleX ?? 1);

  const lines = String(o.text ?? "")
    .split("\n")
    .reduce((total, paragraph) => {
      const perLine = Math.max(1, Math.floor(width / Math.max(1, advance)));
      return total + Math.max(1, Math.ceil(paragraph.length / perLine));
    }, 0);

  const estimated = Math.ceil(lines * size * (o.lineHeight ?? 1.2));
  return Math.max(declared, estimated);
}

/**
 * « L'ancrage doit être en haut à gauche. »
 *
 * Fabric 7 centre les objets sur left/top par défaut, là où le studio raisonne
 * en coin haut-gauche. Un objet centré se retrouve décalé de la moitié de sa
 * taille — le défaut le plus visible qui soit, et pourtant invisible aux règles
 * de couleur ou de typographie.
 */
const ruleOrigin: Rule = (o, path, ctx) => {
  // Fabric recentre les enfants d'un groupe à la construction : leur origine
  // est une donnée interne, pas une décision de mise en page.
  if (ctx.nested) return [];

  const ox = o.originX as string | undefined;
  const oy = o.originY as string | undefined;
  const bad: string[] = [];
  if (ox && ox !== "left") bad.push(`originX « ${ox} »`);
  if (oy && oy !== "top") bad.push(`originY « ${oy} »`);
  if (bad.length === 0) return [];
  return [
    {
      rule: "layout/origin",
      severity: "error",
      message: `Ancrage non conforme : ${bad.join(", ")} — l'objet est décalé de sa position.`,
      path,
      hint: "Ancrer en haut à gauche (originX « left », originY « top »).",
    },
  ];
};

/**
 * « Rien ne sort du cadre. »
 *
 * Un texte à moitié hors de la zone d'export est perdu à la publication.
 * La marge de tolérance absorbe l'imprécision de l'estimation typographique.
 */
const ruleBounds: Rule = (o, path, ctx) => {
  // Dans un groupe, les coordonnées sont relatives au groupe et centrées sur
  // son origine : les comparer au cadre du canevas n'a pas de sens. C'est le
  // groupe lui-même, déjà vérifié, qui doit tenir dans le cadre.
  if (ctx.nested) return [];

  const spec = FORMATS[ctx.format];
  const left = o.left ?? 0;
  const top = o.top ?? 0;
  const width = (o.width ?? 0) * (o.scaleX ?? 1);
  const height = estimatedHeight(o);

  // Un objet centré est traité par ruleOrigin ; inutile de crier deux fois.
  if ((o.originX && o.originX !== "left") || (o.originY && o.originY !== "top")) return [];

  const TOLERANCE = 8;
  const out: Violation[] = [];
  const label = isText(o)
    ? `« ${String(o.text ?? "").slice(0, 24)}… »`
    : "L'objet";

  if (left < -TOLERANCE || top < -TOLERANCE) {
    out.push({
      rule: "layout/out-of-bounds",
      severity: "error",
      message: `${label} sort du cadre en haut ou à gauche (${Math.round(left)}, ${Math.round(top)}).`,
      path,
      hint: "Ramener l'objet dans le cadre.",
    });
  }
  if (left + width > spec.width + TOLERANCE) {
    out.push({
      rule: "layout/out-of-bounds",
      severity: "error",
      message: `${label} déborde à droite (${Math.round(left + width)} > ${spec.width}).`,
      path,
      hint: "Réduire la largeur ou déplacer vers la gauche.",
    });
  }
  if (top + height > spec.height + TOLERANCE) {
    out.push({
      rule: "layout/out-of-bounds",
      severity: "error",
      message: `${label} déborde en bas (${Math.round(top + height)} > ${spec.height}).`,
      path,
      hint: "Remonter l'objet ou raccourcir le texte.",
    });
  }
  return out;
};

const OBJECT_RULES: Rule[] = [
  ruleColors,
  ruleRadius,
  ruleFont,
  ruleAlign,
  ruleGrayscale,
  ruleRuleWeight,
  ruleAccentText,
  ruleGrid,
  ruleRotation,
  ruleOrigin,
  ruleBounds,
];

/* ------------------------------------------------------------------ *
 * Validation du document
 * ------------------------------------------------------------------ */

export function validateDocument(
  input: unknown,
  format: FormatId = "post-square"
): ValidationReport {
  const parsed = parseDocument(input);
  if (!parsed.ok) {
    return {
      valid: false,
      checkedObjects: 0,
      warnings: [],
      errors: [
        {
          rule: "document/shape",
          severity: "error",
          message: `Document illisible : ${parsed.reason}`,
          path: "$",
        },
      ],
    };
  }

  const doc = parsed.doc;
  const spec = FORMATS[format];
  const canvasArea = spec.width * spec.height;

  const violations: Violation[] = [];
  let checked = 0;
  let accentArea = 0;

  // Le fond du canevas est soumis aux mêmes contrats de couleur.
  const bg = normalizeColor(doc.background);
  if (bg !== null && !allowed.has(bg)) {
    violations.push({
      rule: "color/off-system",
      severity: "error",
      message: `Fond du canevas hors système : ${bg}`,
      path: "$.background",
      hint: "Choisir un token du design system.",
    });
  }
  if (bg === ROLES.accent) accentArea += canvasArea;

  const walk = (objects: FabricObject[], prefix: string, nested: boolean) => {
    objects.forEach((o, i) => {
      const path = `${prefix}[${i}]`;
      checked += 1;

      const ctx: RuleContext = { format, canvasArea, isPoster: false, nested };
      for (const rule of OBJECT_RULES) violations.push(...rule(o, path, ctx));

      if (normalizeColor(o.fill) === ROLES.accent && !isText(o)) {
        accentArea += areaOf(o);
      }
      if (o.objects?.length) walk(o.objects, `${path}.objects`, true);
    });
  };
  walk(doc.objects, "objects", false);

  // « Utiliser l'accent avec parcimonie » — sauf l'affiche, où le rouge porte la page.
  const ratio = canvasArea > 0 ? accentArea / canvasArea : 0;
  const isPoster = ratio > 0.9;
  if (ratio > ACCENT_AREA_MAX && !isPoster) {
    violations.push({
      rule: "color/accent-restraint",
      severity: "warning",
      message: `L'accent couvre ${Math.round(ratio * 100)}% de la surface (seuil ${Math.round(
        ACCENT_AREA_MAX * 100
      )}%).`,
      path: "$",
      hint: "Réserver le rouge à l'action principale — ou aller jusqu'à l'affiche pleine page.",
    });
  }

  const errors = violations.filter((v) => v.severity === "error");
  const warnings = violations.filter((v) => v.severity === "warning");

  return { valid: errors.length === 0, errors, warnings, checkedObjects: checked };
}
