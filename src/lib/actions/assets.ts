"use server";

import { db, assets } from "@/lib/db";
import { buildKey, rejectUpload } from "@/lib/storage/keys";
import { presignUpload, presignDownload, putObject } from "@/lib/storage/r2";

/**
 * Téléversement des visuels vers R2.
 *
 * Deux chemins : une URL signée pour que le navigateur pousse directement
 * (les fichiers ne transitent pas par le serveur, ce qui compte avec les
 * limites de charge utile des fonctions serverless), et un chemin serveur
 * pour les exports PNG que le studio génère lui-même.
 */

export interface UploadTicket {
  ok: boolean;
  key?: string;
  uploadUrl?: string;
  readUrl?: string;
  error?: string;
}

/** Délivre une URL signée pour un téléversement direct depuis le navigateur. */
export async function requestUpload(input: {
  filename: string;
  contentType: string;
  bytes: number;
}): Promise<UploadTicket> {
  const rejection = rejectUpload(input.contentType, input.bytes);
  if (rejection) return { ok: false, error: rejection };

  try {
    const key = buildKey("source", input.filename);
    const uploadUrl = await presignUpload(key, input.contentType);
    return { ok: true, key, uploadUrl };
  } catch (e) {
    return {
      ok: false,
      error: e instanceof Error ? e.message : "R2 indisponible",
    };
  }
}

/**
 * Enregistre les métadonnées une fois le téléversement confirmé.
 * R2 détient le binaire ; Postgres n'en garde que la trace.
 */
export async function confirmUpload(input: {
  key: string;
  filename: string;
  contentType: string;
  bytes: number;
  width?: number;
  height?: number;
}): Promise<{ ok: boolean; readUrl?: string; error?: string }> {
  const rejection = rejectUpload(input.contentType, input.bytes);
  if (rejection) return { ok: false, error: rejection };

  try {
    await db()
      .insert(assets)
      .values({
        key: input.key,
        filename: input.filename,
        contentType: input.contentType,
        bytes: input.bytes,
        width: input.width ?? null,
        height: input.height ?? null,
      })
      .onConflictDoNothing({ target: assets.key });

    return { ok: true, readUrl: await presignDownload(input.key) };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Erreur d'enregistrement" };
  }
}

/** Pousse un export PNG produit par le studio. */
export async function uploadExport(input: {
  designId: string;
  dataUrl: string;
}): Promise<{ ok: boolean; key?: string; readUrl?: string; error?: string }> {
  const match = input.dataUrl.match(/^data:(image\/[a-z+]+);base64,(.+)$/);
  if (!match) return { ok: false, error: "Export illisible" };

  const [, contentType, base64] = match;
  const body = Buffer.from(base64, "base64");

  const rejection = rejectUpload(contentType, body.byteLength);
  if (rejection) return { ok: false, error: rejection };

  try {
    const key = buildKey("export", `${input.designId}.png`);
    await putObject(key, body, contentType);
    return { ok: true, key, readUrl: await presignDownload(key) };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "R2 indisponible" };
  }
}

export async function assetUrl(key: string): Promise<string> {
  return presignDownload(key);
}
