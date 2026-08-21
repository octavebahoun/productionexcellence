import type { CanvasDocument, FabricObject, FormatId } from "@/lib/validation/contracts";
import { FORMATS } from "@/lib/validation/contracts";
import { ROLES } from "@/lib/ds/tokens.generated";

/**
 * Canevas de départ, transposés de la section « posts » de la page d'identité.
 *
 * Les planches sont dessinées en 400px de prévisualisation ; ici tout est
 * à l'échelle réelle (1080), d'où les tailles multipliées ~2,7×.
 *
 * Deux principes tenus ici :
 *
 * 1. Ce qui fait la mise en page dans Modernist, ce sont les structures — le
 *    split 50/50, la grille à cases séparées par des filets, le chiffre-clé
 *    en display — pas du texte posé sur un fond.
 *
 * 2. Les blocs sont empilés par un curseur vertical qui connaît la hauteur
 *    réelle de chaque texte. Poser des `top` à la main garantit les
 *    chevauchements dès qu'un titre passe sur deux lignes.
 *
 * Le CM n'est pas enfermé dedans : ce sont des points de départ, il peut tout
 * déplacer, supprimer, ajouter. C'est le validateur qui tient la marque.
 */

/** Marge de sécurité : 44px sur 400 dans les planches → 118 sur 1080, calé sur la grille de 4. */
const PAD = 120;

/**
 * Ancrage au coin haut-gauche.
 *
 * Fabric 7 centre les objets sur left/top par défaut ; tout le studio raisonne
 * en coin haut-gauche. L'origine est posée dans le document lui-même pour qu'il
 * se recharge correctement quel que soit l'état des défauts globaux de Fabric.
 */
const ORIGIN = { originX: "left", originY: "top" } as const;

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
  /** Le chiffre-clé : 220px sur 400 dans les planches. */
  number: { fontSize: 594, fontWeight: 800, charSpacing: -60, lineHeight: 0.85 },
  numberDesc: { fontSize: 70, fontWeight: 800, charSpacing: -20, lineHeight: 1 },
  body: { fontSize: 32, fontWeight: 400, charSpacing: 0, lineHeight: 1.4 },
  bodyS: { fontSize: 27, fontWeight: 400, charSpacing: 0, lineHeight: 1.45 },
  cornerTag: { fontSize: 27, fontWeight: 600, charSpacing: 200, lineHeight: 1 },
} as const;

/** Une spécification typographique — les valeurs des tokens, sans littéral figé. */
interface TextSpec {
  fontSize: number;
  fontWeight: number;
  charSpacing: number;
  lineHeight: number;
}

/**
 * Hauteur estimée d'un texte, en tenant compte du retour à la ligne.
 *
 * Fabric mesure exactement, mais seulement une fois le texte monté sur un
 * canevas. Ici on estime : la largeur moyenne d'un glyphe d'Archivo tourne
 * autour de 0,52 em pour du gras condensé, un peu plus pour du corps.
 * Estimation volontairement généreuse — mieux vaut trop d'air que des blocs
 * qui se chevauchent.
 */
function textHeight(value: string, spec: TextSpec, width: number): number {
  const perGlyph = spec.fontSize * (spec.fontWeight >= 800 ? 0.5 : 0.54);
  const tracking = spec.charSpacing / 1000; // charSpacing Fabric = millièmes d'em
  const glyphAdvance = perGlyph + spec.fontSize * tracking;

  const lines = value.split("\n").reduce((total, paragraph) => {
    const perLine = Math.max(1, Math.floor(width / Math.max(1, glyphAdvance)));
    return total + Math.max(1, Math.ceil(paragraph.length / perLine));
  }, 0);

  return Math.ceil(lines * spec.fontSize * spec.lineHeight);
}

/**
 * Curseur d'empilement vertical.
 *
 * Chaque bloc ajouté fait avancer le curseur de sa hauteur réelle plus une
 * respiration. C'est ce qui évite les textes collés les uns aux autres.
 */
class Stack {
  private y: number;
  private readonly left: number;
  private readonly width: number;
  readonly objects: FabricObject[] = [];

  constructor(left: number, top: number, width: number) {
    this.left = left;
    this.y = top;
    this.width = width;
  }

