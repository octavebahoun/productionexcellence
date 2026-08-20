import type { CanvasDocument, FabricObject, FormatId } from "@/lib/validation/contracts";
import { FORMATS } from "@/lib/validation/contracts";
import { ROLES } from "@/lib/ds/tokens.generated";

/**
 * Canevas de départ, transposés des planches posts.html et bannières.html.
 *
 * Les planches sont dessinées en 400px de prévisualisation ; ici tout est
 * à l'échelle réelle (1080), d'où les tailles multipliées ~2,7×.
 *
 * Ce qui fait la mise en page dans Modernist, ce sont les structures — le
 * split 50/50, la grille à quatre cases séparées par des filets, le bloc de
 * citation — pas seulement du texte posé sur un fond. Les templates les
 * reproduisent.
 *
 * Le CM n'est pas enfermé dedans : ce sont des points de départ, il peut tout
 * déplacer, supprimer, ajouter. C'est le validateur qui tient la marque.
 */

/** Marge de sécurité : 44px sur 400 dans les planches → 118 sur 1080, calé sur la grille de 4. */
const PAD = 120;

/** La grammaire typographique lue dans posts.html, remise à l'échelle 1080. */
export const TYPO = {
  kicker: { fontSize: 30, fontWeight: 600, charSpacing: 240, lineHeight: 1 },
  titleXL: { fontSize: 150, fontWeight: 800, charSpacing: -35, lineHeight: 0.95 },
  titleL: { fontSize: 104, fontWeight: 800, charSpacing: -25, lineHeight: 0.95 },
  title: { fontSize: 92, fontWeight: 800, charSpacing: -25, lineHeight: 1 },
  titleS: { fontSize: 70, fontWeight: 800, charSpacing: -25, lineHeight: 0.95 },
  cell: { fontSize: 62, fontWeight: 800, charSpacing: -25, lineHeight: 0.95 },
  quote: { fontSize: 86, fontWeight: 800, charSpacing: -20, lineHeight: 1.1 },
  quoteMark: { fontSize: 320, fontWeight: 800, charSpacing: -40, lineHeight: 0.7 },
  body: { fontSize: 32, fontWeight: 400, charSpacing: 0, lineHeight: 1.4 },
  cornerTag: { fontSize: 27, fontWeight: 600, charSpacing: 200, lineHeight: 1 },
} as const;

type TextSpec = (typeof TYPO)[keyof typeof TYPO];

function text(
  value: string,
  spec: TextSpec,
  opts: { left: number; top: number; fill: string; width?: number }
): FabricObject {
  return {
    type: "textbox",
    text: value,
    fontFamily: "Archivo",
    fontSize: spec.fontSize,
    fontWeight: spec.fontWeight,
    charSpacing: spec.charSpacing,
    lineHeight: spec.lineHeight,
    textAlign: "left",
    fill: opts.fill,
    left: opts.left,
    top: opts.top,
    ...(opts.width ? { width: opts.width } : {}),
  };
}

function block(opts: {
  left: number;
  top: number;
  width: number;
  height: number;
  fill: string;
}): FabricObject {
  return { type: "rect", ...opts, rx: 0, ry: 0 };
}

/** Filet — 2px, jamais moins. Horizontal par défaut, vertical si `vertical`. */
function rule(opts: {
  left: number;
  top: number;
  length: number;
  fill: string;
  vertical?: boolean;
}): FabricObject {
  return {
    type: "rect",
    left: opts.left,
    top: opts.top,
    width: opts.vertical ? 2 : opts.length,
    height: opts.vertical ? opts.length : 2,
    fill: opts.fill,
    rx: 0,
    ry: 0,
  };
}

function photo(opts: {
  left: number;
  top: number;
  width: number;
  height: number;
}): FabricObject {
  return {
    type: "image",
    src: "",
    ...opts,
    // Le système imprime les photographies en noir et blanc.
    filters: [{ type: "Grayscale" }],
  };
}

export interface TemplateDef {
  slug: string;
  name: string;
  description: string;
  format: FormatId;
  build: () => CanvasDocument;
}

/* ------------------------------------------------------------------ *
 * Les templates
 * ------------------------------------------------------------------ */

