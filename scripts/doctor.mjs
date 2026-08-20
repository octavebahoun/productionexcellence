#!/usr/bin/env node
/**
 * Diagnostic des services externes.
 *
 * Répond à « est-ce que mes clés marchent ? » sans avoir à lancer le studio
 * et cliquer. Ne lit que le .env du dossier — le studio ne regarde jamais
 * ailleurs.
 *
 *   pnpm doctor
 */
import { config } from "dotenv";

config({ path: ".env" });
config({ path: ".env.local", override: true });

const pick = (...names) => {
  for (const n of names) if (process.env[n]) return process.env[n];
  return undefined;
};

let failures = 0;

function head(title) {
  console.log(`\n${title}`);
}

function line(ok, label, detail = "") {
  console.log(`  ${ok ? "✓" : "✗"} ${label}${detail ? ` — ${detail}` : ""}`);
  if (!ok) failures += 1;
}

function skip(label, detail) {
  console.log(`  ⊘ ${label}${detail ? ` — ${detail}` : ""}`);
}

/* ---------------- Neon ---------------- */

head("NEON");

const dbUrl = process.env.DATABASE_URL;
if (!dbUrl) {
  skip("DATABASE_URL non défini", "enregistrement et publication indisponibles");
} else {
  let host = "?";
  try {
    host = new URL(dbUrl).host;
  } catch {
    /* URL malformée : le message d'erreur de connexion le dira */
  }
  console.log(`  hôte : ${host}`);

  try {
    const { neon } = await import("@neondatabase/serverless");
    const sql = neon(dbUrl);
    const [info] = await sql`select current_database() as db`;
    line(true, "connexion", `base « ${info.db} »`);

    const tables = await sql`
      select table_name from information_schema.tables
      where table_schema = 'public' order by table_name
    `;
    const names = tables.map((t) => t.table_name);
    const expected = [
      "assets",
      "brand_kits",
      "design_versions",
      "designs",
      "templates",
      "validations",
    ];
    const missing = expected.filter((t) => !names.includes(t));

    if (missing.length === 0) {
      line(true, "schéma", `${expected.length} tables présentes`);
    } else if (names.length === 0) {
      line(false, "schéma", "base vide — lancer `pnpm db:push`");
    } else {
      line(false, "schéma", `tables manquantes : ${missing.join(", ")}`);
    }
  } catch (e) {
    line(false, "connexion", e.message.split("\n")[0]);
  }
}

/* ---------------- R2 ---------------- */

head("CLOUDFLARE R2");

const accountId = pick("R2_ACCOUNT_ID");
const accessKey = pick("R2_ACCESS_KEY_ID");
const secretKey = pick("R2_SECRET_ACCESS_KEY");
const bucketName = pick("R2_BUCKET", "R2_BUCKET_NAME");
const publicBase = pick("R2_PUBLIC_URL", "R2_PUBLIC_DOMAIN");

if (!accountId || !accessKey || !secretKey || !bucketName) {
  const absent = [
    !accountId && "R2_ACCOUNT_ID",
    !accessKey && "R2_ACCESS_KEY_ID",
    !secretKey && "R2_SECRET_ACCESS_KEY",
    !bucketName && "R2_BUCKET (ou R2_BUCKET_NAME)",
  ].filter(Boolean);
  skip(`variables manquantes : ${absent.join(", ")}`, "images intégrées en local");
} else {
  console.log(`  bucket : ${bucketName}`);
  console.log(`  public : ${publicBase ?? "(URLs signées)"}`);

  try {
    const { S3Client, HeadBucketCommand, PutObjectCommand, GetObjectCommand, DeleteObjectCommand } =
      await import("@aws-sdk/client-s3");

    const client = new S3Client({
      region: "auto",
      endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
      credentials: { accessKeyId: accessKey, secretAccessKey: secretKey },
    });

    await client.send(new HeadBucketCommand({ Bucket: bucketName }));
    line(true, "bucket accessible");

    // Aller-retour réel : écrire, relire, effacer.
    const probe = `_doctor/${Date.now()}.txt`;
    try {
      await client.send(
        new PutObjectCommand({
          Bucket: bucketName,
          Key: probe,
          Body: "studio doctor",
          ContentType: "text/plain",
        })
      );
      line(true, "écriture");

      const got = await client.send(new GetObjectCommand({ Bucket: bucketName, Key: probe }));
      const body = await got.Body.transformToString();
      line(body === "studio doctor", "lecture");

      await client.send(new DeleteObjectCommand({ Bucket: bucketName, Key: probe }));
      line(true, "suppression");
    } catch (e) {
      line(false, "aller-retour", e.message.split("\n")[0]);
    }
  } catch (e) {
    line(false, "bucket", e.message.split("\n")[0]);
  }

  // La règle CORS ne se lit pas par l'API S3 ; on rappelle qu'elle conditionne l'export.
  skip(
    "règle CORS non vérifiable ici",
    "sans elle l'export PNG échoue une fois une image importée (voir README)"
  );
}

/* ---------------- Revue par modèle ---------------- */

head("REVUE PAR MODÈLE (couche 2)");

const reviewOn = String(pick("ENABLE_MODEL_REVIEW") ?? "false").toLowerCase() === "true";
const deepseekKey = pick("DEEPSEEK_API_KEY");
const deepseekUrl = pick("DEEPSEEK_URL", "DEEPSEEK_BASE_URL");

if (!reviewOn) {
  skip("désactivée", "ENABLE_MODEL_REVIEW=false — la couche 1 suffit et ne coûte rien");
} else if (!deepseekKey) {
  line(false, "DEEPSEEK_API_KEY manquante");
} else {
  console.log(`  endpoint : ${deepseekUrl ?? "https://api.deepseek.com"}`);
  line(true, "clé présente", "appel non testé ici");
}

/* ---------------- Verdict ---------------- */

console.log(
  failures === 0
    ? "\nTout ce qui est configuré répond.\n"
    : `\n${failures} problème(s) — voir ci-dessus.\n`
);
process.exit(failures === 0 ? 0 : 1);