  /** Position courante, calée sur la grille de 4. */
  get cursor(): number {
    return Math.round(this.y / 4) * 4;
  }

  gap(px: number): this {
    this.y += px;
    return this;
  }

  moveTo(y: number): this {
    this.y = y;
    return this;
  }

  text(value: string, spec: TextSpec, fill: string, gapAfter = 32): this {
    this.objects.push({
      type: "textbox",
      ...ORIGIN,
      text: value,
      fontFamily: "Archivo",
      fontSize: spec.fontSize,
      fontWeight: spec.fontWeight,
      charSpacing: spec.charSpacing,
      lineHeight: spec.lineHeight,
      textAlign: "left",
      fill,
      left: this.left,
      top: this.cursor,
      width: this.width,
    });
    this.y = this.cursor + textHeight(value, spec, this.width) + gapAfter;
    return this;
  }

  rule(fill: string, gapAfter = 32): this {
    this.objects.push({
      type: "rect",
      ...ORIGIN,
      left: this.left,
      top: this.cursor,
      width: this.width,
      height: 2,
      fill,
      rx: 0,
      ry: 0,
    });
    this.y = this.cursor + 2 + gapAfter;
    return this;
  }

  add(...objects: FabricObject[]): this {
    this.objects.push(...objects);
    return this;
  }
}

function block(opts: {
  left: number;
  top: number;
  width: number;
  height: number;
  fill: string;
}): FabricObject {
  return { type: "rect", ...ORIGIN, ...opts, rx: 0, ry: 0 };
}

/** Filet — 2px, jamais moins. */
function rule(opts: {
  left: number;
  top: number;
  length: number;
  fill: string;
  vertical?: boolean;
}): FabricObject {
  return {
    type: "rect",
    ...ORIGIN,
    left: opts.left,
    top: opts.top,
    width: opts.vertical ? 2 : opts.length,
    height: opts.vertical ? opts.length : 2,
    fill: opts.fill,
    rx: 0,
    ry: 0,
  };
}

function textAt(
  value: string,
  spec: TextSpec,
  opts: { left: number; top: number; fill: string; width?: number }
): FabricObject {
  return {
    type: "textbox",
    ...ORIGIN,
    text: value,
    fontFamily: "Archivo",
    fontSize: spec.fontSize,
    fontWeight: spec.fontWeight,
    charSpacing: spec.charSpacing,
    lineHeight: spec.lineHeight,
    textAlign: "left",
    fill: opts.fill,
    left: opts.left,
    top: Math.round(opts.top / 4) * 4,
    ...(opts.width ? { width: opts.width } : {}),
  };
}

/**
 * Emplacement réservé à une photographie.
 *
 * Un objet `image` sans `src` produit un élément de dimension zéro, et Fabric
 * échoue au rendu (« drawImage : width or height of 0 »). On pose donc un bloc
 * d'encre que le CM remplace en important son image — ce qui est de toute façon
 * le geste attendu, un template ne pouvant pas deviner la photo.
 */
function photo(opts: {
  left: number;
  top: number;
  width: number;
  height: number;
}): FabricObject[] {
  return [
    { type: "rect", ...ORIGIN, ...opts, fill: ROLES.neutralDeep, rx: 0, ry: 0 },
    {
      type: "textbox",
      ...ORIGIN,
      text: "PHOTOGRAPHIE — IMPORTER UNE IMAGE",
      fontFamily: "Archivo",
      fontSize: 24,
      fontWeight: 600,
      charSpacing: 200,
      lineHeight: 1,
      textAlign: "left",
      fill: ROLES.bg,
      left: opts.left + 40,
      top: opts.top + 40,
      width: Math.max(120, opts.width - 80),
    },
  ];
}

export interface TemplateDef {
  slug: string;
  name: string;
  description: string;
  /** Section de la page d'identité dont ce canevas est tiré. */
  section: string;
  format: FormatId;
  build: () => CanvasDocument;
}

/* ------------------------------------------------------------------ *
 * Vierge
 * ------------------------------------------------------------------ */

const blank: TemplateDef = {
  slug: "blank",
  name: "Vierge",
  description: "Fond à la marque, rien d'autre.",
  section: "—",
  format: "post-square",
  build: () => ({ version: "7.0.0", background: ROLES.bg, objects: [] }),
};

