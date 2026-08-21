#!/usr/bin/env node
/**
 * Dérive les contrats de marque depuis le manifest du design system.
 *
 * La sortie (src/lib/ds/tokens.generated.ts) ne doit JAMAIS être éditée à la main :
 * si l'accent change dans _ds/, on relance ce script et le validateur suit.
 *
 *   pnpm ds:sync
 */
import { readFileSync, writeFileSync, readdirSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { join, resolve } from "node:path";

/** Le design system est vendu dans ds/ — le studio est autonome.
 *  DS_PATH permet de pointer ailleurs (ex. la source, pour comparer). */
const DS_ROOT = process.env.DS_PATH
  ? resolve(process.env.DS_PATH)
  : resolve(process.cwd(), "ds");

function findManifest(root) {
  if (!existsSync(root)) {
    throw new Error(
      `Design system introuvable : ${root}\n` +
        `Le design system doit vivre dans studio/ds/. ` +
        `Pour dériver d'une autre source ponctuellement : DS_PATH=/chemin pnpm ds:sync`
    );
  }
  const direct = join(root, "_ds_manifest.json");
  if (existsSync(direct)) return { dir: root, file: direct };

  for (const entry of readdirSync(root, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const candidate = join(root, entry.name, "_ds_manifest.json");
    if (existsSync(candidate)) return { dir: join(root, entry.name), file: candidate };
  }
  throw new Error(`Aucun _ds_manifest.json sous ${root}`);
}

const { dir, file } = findManifest(DS_ROOT);
const raw = readFileSync(file, "utf8");
const manifest = JSON.parse(raw);
const tokens = manifest.tokens ?? [];

/** Empreinte du manifest : c'est elle qui rend une dérive détectable
 *  entre la copie du studio et la source dans le dépôt du site. */
const fingerprint = createHash("sha256").update(raw).digest("hex").slice(0, 16);

const byName = new Map(tokens.map((t) => [t.name, t.value]));
const val = (n) => byName.get(n);

/** Un token couleur n'est retenu que s'il résout en hex littéral.
 *  --color-divider est un color-mix() : utile en CSS, inutilisable comme
 *  valeur de remplissage sur un canvas, donc écarté des couleurs autorisées. */
const HEX = /^#[0-9a-fA-F]{3,8}$/;
const colorTokens = tokens
  .filter((t) => t.kind === "color" && HEX.test(String(t.value).trim()))
  .map((t) => ({ name: t.name, value: String(t.value).trim().toLowerCase() }));

// --color-text est classé "font" dans le manifest mais c'est bien une couleur d'encre.
const inkToken = val("--color-text");
if (inkToken && HEX.test(inkToken) && !colorTokens.some((c) => c.name === "--color-text")) {
  colorTokens.push({ name: "--color-text", value: inkToken.trim().toLowerCase() });
}

const uniqueColors = [...new Set(colorTokens.map((c) => c.value))].sort();

/** Familles de police : on ne garde que le premier nom de la pile. */
const familyOf = (stack) =>
  String(stack ?? "")
    .split(",")[0]
    .replace(/["']/g, "")
    .trim();
const fontFamilies = [
  ...new Set([familyOf(val("--font-heading")), familyOf(val("--font-body"))].filter(Boolean)),
];

const px = (v) => {
  const n = Number.parseFloat(String(v ?? ""));
  return Number.isFinite(n) ? n : null;
};
const radii = ["--radius-sm", "--radius-md", "--radius-lg"]
  .map((n) => px(val(n)))
  .filter((n) => n !== null);
const maxRadius = radii.length ? Math.max(...radii) : 0;

const spacing = ["--space-1", "--space-2", "--space-3", "--space-4", "--space-6", "--space-8"]
  .map((n) => px(val(n)))
  .filter((n) => n !== null)
  .sort((a, b) => a - b);
const spacingBase = spacing.length ? spacing[0] : 4;

const headingWeight = Number.parseInt(String(val("--font-heading-weight") ?? "800"), 10);

const accent = String(val("--color-accent") ?? "").toLowerCase();
const accentDeep = String(val("--color-accent-700") ?? "").toLowerCase();
const bg = String(val("--color-bg") ?? "").toLowerCase();
const surface = String(val("--color-surface") ?? "").toLowerCase();
const ink = String(inkToken ?? "").toLowerCase();
/** Gris sombre du ramp neutre — fond des emplacements photo. */
const neutralDeep = String(val("--color-neutral-800") ?? "").toLowerCase();

const banner = `/**
 * GÉNÉRÉ — NE PAS ÉDITER À LA MAIN.
 * Source : ${manifest.namespace ?? "design system"} (_ds_manifest.json)
 * Régénérer : pnpm ds:sync
 */`;

const out = `${banner}

/** Toutes les couleurs du système, en hex minuscule. */
export const ALLOWED_COLORS = ${JSON.stringify(uniqueColors, null, 2)} as const;

/** Correspondance hex -> nom de token, pour des messages d'erreur lisibles. */
export const COLOR_NAMES: Record<string, string> = ${JSON.stringify(
  Object.fromEntries(
    uniqueColors.map((hex) => [hex, colorTokens.filter((c) => c.value === hex).map((c) => c.name).join(" / ")])
  ),
  null,
  2
)};

export const FONT_FAMILIES = ${JSON.stringify(fontFamilies, null, 2)} as const;
export const HEADING_WEIGHT = ${headingWeight};

/** Radius maximum toléré. Modernist : 0 — aucun coin arrondi, nulle part. */
export const MAX_RADIUS = ${maxRadius};

/** Échelle d'espacement ; toute position/dimension devrait être un multiple de la base. */
export const SPACING_SCALE = ${JSON.stringify(spacing)} as const;
export const SPACING_BASE = ${spacingBase};

export const ROLES = {
  accent: "${accent}",
  accentDeep: "${accentDeep}",
  bg: "${bg}",
  surface: "${surface}",
  ink: "${ink}",
  neutralDeep: "${neutralDeep}",
} as const;

/** Épaisseur des filets — le système impose 2px, jamais de hairline. */
export const RULE_WEIGHT = 2;

/** Part maximale de la surface pouvant être couverte par l'accent (hors affiche pleine page). */
export const ACCENT_AREA_MAX = 0.35;

/** Corps de texte minimal en px sous lequel l'accent pur est interdit (contraste 3:1 seulement). */
export const ACCENT_TEXT_MIN_SIZE = 24;

export const DS_NAMESPACE = ${JSON.stringify(manifest.namespace ?? "unknown")};
export const DS_GENERATED_AT = ${JSON.stringify(new Date().toISOString())};

/** Empreinte du manifest ayant produit ce fichier.
 *  Stockée avec chaque design validé (brand_kits.fingerprint) et comparée
 *  par \`pnpm ds:check\` pour détecter une dérive avec la source. */
export const DS_FINGERPRINT = ${JSON.stringify(fingerprint)};
`;

const target = resolve(process.cwd(), "src/lib/ds/tokens.generated.ts");
writeFileSync(target, out, "utf8");

console.log(`✓ Design system  : ${dir}`);
console.log(`✓ Couleurs       : ${uniqueColors.length} (sur ${tokens.filter((t) => t.kind === "color").length} tokens)`);
console.log(`✓ Polices        : ${fontFamilies.join(", ")}`);
console.log(`✓ Radius max     : ${maxRadius}px`);
console.log(`✓ Espacement     : base ${spacingBase}px [${spacing.join(", ")}]`);
console.log(`→ ${target}`);