/** Canevas vierge — le CM part de zéro, à la marque quand même. */
const blank: TemplateDef = {
  slug: "blank",
  name: "Vierge",
  description: "Fond à la marque, rien d'autre.",
  format: "post-square",
  build: () => ({ version: "7.0.0", background: ROLES.bg, objects: [] }),
};

/**
 * Le « big statement » : kicker en accent, titre plein, filet et corps en bas.
 * La structure vient de la répartition haut/bas, pas d'un empilement au centre.
 */
const statementCream: TemplateDef = {
  slug: "statement-cream",
  name: "Déclaration — fond clair",
  description: "Kicker accent, titre pleine largeur, filet et corps en pied.",
  format: "post-square",
  build: () => {
    const { width, height } = FORMATS["post-square"];
    const inner = width - PAD * 2;
    return {
      version: "7.0.0",
      background: ROLES.bg,
      objects: [
        text("02 · Nouveau SaaS", TYPO.kicker, { left: PAD, top: PAD, fill: ROLES.accentDeep }),
        text("Contravo est disponible.", TYPO.titleL, {
          left: PAD,
          top: PAD + 68,
          fill: ROLES.ink,
          width: inner,
        }),
        rule({ left: PAD, top: height - 320, length: inner, fill: ROLES.ink }),
        text(
          "Notre second SaaS. Deux ans après le premier, on récidive.",
          TYPO.body,
          { left: PAD, top: height - 288, fill: ROLES.ink, width: inner }
        ),
        rule({ left: PAD, top: height - 168, length: inner, fill: ROLES.ink }),
        text("→ contravo.fr", TYPO.cornerTag, {
          left: PAD,
          top: height - 140,
          fill: ROLES.accentDeep,
        }),
      ],
    };
  },
};

/** L'affiche rouge — le readme l'autorise : « le rouge porte la page ». */
const statementPoster: TemplateDef = {
  slug: "statement-poster",
  name: "Affiche — accent pleine page",
  description: "Le rouge couvre la page ; type display, encre claire.",
  format: "post-square",
  build: () => {
    const { width, height } = FORMATS["post-square"];
    const inner = width - PAD * 2;
    return {
      version: "7.0.0",
      background: ROLES.accent,
      objects: [
        text("02 · Nouveau SaaS", TYPO.kicker, { left: PAD, top: PAD, fill: ROLES.bg }),
        rule({ left: PAD, top: PAD + 60, length: inner, fill: ROLES.bg }),
        text("Contravo,\nenfin là.", TYPO.titleXL, {
          left: PAD,
          top: PAD + 108,
          fill: ROLES.bg,
          width: inner,
        }),
        rule({ left: PAD, top: height - 200, length: inner, fill: ROLES.bg }),
        text("24H — PARIS", TYPO.cornerTag, { left: PAD, top: height - 172, fill: ROLES.bg }),
      ],
    };
  },
};

/**
 * Split 50/50 — photo à gauche, texte à droite, filet vertical entre les deux.
 * C'est la mise en page la plus structurée des planches.
 */
const splitPhoto: TemplateDef = {
  slug: "split-photo",
  name: "Split — photo et texte",
  description: "Moitié photo, moitié texte, séparées par un filet vertical.",
  format: "post-square",
  build: () => {
    const { width, height } = FORMATS["post-square"];
    const half = width / 2;
    const pad = 64;
    const textWidth = half - pad * 2;
    return {
      version: "7.0.0",
      background: ROLES.bg,
      objects: [
        photo({ left: 0, top: 0, width: half, height }),
        rule({ left: half, top: 0, length: height, fill: ROLES.ink, vertical: true }),
        text("Équipe · 13e membre", TYPO.kicker, {
          left: half + pad,
          top: pad + 32,
          fill: ROLES.accentDeep,
        }),
        text("Bienvenue\nYannick.", TYPO.titleS, {
          left: half + pad,
          top: pad + 92,
          fill: ROLES.ink,
          width: textWidth,
        }),
        rule({ left: half + pad, top: height - 300, length: textWidth, fill: ROLES.ink }),
        text(
          "Développeur backend — quatre ans de Go et de Kubernetes.",
          TYPO.body,
          { left: half + pad, top: height - 268, fill: ROLES.ink, width: textWidth }
        ),
      ],
    };
  },
};