/* ------------------------------------------------------------------ *
 * Post carré 1:1 — « Format principal du feed LinkedIn »
 * ------------------------------------------------------------------ */

const statementCream: TemplateDef = {
  slug: "statement-cream",
  name: "Déclaration — fond clair",
  description: "Kicker accent, titre pleine largeur, filet et corps en pied.",
  section: "Post carré 1:1",
  format: "post-square",
  build: () => {
    const { width, height } = FORMATS["post-square"];
    const inner = width - PAD * 2;
    const s = new Stack(PAD, PAD, inner);

    s.text("02 · Nouveau SaaS", TYPO.kicker, ROLES.accentDeep, 40);
    s.text("Contravo est disponible.", TYPO.titleL, ROLES.ink, 0);

    // Le pied est ancré au bas du cadre, indépendamment de la hauteur du titre.
    const foot = new Stack(PAD, height - 340, inner);
    foot.rule(ROLES.ink, 28);
    foot.text(
      "Notre second SaaS. Deux ans après le premier, on récidive.",
      TYPO.body,
      ROLES.ink,
      40
    );
    foot.rule(ROLES.ink, 28);
    foot.text("→ contravo.fr", TYPO.cornerTag, ROLES.accentDeep, 0);

    return {
      version: "7.0.0",
      background: ROLES.bg,
      objects: [...s.objects, ...foot.objects],
    };
  },
};

const statementPoster: TemplateDef = {
  slug: "statement-poster",
  name: "Affiche — accent pleine page",
  description: "Le rouge porte la page ; type display, encre claire.",
  section: "Post carré 1:1",
  format: "post-square",
  build: () => {
    const { width, height } = FORMATS["post-square"];
    const inner = width - PAD * 2;
    const s = new Stack(PAD, PAD, inner);

    s.text("02 · Nouveau SaaS", TYPO.kicker, ROLES.bg, 28);
    s.rule(ROLES.bg, 44);
    s.text("Contravo,\nenfin là.", TYPO.titleXL, ROLES.bg, 0);

    const foot = new Stack(PAD, height - 200, inner);
    foot.rule(ROLES.bg, 28);
    foot.text("24H — PARIS", TYPO.cornerTag, ROLES.bg, 0);

    return {
      version: "7.0.0",
      background: ROLES.accent,
      objects: [...s.objects, ...foot.objects],
    };
  },
};

const splitPhoto: TemplateDef = {
  slug: "split-photo",
  name: "Split — photo et texte",
  description: "Moitié photo, moitié texte, séparées par un filet vertical.",
  section: "Post carré 1:1",
  format: "post-square",
  build: () => {
    const { width, height } = FORMATS["post-square"];
    const half = width / 2;
    const pad = 64;
    const textWidth = half - pad * 2;

    const s = new Stack(half + pad, pad + 32, textWidth);
    s.text("Équipe · 13e membre", TYPO.kicker, ROLES.accentDeep, 32);
    s.text("Bienvenue\nYannick.", TYPO.titleS, ROLES.ink, 0);

    const foot = new Stack(half + pad, height - 300, textWidth);
    foot.rule(ROLES.ink, 28);
    foot.text(
      "Développeur backend — quatre ans de Go et de Kubernetes.",
      TYPO.bodyS,
      ROLES.ink,
      0
    );

    return {
      version: "7.0.0",
      background: ROLES.bg,
      objects: [
        ...photo({ left: 0, top: 0, width: half, height }),
        rule({ left: half, top: 0, length: height, fill: ROLES.ink, vertical: true }),
        ...s.objects,
        ...foot.objects,
      ],
    };
  },
};

const photoPlate: TemplateDef = {
  slug: "photo-plate",
  name: "Photo — cartouche",
  description: "Photographie noir et blanc, plaque de texte en pied.",
  section: "Post carré 1:1",
  format: "post-square",
  build: () => {
    const { width, height } = FORMATS["post-square"];
    const plateHeight = 440;
    const plateTop = height - plateHeight;
    const inner = width - PAD * 2;

    const s = new Stack(PAD, plateTop + 72, inner);
    s.rule(ROLES.accent, 28);
    s.text("Événement · 12–13 mars", TYPO.kicker, ROLES.accent, 32);
    s.text("Hackathon Epitech.", TYPO.title, ROLES.bg, 0);

    return {
      version: "7.0.0",
      background: ROLES.ink,
      objects: [
        ...photo({ left: 0, top: 0, width, height: plateTop }),
        block({ left: 0, top: plateTop, width, height: plateHeight, fill: ROLES.ink }),
        ...s.objects,
      ],
    };
  },
};

