"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { Canvas } from "fabric";
import { FORMATS, type FormatId, type Violation } from "@/lib/validation/contracts";
import { ALLOWED_COLORS, COLOR_NAMES, ROLES } from "@/lib/ds/tokens.generated";
import { TEMPLATES, TYPO, templateBySlug } from "@/lib/canvas/templates";
import {
  addImage,
  addRect,
  addRule,
  addText,
  beginTextBoxTool,
  desaturateAll,
  exportPNG,
  moveActive,
  removeActive,
  selectByPath,
  snapActive,
  straightenActive,
} from "@/lib/canvas/engine";
import { useStudio } from "@/lib/canvas/useStudio";
import { publishDesign, saveDraft } from "@/lib/actions/designs";
import { confirmUpload, requestUpload } from "@/lib/actions/assets";
import ConformancePanel from "./ConformancePanel";

/** Les couleurs les plus utilisées en tête de nuancier, le reste des tokens ensuite. */
const SWATCH_ORDER: readonly string[] = [
  ROLES.ink,
  ROLES.bg,
  ROLES.surface,
  ROLES.accent,
  ROLES.accentDeep,
];
const SWATCHES: readonly string[] = [
  ...SWATCH_ORDER,
  ...ALLOWED_COLORS.filter((c) => !SWATCH_ORDER.includes(c)),
];

