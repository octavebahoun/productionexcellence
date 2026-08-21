"use client";

import { useEffect, useState } from "react";
import type { Canvas } from "fabric";
import { TYPO } from "@/lib/canvas/templates";

/**
 * Propriétés du texte sélectionné.
 *
 * Les tailles proposées sont les échelons du système, pas un curseur libre :
 * un CM qui tape « 47 » produit un titre hors gamme que rien n'interdit
 * formellement mais qui casse la cohérence typographique. Le champ reste
 * modifiable pour les cas particuliers — la contrainte est une pente, pas un mur.
 */

const STEPS: Array<{ label: string; spec: { fontSize: number; fontWeight: number; charSpacing: number; lineHeight: number } }> = [
  { label: "Kicker", spec: TYPO.kicker },
  { label: "Corps", spec: TYPO.body },
  { label: "Corps petit", spec: TYPO.bodyS },
  { label: "Tag", spec: TYPO.cornerTag },
  { label: "Titre S", spec: TYPO.titleS },
  { label: "Titre", spec: TYPO.title },
  { label: "Titre L", spec: TYPO.titleL },
  { label: "Titre XL", spec: TYPO.titleXL },
];

interface TextState {
  fontSize: number;
  fontWeight: number;
  charSpacing: number;
  lineHeight: number;
  text: string;
}

interface Props {
  canvas: Canvas | null;
  /** Incrémenté à chaque changement de sélection, pour relire l'objet actif. */
  selectionTick: number;
  onChange: (mutate: (canvas: Canvas) => void) => void;
}

function readActive(canvas: Canvas | null): TextState | null {
  const obj = canvas?.getActiveObject();
  if (!obj || !/^(i-?text|text|textbox)$/i.test(obj.type)) return null;
  const t = obj as unknown as Partial<TextState>;
  return {
    fontSize: Math.round(t.fontSize ?? 0),
    fontWeight: Number(t.fontWeight ?? 400),
    charSpacing: Math.round(t.charSpacing ?? 0),
    lineHeight: t.lineHeight ?? 1.2,
    text: String(t.text ?? ""),
  };
}

export default function TextProperties({ canvas, selectionTick, onChange }: Props) {
  const [state, setState] = useState<TextState | null>(null);

  useEffect(() => {
    setState(readActive(canvas));
  }, [canvas, selectionTick]);

  if (!state) return null;

  const apply = (patch: Partial<TextState>) => {
    setState((prev) => (prev ? { ...prev, ...patch } : prev));
    onChange((c) => {
      const obj = c.getActiveObject();
      if (!obj) return;
      obj.set(patch as Record<string, unknown>);
      // Un Textbox doit recalculer son retour à la ligne après un changement de corps.
      (obj as unknown as { initDimensions?: () => void }).initDimensions?.();
      obj.setCoords();
      c.requestRenderAll();
    });
  };

  return (
    <>
      <span className="ed-kicker">Texte sélectionné</span>

      <select
        className="ed-select ed-select-block"
        value=""
        onChange={(e) => {
          const step = STEPS.find((s) => s.label === e.target.value);
          if (step) apply(step.spec);
        }}
        aria-label="Échelon typographique"
      >
        <option value="" disabled>
          Appliquer un échelon…
        </option>
        {STEPS.map((s) => (
          <option key={s.label} value={s.label}>
            {s.label} — {s.spec.fontSize}px
          </option>
        ))}
      </select>

      <label className="ed-field">
        <span>Corps</span>
        <input
          type="number"
          className="ed-input"
          value={state.fontSize}
          min={8}
          max={800}
          step={2}
          onChange={(e) => apply({ fontSize: Number(e.target.value) })}
        />
      </label>

      <label className="ed-field">
        <span>Graisse</span>
        <select
          className="ed-input"
          value={state.fontWeight}
          onChange={(e) => apply({ fontWeight: Number(e.target.value) })}
        >
          {/* Les trois graisses chargées par next/font — pas davantage. */}
          <option value={400}>400 — normal</option>
          <option value={600}>600 — demi-gras</option>
          <option value={800}>800 — titre</option>
        </select>
      </label>

      <label className="ed-field">
        <span>Interlettre</span>
        <input
          type="number"
          className="ed-input"
          value={state.charSpacing}
          min={-80}
          max={400}
          step={10}
          onChange={(e) => apply({ charSpacing: Number(e.target.value) })}
        />
      </label>

      <label className="ed-field">
        <span>Interligne</span>
        <input
          type="number"
          className="ed-input"
          value={state.lineHeight}
          min={0.7}
          max={2}
          step={0.05}
          onChange={(e) => apply({ lineHeight: Number(e.target.value) })}
        />
      </label>
    </>
  );
}
