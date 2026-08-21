"use client";

import { useMemo, useState } from "react";
import type { CanvasDocument, FormatId } from "@/lib/validation/contracts";
import { generateCopy, type CopyFields } from "@/lib/ai/copywriter";
import { TEMPLATES, templateBySlug } from "@/lib/canvas/templates";
import TemplatePreview from "./TemplatePreview";

/**
 * Rédaction assistée.
 *
 * Le CM décrit son sujet, le modèle remplit les champs du template choisi.
 * Le résultat est proposé, jamais appliqué d'office : c'est une suggestion
 * qu'on relit avant de l'accepter.
 */

interface Props {
  onApply: (doc: CanvasDocument, format: FormatId, title: string) => void;
  onClose: () => void;
  /** Modèle présélectionné — celui sur lequel le CM travaille. */
  defaultSlug?: string;
}

export default function CopyAssistant({ onApply, onClose, defaultSlug }: Props) {
  const [brief, setBrief] = useState("");
  const [slug, setSlug] = useState(
    defaultSlug && defaultSlug !== "blank" ? defaultSlug : "statement-cream"
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{
    fields: CopyFields;
    document: CanvasDocument;
    format: FormatId;
    tokens?: number;
  } | null>(null);

  const options = TEMPLATES.filter((t) => t.slug !== "blank");

  // Le modèle vide, tel qu'il sera rempli. Reconstruit à chaque changement de
  // sélection — un build coûte quelques microsecondes.
  const selected = templateBySlug(slug);
  const preview = useMemo(() => selected?.build() ?? null, [selected]);

  const run = async () => {
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const res = await generateCopy({ brief, templateSlug: slug });
      if (!res.ok || !res.document || !res.fields) {
        setError(res.error ?? "Génération impossible");
        return;
      }
      const template = TEMPLATES.find((t) => t.slug === slug);
      setResult({
        fields: res.fields,
        document: res.document,
        format: template?.format ?? "post-square",
        tokens: res.usage?.total,
      });
      // Un écart de conformité est signalé sans empêcher d'appliquer.
      if (res.error) setError(res.error);
    } catch (e) {
      setError(e instanceof Error ? e.message : "DeepSeek injoignable");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="ai" role="dialog" aria-label="Rédaction assistée">
      <header className="lib-head">
        <span className="lib-kicker">Rédaction</span>
        <strong className="lib-title">Assistant de contenu</strong>
        <span className="ed-spacer" />
        <button type="button" className="ed-btn" onClick={onClose}>
          Fermer
        </button>
      </header>

      <div className="ai-layout">
        <div className="ai-body">
        <label className="ai-label" htmlFor="ai-brief">
          Sujet du post
        </label>
        <textarea
          id="ai-brief"
          className="ai-brief"
          rows={4}
          value={brief}
          onChange={(e) => setBrief(e.target.value)}
          placeholder="Ex. : annonce du recrutement de Yannick, développeur backend, quatre ans en Go et Kubernetes."
          maxLength={2000}
        />

        <label className="ai-label" htmlFor="ai-template">
          Modèle à remplir
        </label>
        <select
          id="ai-template"
          className="ed-select ed-select-block"
          value={slug}
          onChange={(e) => setSlug(e.target.value)}
        >
          {options.map((t) => (
            <option key={t.slug} value={t.slug}>
              {t.section} — {t.name}
            </option>
          ))}
        </select>

        <button
          type="button"
          className="ed-btn ai-run"
          onClick={() => void run()}
          disabled={busy || brief.trim().length < 3}
        >
          {busy ? "Rédaction en cours…" : result ? "Rédiger à nouveau" : "Rédiger"}
        </button>

        {error && <p className="ai-error">{error}</p>}

        {result && (
          <div className="ai-result">
            <span className="ed-kicker">Proposition</span>

            <dl className="ai-fields">
              <dt>Kicker</dt>
              <dd>{result.fields.kicker || <em>vide</em>}</dd>
              <dt>Titre</dt>
              <dd className="ai-strong">{result.fields.title}</dd>
              <dt>Corps</dt>
              <dd>{result.fields.body || <em>vide</em>}</dd>
              <dt>Tag</dt>
              <dd>{result.fields.tag || <em>vide</em>}</dd>
            </dl>

            <div className="ai-actions">
              <button
                type="button"
                className="ed-btn"
                onClick={() => {
                  onApply(
                    result.document,
                    result.format,
                    result.fields.title.slice(0, 60) || "Sans titre"
                  );
                  onClose();
                }}
              >
                Appliquer au canevas
              </button>
              <button
                type="button"
                className="ed-btn ed-btn-ghost"
                onClick={() => setResult(null)}
                disabled={busy}
              >
                Écarter
              </button>
            </div>

            {result.tokens && (
              <p className="ai-note">{result.tokens} tokens consommés.</p>
            )}
          </div>
        )}

        <p className="ai-note">
          Le modèle rédige d&apos;après le sujet ; il ne voit pas le visuel. La
          mise en page et la conformité restent au studio.
        </p>
        </div>

        {preview && selected && (
          <aside className="ai-preview">
            <span className="ed-kicker">
              {result ? "Aperçu — rempli" : "Aperçu — modèle vide"}
            </span>
            <TemplatePreview
              document={result?.document ?? preview}
              format={selected.format}
              width={300}
              label={selected.name}
            />
            <p className="ai-note">
              {result
                ? "Le texte rédigé, en place. « Appliquer » l'ouvre dans l'éditeur."
                : "Les textes visibles seront remplacés par la rédaction."}
            </p>
          </aside>
        )}
      </div>
    </div>
  );
}