export default function Editor() {
  const [format, setFormat] = useState<FormatId>("post-square");
  const [busy, setBusy] = useState<string | null>(null);
  const [title, setTitle] = useState("Sans titre");
  const [designId, setDesignId] = useState<string | undefined>();
  const [notice, setNotice] = useState<{ kind: "ok" | "bad"; text: string } | null>(null);
  /** Outil de tracé actif ; sa valeur est la fonction qui l'interrompt. */
  const [drawing, setDrawing] = useState<null | (() => void)>(null);

  const initial = useMemo(() => templateBySlug("statement-cream")?.build(), []);
  const { elRef, canvasRef, ready, report, dirty, setDirty, load, snapshot, run, revalidate } =
    useStudio(
    format,
    initial
  );

  const spec = FORMATS[format];

  /* ---- actions ---- */

  const applyTemplate = useCallback(
    async (slug: string) => {
      const t = templateBySlug(slug);
      if (!t) return;
      if (t.format !== format) setFormat(t.format);
      await load(t.build());
    },
    [format, load]
  );

  const setActiveFill = useCallback(
    (color: string) =>
      run((canvas) => {
        const objs = canvas.getActiveObjects();
        if (!objs.length) {
          canvas.backgroundColor = color;
          canvas.requestRenderAll();
          return;
        }
        objs.forEach((o) => o.set({ fill: color }));
        canvas.requestRenderAll();
      }),
    [run]
  );

  /**
   * Importe une image.
   *
   * Le chemin nominal pousse le fichier directement vers R2 par URL signée —
   * le binaire ne traverse pas le serveur, et le document ne retient qu'une URL
   * au lieu d'un data-URL de plusieurs mégaoctets.
   *
   * Si R2 n'est pas configuré, on retombe sur la lecture locale : le studio
   * reste utilisable, avec un document plus lourd et non partageable.
   */
  const onUpload = useCallback(
    async (file: File) => {
      setBusy("Import de l'image…");
      setNotice(null);

      const readLocally = () =>
        new Promise<string>((resolve, reject) => {
          const fr = new FileReader();
          fr.onload = () => resolve(String(fr.result));
          fr.onerror = () => reject(fr.error);
          fr.readAsDataURL(file);
        });

      try {
        let url: string | null = null;

        try {
          const ticket = await requestUpload({
            filename: file.name,
            contentType: file.type,
            bytes: file.size,
          });

          if (ticket.ok && ticket.uploadUrl && ticket.key) {
            const put = await fetch(ticket.uploadUrl, {
              method: "PUT",
              body: file,
              headers: { "Content-Type": file.type },
            });
            if (!put.ok) throw new Error(`R2 a refusé le fichier (${put.status})`);

            const confirmed = await confirmUpload({
              key: ticket.key,
              filename: file.name,
              contentType: file.type,
              bytes: file.size,
            });
            if (confirmed.ok && confirmed.readUrl) url = confirmed.readUrl;
          } else if (ticket.error) {
            // Un refus de type ou de taille est une décision, pas une panne.
            setNotice({ kind: "bad", text: ticket.error });
            return;
          }
        } catch {
          // R2 injoignable ou non configuré : on continue en local.
        }

        if (!url) {
          url = await readLocally();
          setNotice({
            kind: "bad",
            text: "Image intégrée localement — stockage distant indisponible.",
          });
        }

        await run((canvas) => addImage(canvas, url, { maxWidth: spec.width - 240 }));
      } catch (e) {
        setNotice({
          kind: "bad",
          text: e instanceof Error ? e.message : "Import impossible.",
        });
      } finally {
        setBusy(null);
      }
    },
    [run, spec.width]
  );

  /**
   * Active l'outil zone de texte : le prochain glissé sur le canevas trace
   * la zone, un clic simple en pose une de taille par défaut.
   */
  const startTextBox = useCallback(
    (preset?: { fontSize: number; fontWeight: number; charSpacing: number; lineHeight: number; fill?: string }) => {
      const canvas = canvasRef.current;
      if (!canvas) return;

      // Un second clic sur l'outil l'annule.
      if (drawing) {
        drawing();
        setDrawing(null);
        return;
      }

      void beginTextBoxTool(canvas, {
        ...preset,
        onDone: () => {
          setDrawing(null);
          revalidate();
          setDirty(true);
        },
      }).then((stop) => setDrawing(() => stop));
    },
    [canvasRef, drawing, revalidate, setDirty]
  );

  const onExport = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    setNotice(null);
    try {
      const url = exportPNG(canvas, format);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${format}-${Date.now()}.png`;
      a.click();
    } catch (e) {
      setNotice({
        kind: "bad",
        text: e instanceof Error ? e.message : "Export impossible.",
      });
    }
  }, [canvasRef, format]);

  const onSave = useCallback(async () => {
    const doc = snapshot();
    if (!doc) return;
    setBusy("Enregistrement…");
    setNotice(null);
    try {
      const res = await saveDraft({ id: designId, title, format, document: doc });
      if (res.ok && res.id) {
        setDesignId(res.id);
        setDirty(false);
        setNotice({ kind: "ok", text: "Brouillon enregistré." });
      } else {
        // Sans base configurée, le studio reste utilisable : on le dit sans bloquer.
        setNotice({ kind: "bad", text: res.error ?? "Enregistrement impossible." });
      }
    } catch (e) {
      setNotice({
        kind: "bad",
        text: e instanceof Error ? e.message : "Enregistrement impossible.",
      });
    } finally {
      setBusy(null);
    }
  }, [designId, format, snapshot, setDirty, title]);

  const onPublish = useCallback(async () => {
    const doc = snapshot();
    if (!doc) return;

    setBusy("Publication…");
    setNotice(null);
    try {
      // Un design jamais enregistré n'a pas d'identifiant : on l'enregistre d'abord.
      let id = designId;
      if (!id) {
        const saved = await saveDraft({ title, format, document: doc });
        if (!saved.ok || !saved.id) {
          setNotice({ kind: "bad", text: saved.error ?? "Enregistrement impossible." });
          return;
        }
        id = saved.id;
        setDesignId(id);
      }

      const res = await publishDesign({ id, format, document: doc });
      setNotice(
        res.ok
          ? { kind: "ok", text: "Publié." }
          : { kind: "bad", text: res.error ?? "Publication refusée." }
      );
      if (res.ok) setDirty(false);
    } catch (e) {
      setNotice({
        kind: "bad",
        text: e instanceof Error ? e.message : "Publication impossible.",
      });
    } finally {
      setBusy(null);
    }
  }, [designId, format, snapshot, setDirty, title]);

  /** Réparation d'une violation depuis le panneau. */
  const onFix = useCallback(
    (v: Violation) =>
      run(async (canvas: Canvas) => {
        if (v.rule === "image/grayscale") {
          await desaturateAll(canvas);
          return;
        }
        if (!selectByPath(canvas, v.path)) return;
        if (v.rule === "layout/grid-alignment") snapActive(canvas);
        else if (v.rule === "layout/no-rotation") straightenActive(canvas);
        else if (v.rule === "shape/no-radius") {
          canvas.getActiveObject()?.set({ rx: 0, ry: 0 });
          canvas.requestRenderAll();
        } else if (v.rule === "type/flush-left") {
          canvas.getActiveObject()?.set({ textAlign: "left" });
          canvas.requestRenderAll();
        }
      }),
    [run]
  );

  /**
   * Raccourcis clavier.
   *
   * Ils sont ignorés dès qu'une saisie est en cours — sinon Suppr effacerait
   * l'objet au lieu d'un caractère pendant l'édition d'un texte.
   */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const typing =
        target?.tagName === "INPUT" ||
        target?.tagName === "TEXTAREA" ||
        target?.isContentEditable ||
        // isEditing n'existe que sur les objets texte en cours de saisie.
        (canvasRef.current?.getActiveObject() as { isEditing?: boolean } | undefined)
          ?.isEditing === true;

      if (e.key === "Escape") {
        if (drawing) {
          drawing();
          setDrawing(null);
          e.preventDefault();
        } else if (!typing) {
          canvasRef.current?.discardActiveObject();
          canvasRef.current?.requestRenderAll();
        }
        return;
      }

      if (typing) return;

      if (e.key === "Delete" || e.key === "Backspace") {
        e.preventDefault();
        void run((c) => removeActive(c));
      }
    };

    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [canvasRef, drawing, run]);

  const onSelectPath = useCallback(
    (path: string) => run((canvas) => void selectByPath(canvas, path)),
    [run]
  );

  /* ---- rendu ---- */

  return (
    <div className="ed">
      <header className="ed-bar">
        <span className="ed-brand">Studio</span>

        <select
          className="ed-select"
          value={format}
          onChange={(e) => setFormat(e.target.value as FormatId)}
          aria-label="Format"
        >
          {Object.entries(FORMATS).map(([id, f]) => (
            <option key={id} value={id}>
              {f.label} — {f.width}×{f.height}
            </option>
          ))}
        </select>

        <select
          className="ed-select"
          defaultValue=""
          onChange={(e) => e.target.value && void applyTemplate(e.target.value)}
          aria-label="Modèle"
        >
          <option value="" disabled>
            Partir d&apos;un modèle…
          </option>
          {TEMPLATES.map((t) => (
            <option key={t.slug} value={t.slug}>
              {t.name}
            </option>
          ))}
        </select>

        <input
          className="ed-title"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          aria-label="Titre du visuel"
          placeholder="Sans titre"
        />

        <span className="ed-spacer" />

        {notice && (
          <span className={`ed-notice ed-notice-${notice.kind}`} role="status">
            {notice.text}
          </span>
        )}
        {dirty && <span className="ed-dirty">modifié</span>}

        <button
          type="button"
          className="ed-btn ed-btn-ghost"
          onClick={onExport}
          disabled={!ready}
        >
          Exporter PNG
        </button>
        <button
          type="button"
          className="ed-btn ed-btn-ghost"
          onClick={() => void onSave()}
          disabled={!ready || busy !== null}
        >
          Enregistrer
        </button>
        <button
          type="button"
          className="ed-btn"
          onClick={() => void onPublish()}
          disabled={!ready || busy !== null || !report.valid}
          title={
            report.valid
              ? undefined
              : "La publication exige un visuel sans erreur de conformité."
          }
        >
          Publier
        </button>
      </header>

      <div className="ed-body">
        <nav className="ed-tools" aria-label="Outils">
          <span className="ed-kicker">Texte</span>
          <button
            type="button"
            className={`ed-tool ${drawing ? "ed-tool-active" : ""}`}
            onClick={() => startTextBox({ ...TYPO.body, fill: ROLES.ink })}
            title="Tracer une zone de texte sur le canevas"
          >
            {drawing ? "Tracer… (échap)" : "Zone de texte"}
          </button>
          <button
            type="button"
            className="ed-tool"
            onClick={() =>
              run((c) => addText(c, "Kicker", { ...TYPO.kicker, fill: ROLES.accentDeep }))
            }
          >
            Kicker
          </button>
          <button
            type="button"
            className="ed-tool"
            onClick={() => run((c) => addText(c, "Un titre.", { ...TYPO.titleL }))}
          >
            Titre
          </button>
          <button
            type="button"
            className="ed-tool"
            onClick={() => run((c) => addText(c, "Un paragraphe.", { ...TYPO.body }))}
          >
            Paragraphe
          </button>

          <span className="ed-kicker">Ajouter</span>
          <button type="button" className="ed-tool" onClick={() => run((c) => addRule(c))}>
            Filet 2px
          </button>
          <button type="button" className="ed-tool" onClick={() => run((c) => addRect(c))}>
            Bloc
          </button>

          <label className="ed-tool ed-file">
            Image…
            <input
              type="file"
              accept="image/*"
              hidden
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void onUpload(f);
                e.target.value = "";
              }}
            />
          </label>

          <span className="ed-kicker">Objet</span>
          <button
            type="button"
            className="ed-tool"
            onClick={() => run((c) => moveActive(c, "front"))}
          >
            Au premier plan
          </button>
          <button
            type="button"
            className="ed-tool"
            onClick={() => run((c) => moveActive(c, "back"))}
          >
            À l&apos;arrière
          </button>
          <button type="button" className="ed-tool" onClick={() => run((c) => snapActive(c))}>
            Caler sur la grille
          </button>
          <button
            type="button"
            className="ed-tool ed-danger"
            onClick={() => run((c) => removeActive(c))}
          >
            Supprimer
          </button>

          <span className="ed-kicker">Couleur</span>
          <div className="ed-swatches">
            {SWATCHES.map((c) => (
              <button
                key={c}
                type="button"
                className="ed-swatch"
                style={{ background: c }}
                title={`${COLOR_NAMES[c] ?? c} — ${c}`}
                aria-label={COLOR_NAMES[c] ?? c}
                onClick={() => void setActiveFill(c)}
              />
            ))}
          </div>
          <p className="ed-note">
            Sans sélection, la couleur s&apos;applique au fond.
          </p>
        </nav>

        <main className="ed-stage">
          <div
            className="ed-frame"
            style={{ aspectRatio: `${spec.width} / ${spec.height}` }}
          >
            <canvas ref={elRef} />
            {!ready && <div className="ed-loading">Chargement du canevas…</div>}
            {busy && <div className="ed-loading">{busy}</div>}
          </div>
          <p className="ed-dims">
            {spec.label} — {spec.width} × {spec.height}
          </p>
        </main>

        <ConformancePanel report={report} onSelect={onSelectPath} onFix={onFix} />
      </div>
    </div>
  );
}