const gridFour: TemplateDef = {
  slug: "grid-four",
  name: "Grille — quatre cases",
  description: "Quatre cellules égales séparées par des filets de 2px.",
  section: "Post carré 1:1",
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
          textAt(c.k, TYPO.kicker, { left: c.x + pad, top: c.y + pad, fill: ROLES.accentDeep }),
          textAt(c.h, TYPO.cell, {
            left: c.x + pad,
            top: c.y + midY - pad - 120,
            fill: ROLES.ink,
            width: cellWidth,
          }),
        ]),
      ],
    };
  },
};

/* ------------------------------------------------------------------ *
 * Citation & Manifeste — « Slides de conviction »
 * ------------------------------------------------------------------ */

const quote: TemplateDef = {
  slug: "quote",
  name: "Citation",
  description: "Guillemet display en accent, parole pleine largeur, attribution.",
  section: "Citation & Manifeste",
  format: "post-square",
  build: () => {
    const { width, height } = FORMATS["post-square"];
    const inner = width - PAD * 2;

    const s = new Stack(PAD, PAD, inner);
    // Le guillemet ouvre la page en display, la parole suit dessous.
    s.text("“", TYPO.quoteMark, ROLES.accent, 24);
    s.text(
      "On ne livre pas plus vite parce qu'on est plus intelligents.",
      TYPO.quote,
      ROLES.ink,
      0
    );

    const foot = new Stack(PAD, height - 220, inner);
    foot.rule(ROLES.ink, 28);
    foot.text("— Fondateur · Excellence Team", TYPO.cornerTag, ROLES.accentDeep, 0);

    return {
      version: "7.0.0",
      background: ROLES.bg,
      objects: [...s.objects, ...foot.objects],
    };
  },
};

const manifesto: TemplateDef = {
  slug: "manifesto",
  name: "Manifeste — fond encre",
  description: "Conviction sur fond sombre, filet accent, signature en pied.",
  section: "Citation & Manifeste",
  format: "post-square",
  build: () => {
    const { width, height } = FORMATS["post-square"];
    const inner = width - PAD * 2;

    const s = new Stack(PAD, PAD, inner);
    s.text("Notre position", TYPO.kicker, ROLES.accent, 28);
    s.rule(ROLES.accent, 48);
    s.text("Un projet de plus\nde deux semaines\nest un projet mal\ndécoupé.", TYPO.titleS, ROLES.bg, 0);

    const foot = new Stack(PAD, height - 200, inner);
    foot.rule(ROLES.bg, 28);
    foot.text("EXCELLENCE·TEAM", TYPO.cornerTag, ROLES.bg, 0);

    return {
      version: "7.0.0",
      background: ROLES.ink,
      objects: [...s.objects, ...foot.objects],
    };
  },
};

/* ------------------------------------------------------------------ *
 * Chiffre-clé — « Statistique isolée, deux traitements »
 * ------------------------------------------------------------------ */

const statSingle: TemplateDef = {
  slug: "stat-single",
  name: "Chiffre-clé — isolé",
  description: "Un nombre en display, sa légende, rien d'autre.",
  section: "Chiffre-clé",
  format: "post-square",
  build: () => {
    const { width, height } = FORMATS["post-square"];
    const inner = width - PAD * 2;

    const s = new Stack(PAD, PAD, inner);
    s.text("Bilan 2024", TYPO.kicker, ROLES.accentDeep, 40);
    s.text("37", TYPO.number, ROLES.accent, 24);
    s.text("Projets livrés cette année.", TYPO.numberDesc, ROLES.ink, 0);

    const foot = new Stack(PAD, height - 180, inner);
    foot.rule(ROLES.ink, 28);
    foot.text("EXCELLENCE·TEAM", TYPO.cornerTag, ROLES.ink, 0);

    return {
      version: "7.0.0",
      background: ROLES.bg,
      objects: [...s.objects, ...foot.objects],
    };
  },
};