/**
 * Photo pleine page avec cartouche de texte en pied.
 * Le cartouche est un bloc d'encre plein, pas un voile.
 */
const photoPlate: TemplateDef = {
  slug: "photo-plate",
  name: "Photo — cartouche",
  description: "Photographie noir et blanc, plaque de texte en pied.",
  format: "post-square",
  build: () => {
    const { width, height } = FORMATS["post-square"];
    const plateHeight = 420;
    const plateTop = height - plateHeight;
    const inner = width - PAD * 2;
    return {
      version: "7.0.0",
      background: ROLES.ink,
      objects: [
        photo({ left: 0, top: 0, width, height: plateTop }),
        block({ left: 0, top: plateTop, width, height: plateHeight, fill: ROLES.ink }),
        rule({ left: PAD, top: plateTop + 80, length: inner, fill: ROLES.accent }),
        text("Événement · 12–13 mars", TYPO.kicker, {
          left: PAD,
          top: plateTop + 112,
          fill: ROLES.accent,
        }),
        text("Hackathon Epitech.", TYPO.title, {
          left: PAD,
          top: plateTop + 172,
          fill: ROLES.bg,
          width: inner,
        }),
      ],
    };
  },
};

/**
 * Grille à quatre cases, filets internes visibles.
 * « Laisser le grid se voir » — c'est littéralement l'instruction du readme.
 */
const gridFour: TemplateDef = {
  slug: "grid-four",
  name: "Grille — quatre cases",
  description: "Quatre cellules égales séparées par des filets de 2px.",
  format: "post-square",
  build: () => {
    const { width, height } = FORMATS["post-square"];
    const half = width / 2;
    const midY = height / 2;
    const pad = 56;
    const cellWidth = half - pad * 2;

    const cells = [
      { k: "01", h: "Cadrage", x: 0, y: 0 },
      { k: "02", h: "Maquette", x: half, y: 0 },
      { k: "03", h: "Build", x: 0, y: midY },
      { k: "04", h: "Mise en ligne", x: half, y: midY },
    ];

    return {
      version: "7.0.0",
      background: ROLES.bg,
      objects: [
        // Les filets de la grille, visibles — ils portent la mise en page.
        rule({ left: half, top: 0, length: height, fill: ROLES.ink, vertical: true }),
        rule({ left: 0, top: midY, length: width, fill: ROLES.ink }),
        ...cells.flatMap((c) => [
          text(c.k, TYPO.kicker, {
            left: c.x + pad,
            top: c.y + pad,
            fill: ROLES.accentDeep,
          }),
          text(c.h, TYPO.cell, {
            left: c.x + pad,
            top: c.y + midY - pad - 140,
            fill: ROLES.ink,
            width: cellWidth,
          }),
        ]),
      ],
    };
  },
};

/** Citation — le guillemet géant en accent, la parole en display, l'attribution en pied. */
const quote: TemplateDef = {
  slug: "quote",
  name: "Citation",
  description: "Guillemet display en accent, parole pleine largeur, attribution.",
  format: "post-square",
  build: () => {
    const { width, height } = FORMATS["post-square"];
    const inner = width - PAD * 2;
    return {
      version: "7.0.0",
      background: ROLES.bg,
      objects: [
        text("“", TYPO.quoteMark, { left: PAD, top: PAD - 40, fill: ROLES.accent }),
        text(
          "On ne livre pas plus vite parce qu'on est plus intelligents.",
          TYPO.quote,
          { left: PAD, top: PAD + 240, fill: ROLES.ink, width: inner }
        ),
        rule({ left: PAD, top: height - 220, length: inner, fill: ROLES.ink }),
        text("— Fondateur · Excellence Team", TYPO.cornerTag, {
          left: PAD,
          top: height - 188,
          fill: ROLES.accentDeep,
        }),
      ],
    };
  },
};

