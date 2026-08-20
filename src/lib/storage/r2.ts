import { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

/**
 * Cloudflare R2 via l'API S3-compatible.
 *
 * R2 ne facture pas l'egress, ce qui compte ici : un studio recharge sans cesse
 * ses visuels et ses miniatures. La région est toujours "auto".
 *
 * Le nommage et les gardes de téléversement vivent dans ./keys — sans
 * dépendance, donc testables et importables côté client.
 */

export * from "./keys";

/**
 * Lit la première variable définie parmi les noms donnés.
 *
 * Les projets Cloudflare nomment le bucket tantôt R2_BUCKET, tantôt
 * R2_BUCKET_NAME, et le domaine public R2_PUBLIC_URL ou R2_PUBLIC_DOMAIN.
 * On accepte les deux plutôt que d'imposer un renommage du .env.
 */
function env(...names: string[]): string {
  for (const n of names) {
    const v = process.env[n];
    if (v) return v;
  }
  throw new Error(`Variable d'environnement manquante : ${names.join(" ou ")}`);
}

function envOptional(...names: string[]): string | undefined {
  for (const n of names) {
    const v = process.env[n];
    if (v) return v;
  }
  return undefined;
}

let client: S3Client | null = null;

export function r2(): S3Client {
  if (client) return client;
  client = new S3Client({
    region: "auto",
    endpoint: `https://${env("R2_ACCOUNT_ID")}.r2.cloudflarestorage.com`,
    credentials: {
      accessKeyId: env("R2_ACCESS_KEY_ID"),
      secretAccessKey: env("R2_SECRET_ACCESS_KEY"),
    },
  });
  return client;
}

const bucket = () => env("R2_BUCKET", "R2_BUCKET_NAME");

/** URL signée pour que le navigateur téléverse directement — l'image ne transite pas par le serveur. */
export async function presignUpload(
  key: string,
  contentType: string,
  expiresIn = 600
): Promise<string> {
  return getSignedUrl(
    r2(),
    new PutObjectCommand({ Bucket: bucket(), Key: key, ContentType: contentType }),
    { expiresIn }
  );
}

/** URL signée de lecture. Si R2_PUBLIC_URL est défini, on sert l'URL publique du bucket. */
export async function presignDownload(key: string, expiresIn = 3600): Promise<string> {
  const publicBase = envOptional("R2_PUBLIC_URL", "R2_PUBLIC_DOMAIN");
  if (publicBase) {
    const base = publicBase.replace(/\/$/, "");
    // Un domaine peut être fourni sans schéma (pub-xxx.r2.dev).
    const origin = /^https?:\/\//.test(base) ? base : `https://${base}`;
    return `${origin}/${key}`;
  }
  return getSignedUrl(r2(), new GetObjectCommand({ Bucket: bucket(), Key: key }), { expiresIn });
}

export async function putObject(
  key: string,
  body: Uint8Array | Buffer,
  contentType: string
): Promise<void> {
  await r2().send(
    new PutObjectCommand({ Bucket: bucket(), Key: key, Body: body, ContentType: contentType })
  );
}

export async function deleteObject(key: string): Promise<void> {
  await r2().send(new DeleteObjectCommand({ Bucket: bucket(), Key: key }));
}