const statTriple: TemplateDef = {
  slug: "stat-triple",
  name: "Chiffre-clé — trois mesures",
  description: "Trois statistiques empilées, séparées par des filets.",
  section: "Chiffre-clé",
  format: "post-square",
  build: () => {
    const { width, height } = FORMATS["post-square"];
    const inner = width - PAD * 2;

    const rows = [
      { k: "Projets", v: "37" },
      { k: "Membres", v: "13" },
      { k: "Délai moyen", v: "9 j" },
    ];

    const objects: FabricObject[] = [
      textAt("Bilan 2024", TYPO.kicker, { left: PAD, top: PAD, fill: ROLES.accentDeep }),
    ];

    // Trois bandes égales sous l'en-tête, chacune ouverte par son filet.
    const top = PAD + 96;
    const bandHeight = Math.floor((height - top - 160) / 3 / 4) * 4;

    rows.forEach((r, i) => {
      const y = top + i * bandHeight;
      objects.push(rule({ left: PAD, top: y, length: inner, fill: ROLES.ink }));
      objects.push(
        textAt(r.k, TYPO.kicker, { left: PAD, top: y + 28, fill: ROLES.accentDeep })
      );
      objects.push(
        textAt(r.v, TYPO.titleL, {
          left: PAD,
          top: y + 76,
          fill: ROLES.ink,
          width: inner,
        })
      );
    });

    objects.push(
      rule({ left: PAD, top: top + rows.length * bandHeight, length: inner, fill: ROLES.ink })
    );

    return { version: "7.0.0", background: ROLES.bg, objects };
  },
};

/* ------------------------------------------------------------------ *
 * Article Journal — « Teaser d'article de blog »
 * ------------------------------------------------------------------ */

const journal: TemplateDef = {
  slug: "journal",
  name: "Article Journal",
  description: "Index numéroté, titre d'article, tag de rubrique.",
  section: "Article Journal",
  format: "post-square",
  build: () => {
    const { width, height } = FORMATS["post-square"];
    const inner = width - PAD * 2;

    const s = new Stack(PAD, PAD, inner);
    s.text("Journal · N° 004", TYPO.kicker, ROLES.accentDeep, 28);
    s.rule(ROLES.ink, 56);
    s.text(
      "Pourquoi on refuse les projets de plus de deux semaines.",
      TYPO.title,
      ROLES.ink,
      0
    );

    const foot = new Stack(PAD, height - 240, inner);
    foot.rule(ROLES.ink, 28);
    foot.text("Cadence", TYPO.kicker, ROLES.accentDeep, 28);
    foot.text("Lire sur excellence.team", TYPO.cornerTag, ROLES.ink, 0);

    return {
      version: "7.0.0",
      background: ROLES.bg,
      objects: [...s.objects, ...foot.objects],
    };
  },
};

/* ------------------------------------------------------------------ *
 * Carrousel — « 5 slides pour raconter le lancement »
 * ------------------------------------------------------------------ */

const carouselCover: TemplateDef = {
  slug: "carousel-cover",
  name: "Carrousel — couverture",
  description: "Slide 1 : accroche et invitation à faire défiler.",
  section: "Carrousel",
  format: "post-square",
  build: () => {
    const { width, height } = FORMATS["post-square"];
    const inner = width - PAD * 2;

    const s = new Stack(PAD, PAD, inner);
    s.text("02 · Nouveau SaaS", TYPO.kicker, ROLES.bg, 28);
    s.rule(ROLES.bg, 48);
    s.text("Contravo,\nle pitch.", TYPO.titleXL, ROLES.bg, 0);

    const foot = new Stack(PAD, height - 240, inner);
    foot.rule(ROLES.bg, 28);
    foot.text("Notre second SaaS. Le pitch en 5 slides →", TYPO.body, ROLES.bg, 0);

    return {
      version: "7.0.0",
      background: ROLES.accent,
      objects: [...s.objects, ...foot.objects],
    };
  },
};

