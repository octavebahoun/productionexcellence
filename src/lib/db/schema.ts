import {
  pgTable,
  text,
  timestamp,
  jsonb,
  integer,
  boolean,
  uuid,
  index,
} from "drizzle-orm/pg-core";
import type { CanvasDocument, ValidationReport, FormatId } from "@/lib/validation/contracts";

/**
 * Snapshot des tokens au moment où un design est validé.
 *
 * Sans ce versionnement, changer l'accent dans _ds/ invaliderait rétroactivement
 * tout l'historique : on saurait qu'un vieux post est « non conforme » sans savoir
 * qu'il l'était pourtant au regard de la marque de l'époque.
 */
export const brandKits = pgTable("brand_kits", {
  id: uuid("id").primaryKey().defaultRandom(),
  namespace: text("namespace").notNull(),
  /** Hash du contenu du manifest — détecte une dérive du design system. */
  fingerprint: text("fingerprint").notNull().unique(),
  tokens: jsonb("tokens").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

/** Canevas de départ dérivés des planches (posts.html, bannières.html). */
export const templates = pgTable(
  "templates",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    slug: text("slug").notNull().unique(),
    name: text("name").notNull(),
    format: text("format").$type<FormatId>().notNull(),
    document: jsonb("document").$type<CanvasDocument>().notNull(),
    thumbnailKey: text("thumbnail_key"),
    archived: boolean("archived").default(false).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("templates_format_idx").on(t.format)]
);

export type DesignStatus = "draft" | "valid" | "rejected" | "published";

export const designs = pgTable(
  "designs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    title: text("title").notNull(),
    format: text("format").$type<FormatId>().notNull(),
    document: jsonb("document").$type<CanvasDocument>().notNull(),
    status: text("status").$type<DesignStatus>().default("draft").notNull(),
    templateId: uuid("template_id").references(() => templates.id, { onDelete: "set null" }),
    brandKitId: uuid("brand_kit_id").references(() => brandKits.id, { onDelete: "set null" }),
    /** Clé R2 du dernier export rendu. */
    exportKey: text("export_key"),
    thumbnailKey: text("thumbnail_key"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index("designs_status_idx").on(t.status),
    index("designs_updated_idx").on(t.updatedAt),
  ]
);

/** Un CM écrase toujours son travail — l'historique le rattrape. */
export const designVersions = pgTable(
  "design_versions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    designId: uuid("design_id")
      .notNull()
      .references(() => designs.id, { onDelete: "cascade" }),
    revision: integer("revision").notNull(),
    document: jsonb("document").$type<CanvasDocument>().notNull(),
    label: text("label"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("design_versions_design_idx").on(t.designId, t.revision)]
);

/** Rapport de chaque passe de validation — couche déterministe et, si activée, couche modèle. */
export const validations = pgTable(
  "validations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    designId: uuid("design_id")
      .notNull()
      .references(() => designs.id, { onDelete: "cascade" }),
    layer: text("layer").$type<"contracts" | "model">().notNull(),
    valid: boolean("valid").notNull(),
    report: jsonb("report").$type<ValidationReport>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("validations_design_idx").on(t.designId)]
);

/** Métadonnées seules — les binaires vivent sur R2. */
export const assets = pgTable(
  "assets",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    key: text("key").notNull().unique(),
    filename: text("filename").notNull(),
    contentType: text("content_type").notNull(),
    bytes: integer("bytes").notNull(),
    width: integer("width"),
    height: integer("height"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("assets_created_idx").on(t.createdAt)]
);
