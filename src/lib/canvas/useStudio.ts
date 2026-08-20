"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Canvas } from "fabric";
import type { CanvasDocument, FormatId, ValidationReport } from "@/lib/validation/contracts";
import { validateDocument } from "@/lib/validation/contracts";
import { createCanvas, loadDocument, toDocument } from "./engine";

const EMPTY_REPORT: ValidationReport = {
  valid: true,
  errors: [],
  warnings: [],
  checkedObjects: 0,
};

/**
 * Monte un canevas Fabric et le tient validé en continu.
 *
 * La validation est déterministe et locale : elle coûte une fraction de
 * milliseconde, on peut donc la relancer à chaque modification. Un court délai
 * évite seulement de la rejouer à chaque frappe pendant la saisie d'un texte.
 *
 * Le montage est sérialisé par une promesse de démontage. React exécute les
 * effets deux fois en mode strict, et `dispose()` est asynchrone en Fabric 7 :
 * sans cette attente, le second montage trouve un <canvas> encore attaché et
 * Fabric refuse de l'initialiser une seconde fois.
 */
export function useStudio(format: FormatId, initial?: CanvasDocument) {
  const elRef = useRef<HTMLCanvasElement | null>(null);
  const canvasRef = useRef<Canvas | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Démontage en cours ; le montage suivant l'attend avant de créer son canevas. */
  const teardownRef = useRef<Promise<void>>(Promise.resolve());

  const [ready, setReady] = useState(false);
  const [report, setReport] = useState<ValidationReport>(EMPTY_REPORT);
  const [dirty, setDirty] = useState(false);

  const revalidate = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    setReport(validateDocument(toDocument(canvas), format));
  }, [format]);

  const scheduleRevalidate = useCallback(() => {
    setDirty(true);
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(revalidate, 150);
  }, [revalidate]);

  useEffect(() => {
    const el = elRef.current;
    if (!el) return;

    let cancelled = false;
    let created: Awaited<ReturnType<typeof createCanvas>> | null = null;

    // Attendre que le montage précédent ait fini de se défaire.
    const mounting = teardownRef.current.then(async () => {
      if (cancelled) return;

      const studio = await createCanvas(el, format, { onChange: scheduleRevalidate });

      // Le composant a pu être démonté pendant le chargement de Fabric.
      if (cancelled) {
        await studio.destroy();
        return;
      }

      created = studio;
      canvasRef.current = studio.canvas;

      if (initial) await loadDocument(studio.canvas, initial);
      if (cancelled) return;

      setReport(validateDocument(toDocument(studio.canvas), format));
      setReady(true);
    });

    return () => {
      cancelled = true;
      if (timerRef.current) clearTimeout(timerRef.current);
      canvasRef.current = null;
      setReady(false);

      // Le prochain montage attendra la fin de ce démontage.
      teardownRef.current = mounting.then(async () => {
        if (created) await created.destroy();
      });
    };
    // `initial` n'est volontairement pas une dépendance : le remonter écraserait
    // le travail en cours. Charger un autre document passe par `load()`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [format, scheduleRevalidate]);

  const load = useCallback(
    async (doc: CanvasDocument) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      await loadDocument(canvas, doc);
      // Le canevas a pu être démonté pendant le chargement.
      if (canvasRef.current !== canvas) return;
      setReport(validateDocument(toDocument(canvas), format));
      setDirty(false);
    },
    [format]
  );

  const snapshot = useCallback((): CanvasDocument | null => {
    const canvas = canvasRef.current;
    return canvas ? toDocument(canvas) : null;
  }, []);

  /** Exécute une action sur le canevas puis revalide immédiatement. */
  const run = useCallback(
    async (fn: (canvas: Canvas) => void | Promise<void>) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      await fn(canvas);
      if (canvasRef.current !== canvas) return;
      revalidate();
      setDirty(true);
    },
    [revalidate]
  );

  return {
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
  };
}