const carouselStep: TemplateDef = {
  slug: "carousel-step",
  name: "Carrousel — étape",
  description: "Slide intermédiaire : numéro, intitulé, développement.",
  section: "Carrousel",
  format: "post-square",
  build: () => {
    const { width, height } = FORMATS["post-square"];
    const inner = width - PAD * 2;

    const s = new Stack(PAD, PAD, inner);
    s.text("01 / 05", TYPO.kicker, ROLES.accentDeep, 28);
    s.rule(ROLES.ink, 48);
    s.text("Le problème", TYPO.titleL, ROLES.ink, 40);
    s.text(
      "Les équipes juridiques passent 40 % de leur temps à copier-coller des clauses d'un contrat à l'autre.",
      TYPO.body,
      ROLES.ink,
      0
    );

    const foot = new Stack(PAD, height - 180, inner);
    foot.rule(ROLES.ink, 28);
    foot.text("EXCELLENCE·TEAM", TYPO.cornerTag, ROLES.ink, 0);

    return {
      version: "7.0.0",
      background: ROLES.bg,
      objects: [...s.objects, ...foot.objects],
    };
  },
};

const carouselCta: TemplateDef = {
  slug: "carousel-cta",
  name: "Carrousel — appel à l'action",
  description: "Slide de fin : invitation et conditions.",
  section: "Carrousel",
  format: "post-square",
  build: () => {
    const { width, height } = FORMATS["post-square"];
    const inner = width - PAD * 2;

    const s = new Stack(PAD, PAD, inner);
    s.text("05 / 05", TYPO.kicker, ROLES.bg, 28);
    s.rule(ROLES.bg, 48);
    s.text("Essayez\nContravo.", TYPO.titleXL, ROLES.bg, 0);

    const foot = new Stack(PAD, height - 260, inner);
    foot.rule(ROLES.bg, 28);
    foot.text("14 jours gratuits, sans carte. Setup en 5 minutes.", TYPO.body, ROLES.bg, 32);
    foot.text("→ contravo.fr", TYPO.cornerTag, ROLES.bg, 0);

    return {
      version: "7.0.0",
      background: ROLES.accent,
      objects: [...s.objects, ...foot.objects],
    };
  },
};

/* ------------------------------------------------------------------ *
 * Portrait 4:5 — « Format qui maximise la place feed »
 * ------------------------------------------------------------------ */

const portraitStory: TemplateDef = {
  slug: "portrait-story",
  name: "Portrait — annonce",
  description: "Format 4:5, titre puis paragraphe sous filet.",
  section: "Portrait 4:5",
  format: "post-portrait",
  build: () => {
    const { width, height } = FORMATS["post-portrait"];
    const inner = width - PAD * 2;

    const s = new Stack(PAD, PAD, inner);
    s.text("+1 · Équipe · 13e membre", TYPO.kicker, ROLES.accentDeep, 28);
    s.rule(ROLES.ink, 48);
    s.text("Bienvenue\nYannick.", TYPO.titleL, ROLES.ink, 48);
    s.text(
      "Développeur backend — a passé quatre ans sur du Go et du Kubernetes.",
      TYPO.body,
      ROLES.ink,
      0
    );

    const foot = new Stack(PAD, height - 180, inner);
    foot.rule(ROLES.ink, 28);
    foot.text("EXCELLENCE·TEAM", TYPO.cornerTag, ROLES.ink, 0);

    return {
      version: "7.0.0",
      background: ROLES.bg,
      objects: [...s.objects, ...foot.objects],
    };
  },
};

const portraitPhoto: TemplateDef = {
  slug: "portrait-photo",
  name: "Portrait — photo et texte",
  description: "4:5, photographie haute et cartouche de pied.",
  section: "Portrait 4:5",
  format: "post-portrait",
  build: () => {
    const { width, height } = FORMATS["post-portrait"];
    const inner = width - PAD * 2;
    // 1350 n'est pas un multiple de 4 : on cale la plaque plutôt que de la dériver.
    const plateTop = Math.round((height - 480) / 4) * 4;
    const plateHeight = height - plateTop;

    const s = new Stack(PAD, plateTop + 80, inner);
    s.rule(ROLES.accent, 28);
    s.text("Terrain · Mars", TYPO.kicker, ROLES.accent, 32);
    s.text("Trois jours\nchez le client.", TYPO.titleS, ROLES.bg, 0);

    return {
      version: "7.0.0",
      background: ROLES.ink,
      objects: [
        ...photo({ left: 0, top: 0, width, height: plateTop }),
        block({ left: 0, top: plateTop, width, height: plateHeight, fill: ROLES.ink }),
        ...s.objects,
      ],
    };
  },
};

