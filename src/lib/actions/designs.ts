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
import type { DesignStatus } from "@/lib/db/schema";
import { DS_FINGERPRINT, DS_NAMESPACE } from "@/lib/ds/tokens.generated";
import { buildKey, rejectUpload } from "@/lib/storage/keys";
import { deleteObject, presignDownload, putObject } from "@/lib/storage/r2";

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

/**
 * Attache une miniature à un design.
 *
 * Appelée après l'enregistrement, sans bloquer celui-ci : une miniature
 * absente dégrade la bibliothèque, elle ne doit jamais faire échouer une
 * sauvegarde. L'ancienne est supprimée pour ne pas accumuler des vignettes
 * mortes dans le bucket.
 */
export async function attachThumbnail(input: {
  designId: string;
  dataUrl: string;
}): Promise<{ ok: boolean; key?: string; error?: string }> {
  const match = input.dataUrl.match(/^data:(image\/[a-z+]+);base64,(.+)$/);
  if (!match) return { ok: false, error: "Miniature illisible" };

  const [, contentType, base64] = match;
  const body = Buffer.from(base64, "base64");

  const rejection = rejectUpload(contentType, body.byteLength);
  if (rejection) return { ok: false, error: rejection };

  try {
    const previous = await db()
      .select({ key: designs.thumbnailKey })
      .from(designs)
      .where(eq(designs.id, input.designId))
      .limit(1);

    const key = buildKey("thumbnail", `${input.designId}.jpg`);
    await putObject(key, body, contentType);

    await db()
      .update(designs)
      .set({ thumbnailKey: key })
      .where(eq(designs.id, input.designId));

    const old = previous[0]?.key;
    if (old && old !== key) {
      // Le ménage est secondaire : son échec ne remet pas en cause la miniature.
      await deleteObject(old).catch(() => {});
    }

    return { ok: true, key };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "R2 indisponible" };
  }
}

/* ------------------------------------------------------------------ *
 * Lecture
 * ------------------------------------------------------------------ */

export interface DesignSummary {
  id: string;
  title: string;
  format: FormatId;
  status: DesignStatus;
  updatedAt: Date;
  /** URL prête à afficher, ou null si aucune miniature n'a pu être produite. */
  thumbnailUrl: string | null;
}

export async function listDesigns(limit = 60): Promise<DesignSummary[]> {
  const rows = await db()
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

  // Les URLs sont résolues côté serveur : le client n'a pas les clés R2.
  return Promise.all(
    rows.map(async (r) => ({
      id: r.id,
      title: r.title,
      format: r.format,
      status: r.status,
      updatedAt: r.updatedAt,
      thumbnailUrl: r.thumbnailKey
        ? await presignDownload(r.thumbnailKey).catch(() => null)
        : null,
    }))
  );
}

/** Supprime un design, ses révisions, ses validations et sa miniature. */
export async function deleteDesign(id: string): Promise<{ ok: boolean; error?: string }> {
  try {
    const rows = await db()
      .select({ key: designs.thumbnailKey })
      .from(designs)
      .where(eq(designs.id, id))
      .limit(1);

    // Les révisions et validations partent en cascade (voir le schéma).
    await db().delete(designs).where(eq(designs.id, id));

    const key = rows[0]?.key;
    if (key) await deleteObject(key).catch(() => {});

    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Suppression impossible" };
  }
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
