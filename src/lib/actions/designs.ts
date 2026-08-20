"use server";

import { eq, desc, sql } from "drizzle-orm";
import { db, designs, designVersions, validations, brandKits } from "@/lib/db";
import {
  validateDocument,
  parseDocument,
  FORMATS,
  type CanvasDocument,
  type FormatId,
  type ValidationReport,
} from "@/lib/validation/contracts";
import { DS_FINGERPRINT, DS_NAMESPACE } from "@/lib/ds/tokens.generated";

/**
 * Écriture des designs.
 *
 * Le CM est libre dans le canevas ; c'est ici que la marque est opposable.
 * La validation côté client est un confort d'édition — elle tourne dans un
 * navigateur qu'on ne contrôle pas. La validation qui *engage* est celle-ci,
 * refaite côté serveur sur le document reçu.
 */

export interface SaveResult {
  ok: boolean;
  id?: string;
  report: ValidationReport;
  error?: string;
}

/** Enregistre le kit de marque courant si son empreinte est inconnue. */
async function currentBrandKitId(): Promise<string | null> {
  try {
    const d = db();
    const existing = await d
      .select({ id: brandKits.id })
      .from(brandKits)
      .where(eq(brandKits.fingerprint, DS_FINGERPRINT))
      .limit(1);
    if (existing[0]) return existing[0].id;

    const tokens = await import("@/lib/ds/tokens.generated");
    const inserted = await d
      .insert(brandKits)
      .values({
        namespace: DS_NAMESPACE,
        fingerprint: DS_FINGERPRINT,
        tokens: {
          colors: tokens.ALLOWED_COLORS,
          fonts: tokens.FONT_FAMILIES,
          maxRadius: tokens.MAX_RADIUS,
          spacing: tokens.SPACING_SCALE,
          roles: tokens.ROLES,
        },
      })
      .returning({ id: brandKits.id });
    return inserted[0]?.id ?? null;
  } catch {
    // Le kit de marque est une traçabilité, pas une condition d'enregistrement.
    return null;
  }
}

/**
 * Enregistre un brouillon. Un document non conforme est accepté ici —
 * le CM doit pouvoir sauvegarder un travail en cours.
 */
export async function saveDraft(input: {
  id?: string;
  title: string;
  format: FormatId;
  document: unknown;
}): Promise<SaveResult> {
  const parsed = parseDocument(input.document);
  if (!parsed.ok) {
    return {
      ok: false,
      error: `Document illisible : ${parsed.reason}`,
      report: { valid: false, errors: [], warnings: [], checkedObjects: 0 },
    };
  }
  if (!FORMATS[input.format]) {
    return {
      ok: false,
      error: `Format inconnu : ${input.format}`,
      report: { valid: false, errors: [], warnings: [], checkedObjects: 0 },
    };
  }

  const doc = parsed.doc;
  const report = validateDocument(doc, input.format);

  try {
    const d = db();
    const brandKitId = await currentBrandKitId();

    if (input.id) {
      await d
        .update(designs)
        .set({
          title: input.title,
          format: input.format,
          document: doc,
          status: report.valid ? "valid" : "draft",
          brandKitId,
          updatedAt: new Date(),
        })
        .where(eq(designs.id, input.id));

      await appendVersion(input.id, doc);
      await recordValidation(input.id, report);
      return { ok: true, id: input.id, report };
    }

    const inserted = await d
      .insert(designs)
      .values({
        title: input.title,
        format: input.format,
        document: doc,
        status: report.valid ? "valid" : "draft",
        brandKitId,
      })
      .returning({ id: designs.id });

    const id = inserted[0]?.id;
    if (!id) return { ok: false, error: "Enregistrement sans identifiant", report };

    await appendVersion(id, doc);
    await recordValidation(id, report);
    return { ok: true, id, report };
  } catch (e) {
    return {
      ok: false,
      error: e instanceof Error ? e.message : "Erreur d'enregistrement",
      report,
    };
  }
}

/**
 * Publie un design — c'est le seul point où la conformité est opposable.
 * Les avertissements passent (ce sont des écarts assumés) ; les erreurs non.
 */
export async function publishDesign(input: {
  id: string;
  format: FormatId;
  document: unknown;
}): Promise<SaveResult> {
  const parsed = parseDocument(input.document);
  if (!parsed.ok) {
    return {
      ok: false,
      error: `Document illisible : ${parsed.reason}`,
      report: { valid: false, errors: [], warnings: [], checkedObjects: 0 },
    };
  }

  // Revalidation serveur : le rapport du navigateur n'engage rien.
  const report = validateDocument(parsed.doc, input.format);
  if (!report.valid) {
    await recordValidation(input.id, report).catch(() => {});
    return {
      ok: false,
      error: `Publication refusée — ${report.errors.length} erreur${
        report.errors.length > 1 ? "s" : ""
      } de conformité.`,
      report,
    };
  }

  try {
    await db()
      .update(designs)
      .set({ status: "published", document: parsed.doc, updatedAt: new Date() })
      .where(eq(designs.id, input.id));
    await recordValidation(input.id, report);
    return { ok: true, id: input.id, report };
  } catch (e) {
    return {
      ok: false,
      error: e instanceof Error ? e.message : "Erreur de publication",
      report,
    };
  }
}

/** Ajoute une révision — le CM écrase, l'historique retient. */
async function appendVersion(designId: string, document: CanvasDocument): Promise<void> {
  const d = db();
  const [{ next }] = await d
    .select({ next: sql<number>`coalesce(max(${designVersions.revision}), 0) + 1` })
    .from(designVersions)
    .where(eq(designVersions.designId, designId));

  await d.insert(designVersions).values({ designId, revision: next, document });
}

async function recordValidation(designId: string, report: ValidationReport): Promise<void> {
  await db()
    .insert(validations)
    .values({ designId, layer: "contracts", valid: report.valid, report });
}

/* ------------------------------------------------------------------ *
 * Lecture
 * ------------------------------------------------------------------ */

export async function listDesigns(limit = 50) {
  return db()
    .select({
      id: designs.id,
      title: designs.title,
      format: designs.format,
      status: designs.status,
      thumbnailKey: designs.thumbnailKey,
      updatedAt: designs.updatedAt,
    })
    .from(designs)
    .orderBy(desc(designs.updatedAt))
    .limit(limit);
}

export async function getDesign(id: string) {
  const rows = await db().select().from(designs).where(eq(designs.id, id)).limit(1);
  return rows[0] ?? null;
}

export async function listVersions(designId: string, limit = 30) {
  return db()
    .select({
      id: designVersions.id,
      revision: designVersions.revision,
      label: designVersions.label,
      createdAt: designVersions.createdAt,
    })
    .from(designVersions)
    .where(eq(designVersions.designId, designId))
    .orderBy(desc(designVersions.revision))
    .limit(limit);
}