/** Portrait 4:5 — plus de hauteur, donc un corps de texte développé. */
const portraitStory: TemplateDef = {
  slug: "portrait-story",
  name: "Portrait — annonce",
  description: "Format 4:5, titre puis paragraphe sous filet.",
  format: "post-portrait",
  build: () => {
    const { width, height } = FORMATS["post-portrait"];
    const inner = width - PAD * 2;
    return {
      version: "7.0.0",
      background: ROLES.bg,
      objects: [
        text("+1 · Équipe · 13e membre", TYPO.kicker, {
          left: PAD,
          top: PAD,
          fill: ROLES.accentDeep,
        }),
        rule({ left: PAD, top: PAD + 60, length: inner, fill: ROLES.ink }),
        text("Bienvenue\nYannick.", TYPO.titleL, {
          left: PAD,
          top: PAD + 108,
          fill: ROLES.ink,
          width: inner,
        }),
        text(
          "Développeur backend — a passé quatre ans sur du Go et du Kubernetes.",
          TYPO.body,
          { left: PAD, top: PAD + 380, fill: ROLES.ink, width: inner }
        ),
        // Calé sur la grille, pas dérivé de la hauteur : 1350-120-60 tomberait à 1170.
        rule({ left: PAD, top: 1168, length: inner, fill: ROLES.ink }),
      ],
    };
  },
};

/** Story 9:16 — le format vertical du mobile, texte concentré en bas. */
const story: TemplateDef = {
  slug: "story",
  name: "Story — photo pleine hauteur",
  description: "9:16, photographie plein cadre et cartouche bas.",
  format: "story",
  build: () => {
    const { width, height } = FORMATS["story"];
    const plateHeight = 640;
    const plateTop = height - plateHeight;
    const inner = width - PAD * 2;
    return {
      version: "7.0.0",
      background: ROLES.ink,
      objects: [
        photo({ left: 0, top: 0, width, height: plateTop }),
        block({ left: 0, top: plateTop, width, height: plateHeight, fill: ROLES.ink }),
        rule({ left: PAD, top: plateTop + 120, length: inner, fill: ROLES.accent }),
        text("En coulisses", TYPO.kicker, {
          left: PAD,
          top: plateTop + 152,
          fill: ROLES.accent,
        }),
        text("Trois jours\nde terrain.", TYPO.titleL, {
          left: PAD,
          top: plateTop + 212,
          fill: ROLES.bg,
          width: inner,
        }),
      ],
    };
  },
};

/** Bannière LinkedIn : très large et courte, la grammaire tient sur une ligne. */
const bannerLinkedin: TemplateDef = {
  slug: "banner-linkedin",
  name: "Bannière LinkedIn",
  description: "1128 × 191 — kicker et titre sur une ligne, filet de pied.",
  format: "banner-linkedin",
  build: () => {
    const { width } = FORMATS["banner-linkedin"];
    const pad = 48;
    const inner = width - pad * 2;
    return {
      version: "7.0.0",
      background: ROLES.bg,
      objects: [
        {
          type: "textbox",
          text: "Studio · Identité",
          fontFamily: "Archivo",
          fontSize: 14,
          fontWeight: 600,
          charSpacing: 240,
          lineHeight: 1,
          textAlign: "left",
          fill: ROLES.accentDeep,
          left: pad,
          top: pad,
        },
        {
          type: "textbox",
          text: "On construit des produits qui durent.",
          fontFamily: "Archivo",
          fontSize: 40,
          fontWeight: 800,
          charSpacing: -25,
          lineHeight: 1,
          textAlign: "left",
          fill: ROLES.ink,
          left: pad,
          top: pad + 28,
          width: inner,
        },
        // 191 n'est pas divisible par 4 (contrainte LinkedIn) : on cale le filet
        // sur la grille plutôt que de le dériver de la hauteur.
        rule({ left: pad, top: 164, length: inner, fill: ROLES.ink }),
      ],
    };
  },
};

export const TEMPLATES: TemplateDef[] = [
  blank,
  statementCream,
  statementPoster,
  splitPhoto,
  photoPlate,
  gridFour,
  quote,
  portraitStory,
  story,
  bannerLinkedin,
];

export function templateBySlug(slug: string): TemplateDef | undefined {
  return TEMPLATES.find((t) => t.slug === slug);
}

/** Un canevas vide au format demandé, pour tout format non couvert par un template. */
export function blankFor(_format: FormatId): CanvasDocument {
  return { version: "7.0.0", background: ROLES.bg, objects: [] };
}
