/**
 * GÉNÉRÉ — NE PAS ÉDITER À LA MAIN.
 * Source : Modernist_modern (_ds_manifest.json)
 * Régénérer : pnpm ds:sync
 */

/** Toutes les couleurs du système, en hex minuscule. */
export const ALLOWED_COLORS = [
  "#201e1d",
  "#2d2b2b",
  "#444141",
  "#471d16",
  "#4d170e",
  "#605d5d",
  "#71261b",
  "#7c1405",
  "#7d7979",
  "#9b9797",
  "#9e3526",
  "#ae1800",
  "#bab6b6",
  "#c94b39",
  "#d7d3d3",
  "#dd2b0f",
  "#e15b47",
  "#eae7e7",
  "#eae9e9",
  "#ec3013",
  "#ef6853",
  "#f3f2f2",
  "#f8f4f4",
  "#ff563c",
  "#ff9783",
  "#ff9784",
  "#ffc4b8",
  "#ffc4b9",
  "#ffe0d9",
  "#ffe0da",
  "#fff2ef"
] as const;

/** Correspondance hex -> nom de token, pour des messages d'erreur lisibles. */
export const COLOR_NAMES: Record<string, string> = {
  "#201e1d": "--color-text",
  "#2d2b2b": "--color-neutral-900",
  "#444141": "--color-neutral-800",
  "#471d16": "--color-accent-2-900",
  "#4d170e": "--color-accent-900",
  "#605d5d": "--color-neutral-700",
  "#71261b": "--color-accent-2-800",
  "#7c1405": "--color-accent-800",
  "#7d7979": "--color-neutral-600",
  "#9b9797": "--color-neutral-500",
  "#9e3526": "--color-accent-2-700",
  "#ae1800": "--color-accent-700",
  "#bab6b6": "--color-neutral-400",
  "#c94b39": "--color-accent-2-600",
  "#d7d3d3": "--color-neutral-300",
  "#dd2b0f": "--color-accent-600",
  "#e15b47": "--color-accent-2",
  "#eae7e7": "--color-neutral-200",
  "#eae9e9": "--color-surface",
  "#ec3013": "--color-accent",
  "#ef6853": "--color-accent-2-500",
  "#f3f2f2": "--color-bg",
  "#f8f4f4": "--color-neutral-100",
  "#ff563c": "--color-accent-500",
  "#ff9783": "--color-accent-400",
  "#ff9784": "--color-accent-2-400",
  "#ffc4b8": "--color-accent-300",
  "#ffc4b9": "--color-accent-2-300",
  "#ffe0d9": "--color-accent-200",
  "#ffe0da": "--color-accent-2-200",
  "#fff2ef": "--color-accent-100 / --color-accent-2-100"
};

export const FONT_FAMILIES = [
  "Archivo"
] as const;
export const HEADING_WEIGHT = 800;

/** Radius maximum toléré. Modernist : 0 — aucun coin arrondi, nulle part. */
export const MAX_RADIUS = 0;

/** Échelle d'espacement ; toute position/dimension devrait être un multiple de la base. */
export const SPACING_SCALE = [4,8,12,16,24,32] as const;
export const SPACING_BASE = 4;

export const ROLES = {
  accent: "#ec3013",
  accentDeep: "#ae1800",
  bg: "#f3f2f2",
  surface: "#eae9e9",
  ink: "#201e1d",
  neutralDeep: "#444141",
} as const;

/** Épaisseur des filets — le système impose 2px, jamais de hairline. */
export const RULE_WEIGHT = 2;

/** Part maximale de la surface pouvant être couverte par l'accent (hors affiche pleine page). */
export const ACCENT_AREA_MAX = 0.35;

/** Corps de texte minimal en px sous lequel l'accent pur est interdit (contraste 3:1 seulement). */
export const ACCENT_TEXT_MIN_SIZE = 24;

export const DS_NAMESPACE = "Modernist_modern";
export const DS_GENERATED_AT = "2026-08-20T22:30:00.737Z";

/** Empreinte du manifest ayant produit ce fichier.
 *  Stockée avec chaque design validé (brand_kits.fingerprint) et comparée
 *  par `pnpm ds:check` pour détecter une dérive avec la source. */
export const DS_FINGERPRINT = "5a5662c539da3adb";
