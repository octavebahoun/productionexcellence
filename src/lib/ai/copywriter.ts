"use server";

import { chat, extractJson, isConfigured } from "./deepseek";
import { TEMPLATES, templateBySlug } from "@/lib/canvas/templates";
import type { CanvasDocument, FabricObject } from "@/lib/validation/contracts";
import { validateDocument, FORMATS, type FormatId } from "@/lib/validation/contracts";

/**
 * Rédaction assistée.
 *
 * Le modèle n'écrit pas « un post » : il remplit des champs dont les longueurs
 * sont dictées par le template visé. Un titre de 90 signes dans un bloc calibré
 * pour 30 déborde du cadre et se fait refuser par le validateur — autant
 * contraindre en amont plutôt que de corriger après.
 *
 * DeepSeek ne voit pas le rendu : il travaille sur du texte structuré, ce pour
 * quoi il est bon. Toute la mise en page reste au studio.
 */

export interface CopyFields {
  kicker: string;
  title: string;
  body: string;
  tag: string;
}

export interface CopyResult {
  ok: boolean;
  fields?: CopyFields;
  /** Le document du template, champs remplacés. */
  document?: CanvasDocument;
  error?: string;
  usage?: { prompt: number; completion: number; total: number };
}

/**
 * Budget de signes par champ, dérivé du template.
 *
 * On mesure la place réellement disponible plutôt que d'inventer des limites :
 * la largeur du bloc et le corps de la police donnent le nombre de signes par
 * ligne, et deux ou trois lignes selon le rôle.
 */
function budgetFor(doc: CanvasDocument, format: FormatId): Record<keyof CopyFields, number> {
  const spec = FORMATS[format];
  const texts = doc.objects.filter((o) => /^(i-?text|text|textbox)$/i.test(o.type));

  const signsFor = (o: FabricObject | undefined, maxLines: number): number => {
    if (!o) return 60;
    const size = o.fontSize ?? 32;
    const weight = Number(o.fontWeight ?? 400);
    const advance = size * (weight >= 800 ? 0.5 : 0.54) + size * ((o.charSpacing ?? 0) / 1000);
    const width = o.width ?? spec.width;
    const perLine = Math.max(4, Math.floor(width / Math.max(1, advance)));
    return perLine * maxLines;
  };

  // Les rôles se reconnaissent à leur graisse et à leur corps, comme dans le
  // système : kicker en 600 espacé, titre en 800, corps en 400.
  const kicker = texts.find((o) => Number(o.fontWeight) === 600 && (o.charSpacing ?? 0) > 100);
  const title = texts.find((o) => Number(o.fontWeight) >= 800);
  const body = texts.find((o) => Number(o.fontWeight ?? 400) <= 400);
  const tag = texts.filter((o) => Number(o.fontWeight) === 600).at(-1);

  return {
    kicker: Math.min(48, signsFor(kicker, 1)),
    title: signsFor(title, 2),
    body: signsFor(body, 3),
    tag: Math.min(40, signsFor(tag, 1)),
  };
}

const SYSTEM = `Tu rédiges des posts pour une entreprise dont l'identité visuelle
s'appelle Modernist : ton direct, phrases courtes, aucune emphase commerciale.

Règles de ton :
- Affirmatif, jamais promotionnel. Pas de superlatifs, pas d'emoji, pas de hashtag.
- Le kicker situe (rubrique, date, numéro), il ne résume pas.
- Le titre est une phrase complète, ponctuée. Il porte l'information.
- Le corps développe en une ou deux phrases. Il ne répète pas le titre.
- Le tag est un repère court : une URL, un lieu, une mention.

Tu réponds UNIQUEMENT par un objet JSON, sans texte autour, sans bloc de code.`;