/* ------------------------------------------------------------------ *
 * Story 9:16 et bannière
 * ------------------------------------------------------------------ */

const story: TemplateDef = {
  slug: "story",
  name: "Story — photo pleine hauteur",
  description: "9:16, photographie plein cadre et cartouche bas.",
  section: "Story",
  format: "story",
  build: () => {
    const { width, height } = FORMATS["story"];
    const inner = width - PAD * 2;
    const plateHeight = 680;
    const plateTop = height - plateHeight;

    const s = new Stack(PAD, plateTop + 120, inner);
    s.rule(ROLES.accent, 28);
    s.text("En coulisses", TYPO.kicker, ROLES.accent, 32);
    s.text("Trois jours\nde terrain.", TYPO.titleL, ROLES.bg, 0);

    return {
      version: "7.0.0",
      background: ROLES.ink,
      objects: [
        ...photo({ left: 0, top: 0, width, height: plateTop }),
        block({ left: 0, top: plateTop, width, height: plateHeight, fill: ROLES.ink }),
        ...s.objects,
      ],
    };
  },
};

const bannerLinkedin: TemplateDef = {
  slug: "banner-linkedin",
  name: "Bannière LinkedIn",
  description: "1128 × 191 — kicker et titre sur une ligne, filet de pied.",
  section: "Bannière",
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
          ...ORIGIN,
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
          // Sans largeur, le retour à la ligne est indéfini : le texte
          // s'empile caractère par caractère au lieu de tenir sur une ligne.
          width: inner,
        },
        {
          type: "textbox",
          ...ORIGIN,
          text: "On construit des produits qui durent.",
          fontFamily: "Archivo",
          fontSize: 40,
          fontWeight: 800,
          charSpacing: -25,
          lineHeight: 1,
          textAlign: "left",
          fill: ROLES.ink,
          left: pad,
          top: pad + 32,
          width: inner,
        },
        // 191 n'est pas divisible par 4 (contrainte LinkedIn) : on cale le filet
        // sur la grille plutôt que de le dériver de la hauteur.
        rule({ left: pad, top: 164, length: inner, fill: ROLES.ink }),
      ],
    };
  },
};

const avatar: TemplateDef = {
  slug: "avatar",
  name: "Avatar — monogramme",
  description: "400 × 400 — monogramme sur aplat accent.",
  section: "Avatar",
  format: "avatar",
  build: () => {
    const { width, height } = FORMATS["avatar"];
    return {
      version: "7.0.0",
      background: ROLES.accent,
      objects: [
        textAt("E·T", { ...TYPO.titleL, fontSize: 140 }, {
          left: 48,
          top: 120,
          fill: ROLES.bg,
          width: width - 96,
        }),
        rule({ left: 48, top: height - 72, length: width - 96, fill: ROLES.bg }),
      ],
    };
  },
};

export const TEMPLATES: TemplateDef[] = [
  blank,
  // Post carré 1:1
  statementCream,
  statementPoster,
  splitPhoto,
  photoPlate,
  gridFour,
  // Citation & Manifeste
  quote,
  manifesto,
  // Chiffre-clé
  statSingle,
  statTriple,
  // Article Journal
  journal,
  // Carrousel
  carouselCover,
  carouselStep,
  carouselCta,
  // Portrait 4:5
  portraitStory,
  portraitPhoto,
  // Story, bannière, avatar
  story,
  bannerLinkedin,
  avatar,
];

export function templateBySlug(slug: string): TemplateDef | undefined {
  return TEMPLATES.find((t) => t.slug === slug);
}

/** Les templates groupés par section de la page d'identité. */
export function templatesBySection(): Array<{ section: string; items: TemplateDef[] }> {
  const order: string[] = [];
  const map = new Map<string, TemplateDef[]>();
  for (const t of TEMPLATES) {
    if (!map.has(t.section)) {
      map.set(t.section, []);
      order.push(t.section);
    }
    map.get(t.section)!.push(t);
  }
  return order.map((section) => ({ section, items: map.get(section)! }));
}

/** Un canevas vide au format demandé, pour tout format non couvert par un template. */
export function blankFor(_format: FormatId): CanvasDocument {
  return { version: "7.0.0", background: ROLES.bg, objects: [] };
}
