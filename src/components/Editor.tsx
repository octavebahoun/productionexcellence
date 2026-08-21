"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { Canvas } from "fabric";
import {
  FORMATS,
  type CanvasDocument,
  type FormatId,
  type Violation,
} from "@/lib/validation/contracts";
import { ALLOWED_COLORS, COLOR_NAMES, ROLES } from "@/lib/ds/tokens.generated";
import { TYPO, templateBySlug, templatesBySection } from "@/lib/canvas/templates";
import {
  addImage,
  addRect,
  addRule,
  addText,
  beginTextBoxTool,
  desaturateAll,
  exportPNG,
  exportThumbnail,
  moveActive,
  duplicateActive,
  removeActive,
  selectByPath,
  snapActive,
  straightenActive,
} from "@/lib/canvas/engine";
import {
  applyMask,
  arrangeGrid,
  canvasFrame,
  clearMask,
  cropToRatio,
  fillFrame,
  fitFrame,
  resetCrop,
} from "@/lib/canvas/collage";
import { useStudio } from "@/lib/canvas/useStudio";
import { attachThumbnail, getDesign, publishDesign, saveDraft } from "@/lib/actions/designs";
import { confirmUpload, requestUpload } from "@/lib/actions/assets";
import ConformancePanel from "./ConformancePanel";
import Library from "./Library";
import TextProperties from "./TextProperties";
import CopyAssistant from "./CopyAssistant";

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
  /** Panneaux latéraux repliables — un grand format a besoin de toute la place. */
  const [toolsOpen, setToolsOpen] = useState(true);
  const [panelOpen, setPanelOpen] = useState(true);
  /** null = ajusté à la fenêtre ; un nombre = zoom manuel. */
  const [zoom, setZoom] = useState<number | null>(null);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [assistantOpen, setAssistantOpen] = useState(false);
  /** Modèle appliqué en dernier — présélectionné dans l'assistant. */
  const [lastSlug, setLastSlug] = useState("statement-cream");
  /**
   * Document à charger dès que le canevas est prêt.
   *
   * Ouvrir un design d'un autre format remonte le canevas ; charger tout de
   * suite viserait l'instance en cours de destruction. On dépose le document
   * ici et un effet l'applique une fois `ready` de nouveau vrai.
   */
  const [pendingDocument, setPendingDocument] = useState<CanvasDocument | null>(null);

  const initial = useMemo(() => templateBySlug("statement-cream")?.build(), []);
  const {
    elRef,
    canvasRef,
    ready,
    report,
    dirty,
    setDirty,
    load,
    snapshot,
    run,
    revalidate,
    undo,
    redo,
    canUndo,
    canRedo,
    selectionTick,
  } = useStudio(
    format,
    initial
  );

  const spec = FORMATS[format];

  /* ---- actions ---- */

  const applyTemplate = useCallback(
    async (slug: string) => {
      const t = templateBySlug(slug);
      if (!t) return;
      setLastSlug(slug);

      // Changer de format remonte le canevas : charger tout de suite viserait
      // l'instance en cours de destruction. On dépose le document et l'effet
      // de `pendingDocument` l'applique une fois le nouveau canevas prêt.
      if (t.format !== format) {
        setFormat(t.format);
        setPendingDocument(t.build());
        return;
      }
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

        // La miniature alimente la bibliothèque ; son échec ne remet pas en
        // cause l'enregistrement, déjà acquis.
        const canvas = canvasRef.current;
        const thumb = canvas ? exportThumbnail(canvas, format) : null;
        if (thumb) {
          void attachThumbnail({ designId: res.id, dataUrl: thumb }).catch(() => {});
        }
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
  }, [canvasRef, designId, format, snapshot, setDirty, title]);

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

  /** Ouvre un design enregistré : format d'abord, document ensuite. */
  const openDesign = useCallback(
    async (id: string) => {
      setBusy("Ouverture…");
      setNotice(null);
      try {
        const row = await getDesign(id);
        if (!row) {
          setNotice({ kind: "bad", text: "Visuel introuvable." });
          return;
        }
        // Changer le format remonte le canevas ; on charge après ce cycle.
        if (row.format !== format) setFormat(row.format);
        setTitle(row.title);
        setDesignId(row.id);
        setPendingDocument(row.document);
        setLibraryOpen(false);
      } catch (e) {
        setNotice({
          kind: "bad",
          text: e instanceof Error ? e.message : "Ouverture impossible.",
        });
      } finally {
        setBusy(null);
      }
    },
    [format]
  );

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

  // Applique le document en attente une fois le canevas monté.
  useEffect(() => {
    if (!ready || !pendingDocument) return;
    const doc = pendingDocument;
    setPendingDocument(null);
    // Pas de message ici : ce chemin sert aussi bien à ouvrir un visuel
    // enregistré qu'à changer de modèle, où l'annonce serait trompeuse.
    void load(doc);
  }, [ready, pendingDocument, load]);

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

      const meta = e.ctrlKey || e.metaKey;

      // Ctrl+Z / Ctrl+Maj+Z fonctionnent même pendant une saisie : c'est ce
      // qu'attend n'importe quel éditeur.
      if (meta && e.key.toLowerCase() === "z") {
        e.preventDefault();
        void (e.shiftKey ? redo() : undo());
        return;
      }
      if (meta && e.key.toLowerCase() === "y") {
        e.preventDefault();
        void redo();
        return;
      }

      if (typing) return;

      if (meta && e.key.toLowerCase() === "d") {
        e.preventDefault();
        void run(async (c) => {
          await duplicateActive(c);
        });
        return;
      }

      if (e.key === "Delete" || e.key === "Backspace") {
        e.preventDefault();
        void run((c) => removeActive(c));
      }
    };

    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [canvasRef, drawing, redo, run, undo]);

  const onSelectPath = useCallback(
    (path: string) => run((canvas) => void selectByPath(canvas, path)),
    [run]
  );

  /* ---- rendu ---- */

  return (
    <div className="ed">
      {libraryOpen && (
        <Library
          onOpen={(id) => void openDesign(id)}
          onClose={() => setLibraryOpen(false)}
          currentId={designId}
        />
      )}

      {assistantOpen && (
        <CopyAssistant
          defaultSlug={lastSlug}
          onClose={() => setAssistantOpen(false)}
          onApply={(doc, nextFormat, nextTitle) => {
            setTitle(nextTitle);
            // Un contenu rédigé ouvre un nouveau visuel : on ne l'enregistre
            // pas par-dessus celui qui était ouvert.
            setDesignId(undefined);
            if (nextFormat !== format) setFormat(nextFormat);
            setPendingDocument(doc);
          }}
        />
      )}
      <header className="ed-bar">
        <span className="ed-brand">Studio</span>

        <button
          type="button"
          className="ed-btn ed-btn-ghost"
          onClick={() => setLibraryOpen(true)}
          title="Ouvrir un visuel enregistré"
        >
          Bibliothèque
        </button>

        <button
          type="button"
          className="ed-btn ed-btn-ghost"
          onClick={() => setAssistantOpen(true)}
          title="Rédiger le contenu à partir d'un sujet"
        >
          Rédiger
        </button>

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
          {templatesBySection().map((group) => (
            <optgroup key={group.section} label={group.section}>
              {group.items.map((t) => (
                <option key={t.slug} value={t.slug}>
                  {t.name}
                </option>
              ))}
            </optgroup>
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

        <span className="ed-undo">
          <button
            type="button"
            className="ed-icon-btn"
            onClick={() => void undo()}
            disabled={!canUndo}
            title="Annuler (Ctrl+Z)"
            aria-label="Annuler"
          >
            ↺
          </button>
          <button
            type="button"
            className="ed-icon-btn"
            onClick={() => void redo()}
            disabled={!canRedo}
            title="Rétablir (Ctrl+Maj+Z)"
            aria-label="Rétablir"
          >
            ↻
          </button>
        </span>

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

      <div
        className={`ed-body ${toolsOpen ? "" : "ed-tools-closed"} ${
          panelOpen ? "" : "ed-panel-closed"
        }`}
      >
        <nav className="ed-tools" aria-label="Outils" hidden={!toolsOpen}>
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
            className="ed-tool"
            onClick={() => run(async (c) => { await duplicateActive(c); })}
          >
            Dupliquer
          </button>
          <button
            type="button"
            className="ed-tool ed-danger"
            onClick={() => run((c) => removeActive(c))}
          >
            Supprimer
          </button>

          <span className="ed-kicker">Image</span>
          <button
            type="button"
            className="ed-tool"
            onClick={() => run((c) => void fillFrame(c, canvasFrame(c)))}
            title="L'image couvre tout le canevas, le débord est recadré"
          >
            Remplir le cadre
          </button>
          <button
            type="button"
            className="ed-tool"
            onClick={() => run((c) => void fitFrame(c, canvasFrame(c)))}
            title="L'image tient entièrement, sans rognage"
          >
            Ajuster au cadre
          </button>
          <div className="ed-ratios">
            {[
              { label: "1:1", value: 1 },
              { label: "4:5", value: 4 / 5 },
              { label: "16:9", value: 16 / 9 },
            ].map((r) => (
              <button
                key={r.label}
                type="button"
                className="ed-ratio"
                onClick={() => run((c) => void cropToRatio(c, r.value))}
                title={`Recadrer au rapport ${r.label}`}
              >
                {r.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            className="ed-tool"
            onClick={() => run((c) => void resetCrop(c))}
          >
            Annuler le recadrage
          </button>

          <span className="ed-kicker">Masque</span>
          <div className="ed-ratios">
            <button
              type="button"
              className="ed-ratio"
              onClick={() => run(async (c) => { await applyMask(c, "circle"); })}
              title="Masque circulaire"
            >
              Cercle
            </button>
            <button
              type="button"
              className="ed-ratio"
              onClick={() => run(async (c) => { await applyMask(c, "square"); })}
              title="Masque carré"
            >
              Carré
            </button>
            <button
              type="button"
              className="ed-ratio"
              onClick={() => run((c) => void clearMask(c))}
              title="Retirer le masque"
            >
              Aucun
            </button>
          </div>

          <span className="ed-kicker">Collage</span>
          <button
            type="button"
            className="ed-tool"
            onClick={() => run(async (c) => { await arrangeGrid(c, { columns: 2, gutter: 8 }); })}
            title="Disposer toutes les images en grille de deux colonnes"
          >
            Grille 2 colonnes
          </button>
          <button
            type="button"
            className="ed-tool"
            onClick={() => run(async (c) => { await arrangeGrid(c, { columns: 3, gutter: 8 }); })}
          >
            Grille 3 colonnes
          </button>

          <TextProperties
            canvas={canvasRef.current}
            selectionTick={selectionTick}
            onChange={(mutate) => void run(mutate)}
          />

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
          {/* Poignée de repli du panneau d'outils. */}
          <button
            type="button"
            className="ed-handle ed-handle-left"
            onClick={() => setToolsOpen((v) => !v)}
            aria-expanded={toolsOpen}
            title={toolsOpen ? "Replier les outils" : "Déplier les outils"}
          >
            {toolsOpen ? "‹" : "›"}
          </button>

          <div className="ed-scroll">
            <div
              className="ed-frame"
              style={
                zoom === null
                  ? { aspectRatio: `${spec.width} / ${spec.height}` }
                  : {
                      aspectRatio: `${spec.width} / ${spec.height}`,
                      width: spec.width * zoom,
                      maxWidth: "none",
                      maxHeight: "none",
                      flex: "0 0 auto",
                    }
              }
            >
              <canvas ref={elRef} />
              {!ready && <div className="ed-loading">Chargement du canevas…</div>}
              {busy && <div className="ed-loading">{busy}</div>}
            </div>
          </div>

          <div className="ed-zoom">
            <span className="ed-dims">
              {spec.label} — {spec.width} × {spec.height}
            </span>
            <span className="ed-spacer" />
            <button
              type="button"
              className={`ed-zoom-btn ${zoom === null ? "ed-zoom-on" : ""}`}
              onClick={() => setZoom(null)}
              title="Ajuster à la fenêtre"
            >
              Ajusté
            </button>
            {[0.25, 0.5, 1].map((z) => (
              <button
                key={z}
                type="button"
                className={`ed-zoom-btn ${zoom === z ? "ed-zoom-on" : ""}`}
                onClick={() => setZoom(z)}
              >
                {z * 100}%
              </button>
            ))}
          </div>

          <button
            type="button"
            className="ed-handle ed-handle-right"
            onClick={() => setPanelOpen((v) => !v)}
            aria-expanded={panelOpen}
            title={panelOpen ? "Replier la conformité" : "Déplier la conformité"}
          >
            {panelOpen ? "›" : "‹"}
            {!panelOpen && !report.valid && <span className="ed-handle-dot" />}
          </button>
        </main>

        <div className="ed-panel" hidden={!panelOpen}>
          <ConformancePanel report={report} onSelect={onSelectPath} onFix={onFix} />
        </div>
      </div>
    </div>
  );
}