/** Remplace le texte des blocs selon leur rôle typographique. */
function injectFields(doc: CanvasDocument, fields: CopyFields): CanvasDocument {
  const texts = doc.objects
    .map((o, index) => ({ o, index }))
    .filter(({ o }) => /^(i-?text|text|textbox)$/i.test(o.type));

  const kicker = texts.find(
    ({ o }) => Number(o.fontWeight) === 600 && (o.charSpacing ?? 0) > 100
  );
  const title = texts.find(({ o }) => Number(o.fontWeight) >= 800);
  const body = texts.find(({ o }) => Number(o.fontWeight ?? 400) <= 400);
  const tag = texts.filter(({ o }) => Number(o.fontWeight) === 600).at(-1);

  const replacements = new Map<number, string>();
  if (kicker) replacements.set(kicker.index, fields.kicker);
  if (title) replacements.set(title.index, fields.title);
  if (body) replacements.set(body.index, fields.body);
  // Le tag ne doit pas écraser le kicker quand ils partagent la même graisse.
  if (tag && tag.index !== kicker?.index) replacements.set(tag.index, fields.tag);

  return {
    ...doc,
    objects: doc.objects.map((o, index) =>
      replacements.has(index) ? { ...o, text: replacements.get(index)! } : o
    ),
  };
}

export async function generateCopy(input: {
  brief: string;
  templateSlug: string;
}): Promise<CopyResult> {
  if (!isConfigured()) {
    return {
      ok: false,
      error: "DeepSeek non configuré — renseigner DEEPSEEK_API_KEY dans .env",
    };
  }

  const brief = input.brief.trim();
  if (brief.length < 3) return { ok: false, error: "Décrivez le sujet du post." };
  if (brief.length > 2000) return { ok: false, error: "Brief trop long (2000 signes max)." };

  const template = templateBySlug(input.templateSlug);
  if (!template) return { ok: false, error: `Modèle inconnu : ${input.templateSlug}` };

  const doc = template.build();
  const budget = budgetFor(doc, template.format);

  const result = await chat({
    system: SYSTEM,
    user: `Sujet : ${brief}

Modèle : « ${template.name} » (${template.section}).

Produis un JSON avec exactement ces clés, en respectant les longueurs maximales
(en signes, espaces comprises) — un dépassement fait sortir le texte du cadre :

{
  "kicker": "…",   max ${budget.kicker} signes
  "title":  "…",   max ${budget.title} signes
  "body":   "…",   max ${budget.body} signes
  "tag":    "…"    max ${budget.tag} signes
}`,
    // Enveloppe large : le raisonnement du modèle varie beaucoup d'un appel
    // à l'autre, et seuls les tokens produits sont facturés.
    maxTokens: 16000,
    temperature: 0.8,
  });

  if (!result.ok || !result.content) {
    return { ok: false, error: result.error ?? "Génération impossible", usage: result.usage };
  }

  const parsed = extractJson<Partial<CopyFields>>(result.content);
  if (!parsed) {
    return { ok: false, error: "Réponse illisible du modèle", usage: result.usage };
  }

  // Le modèle dépasse parfois le budget malgré la consigne : on tronque plutôt
  // que de refuser, en coupant sur un mot.
  const trim = (value: unknown, max: number): string => {
    const text = String(value ?? "").trim();
    if (text.length <= max) return text;
    const cut = text.slice(0, max);
    const lastSpace = cut.lastIndexOf(" ");
    return (lastSpace > max * 0.6 ? cut.slice(0, lastSpace) : cut).trimEnd();
  };

  const fields: CopyFields = {
    kicker: trim(parsed.kicker, budget.kicker),
    title: trim(parsed.title, budget.title),
    body: trim(parsed.body, budget.body),
    tag: trim(parsed.tag, budget.tag),
  };

  if (!fields.title) {
    return { ok: false, error: "Le modèle n'a pas produit de titre", usage: result.usage };
  }

  const filled = injectFields(doc, fields);

  // Le texte généré peut malgré tout déborder : on le signale sans bloquer,
  // le CM verra le rapport de conformité dans le studio.
  const report = validateDocument(filled, template.format);

  return {
    ok: true,
    fields,
    document: filled,
    usage: result.usage,
    error: report.valid ? undefined : `${report.errors.length} écart(s) de conformité à corriger`,
  };
}

/** Les modèles proposables à la rédaction : ceux qui ont des champs de texte. */
export async function copyableTemplates(): Promise<
  Array<{ slug: string; name: string; section: string }>
> {
  return TEMPLATES.filter((t) => {
    const doc = t.build();
    return doc.objects.some((o) => /^(i-?text|text|textbox)$/i.test(o.type));
  }).map((t) => ({ slug: t.slug, name: t.name, section: t.section }));
}
