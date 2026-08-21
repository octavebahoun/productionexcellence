"use client";

import { useEffect, useRef, useState } from "react";
import type { CanvasDocument, FormatId } from "@/lib/validation/contracts";
import { FORMATS } from "@/lib/validation/contracts";
import { renderPreview } from "@/lib/canvas/engine";

/**
 * Aperçu statique d'un document.
 *
 * Choisir un modèle dans une liste de noms revient à choisir à l'aveugle :
 * cet aperçu montre la mise en page réelle, dessinée par le même moteur que
 * l'éditeur — pas une image approchante.
 */

interface Props {
  document: CanvasDocument;
  format: FormatId;
  /** Largeur d'affichage en pixels ; la hauteur suit le rapport du format. */
  width?: number;
  label?: string;
}

export default function TemplatePreview({ document, format, width = 260, label }: Props) {
  const elRef = useRef<HTMLCanvasElement | null>(null);
  const teardownRef = useRef<Promise<void>>(Promise.resolve());
  const [ready, setReady] = useState(false);

  const spec = FORMATS[format];
  // Un format très allongé (bannière 1128×191) déborderait en largeur si on
  // ne bornait que celle-ci : on plafonne aussi la hauteur affichée.
  const maxHeight = 300;
  const byWidth = width / spec.width;
  const byHeight = maxHeight / spec.height;
  const displayWidth = Math.round(spec.width * Math.min(byWidth, byHeight));

  useEffect(() => {
    const el = elRef.current;
    if (!el) return;

    let cancelled = false;
    setReady(false);

    // Sérialisé comme dans useStudio : un aperçu qui change vite ne doit pas
    // monter un nouveau canevas avant que le précédent soit démonté.
    const mounting = teardownRef.current.then(async () => {
      if (cancelled) return () => Promise.resolve();
      const dispose = await renderPreview(el, document, format, displayWidth);
      if (cancelled) {
        await dispose();
        return () => Promise.resolve();
      }
      setReady(true);
      return dispose;
    });

    return () => {
      cancelled = true;
      setReady(false);
      teardownRef.current = mounting.then(async (dispose) => {
        await dispose();
      });
    };
  }, [document, format, displayWidth]);

  return (
    <figure className="tpv">
      <div className="tpv-frame" style={{ width: displayWidth }}>
        <canvas ref={elRef} />
        {!ready && <span className="tpv-loading">…</span>}
      </div>
      <figcaption className="tpv-caption">
        {label ? `${label} — ` : ""}
        {spec.width} × {spec.height}
      </figcaption>
    </figure>
  );
}
