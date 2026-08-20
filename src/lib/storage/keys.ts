/**
 * Nommage et gardes de téléversement.
 *
 * Volontairement sans dépendance : cette logique décide ce qui entre dans le
 * bucket, elle doit être testable et importable sans tirer le SDK S3.
 */

export type AssetKind = "source" | "export" | "thumbnail";

export const ALLOWED_UPLOAD_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/avif",
  "image/svg+xml",
] as const;

export type AllowedUploadType = (typeof ALLOWED_UPLOAD_TYPES)[number];

export const MAX_UPLOAD_BYTES = 15 * 1024 * 1024;

const ALPHABET = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";

/** Identifiant court non devinable, sans dépendance externe. */
function randomId(length = 12): string {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  let out = "";
  for (const b of bytes) out += ALPHABET[b % ALPHABET.length];
  return out;
}

/**
 * Clé d'objet : source/2026-08/aB3xY7kL9mQr.jpg
 *
 * Le nom d'origine n'est pas repris — il porte des accents, des espaces et
 * parfois le nom d'un client. Il est conservé en base, pas dans l'URL.
 */
export function buildKey(kind: AssetKind, filename: string): string {
  const dot = filename.lastIndexOf(".");
  const ext =
    dot > 0 && dot < filename.length - 1
      ? filename.slice(dot + 1).toLowerCase().replace(/[^a-z0-9]/g, "")
      : "";
  const month = new Date().toISOString().slice(0, 7);
  return `${kind}/${month}/${randomId()}.${ext || "bin"}`;
}

/** Motif d'un refus, ou null si le fichier est acceptable. */
export function rejectUpload(contentType: string, bytes: number): string | null {
  if (!ALLOWED_UPLOAD_TYPES.includes(contentType as AllowedUploadType)) {
    return `Type non accepté : ${contentType}`;
  }
  if (!Number.isFinite(bytes) || bytes <= 0) return "Taille de fichier invalide";
  if (bytes > MAX_UPLOAD_BYTES) {
    const mb = (n: number) => Math.round(n / 1024 / 1024);
    return `Fichier trop lourd (${mb(bytes)} Mo, maximum ${mb(MAX_UPLOAD_BYTES)} Mo)`;
  }
  return null;
}
