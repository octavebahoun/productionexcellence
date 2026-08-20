"use client";

import type { ValidationReport, Violation } from "@/lib/validation/contracts";

/**
 * Le voyant de conformité.
 *
 * Le CM travaille librement ; ce panneau est le seul endroit où la marque
 * lui parle. Il doit donc dire *quoi corriger*, pas seulement *que c'est faux* —
 * et permettre d'atteindre l'objet fautif d'un clic.
 */

interface Props {
  report: ValidationReport;
  onSelect?: (path: string) => void;
  onFix?: (violation: Violation) => void;
}

function Row({
  v,
  onSelect,
  onFix,
}: {
  v: Violation;
  onSelect?: (path: string) => void;
  onFix?: (v: Violation) => void;
}) {
  const clickable = v.path.startsWith("objects[") && onSelect;
  const fixable = onFix && FIXABLE.has(v.rule);

  return (
    <li className={`cp-row cp-${v.severity}`}>
      <button
        type="button"
        className="cp-main"
        onClick={clickable ? () => onSelect(v.path) : undefined}
        disabled={!clickable}
        title={clickable ? "Sélectionner l'objet" : undefined}
      >
        <span className="cp-rule">{v.rule}</span>
        <span className="cp-message">{v.message}</span>
        {v.hint && <span className="cp-hint">{v.hint}</span>}
      </button>
      {fixable && (
        <button type="button" className="cp-fix" onClick={() => onFix(v)}>
          Corriger
        </button>
      )}
    </li>
  );
}

/** Règles qu'un geste automatique peut réparer sans trahir l'intention. */
const FIXABLE = new Set([
  "layout/grid-alignment",
  "layout/no-rotation",
  "image/grayscale",
  "shape/no-radius",
  "type/flush-left",
]);

export default function ConformancePanel({ report, onSelect, onFix }: Props) {
  const { errors, warnings, valid, checkedObjects } = report;
  const clean = valid && warnings.length === 0;

  return (
    <aside className="cp">
      <header className={`cp-head ${clean ? "cp-ok" : valid ? "cp-warn" : "cp-bad"}`}>
        <span className="cp-kicker">Conformité</span>
        <strong className="cp-verdict">
          {clean
            ? "Conforme"
            : valid
              ? `${warnings.length} avertissement${warnings.length > 1 ? "s" : ""}`
              : `${errors.length} erreur${errors.length > 1 ? "s" : ""}`}
        </strong>
        <span className="cp-count">
          {checkedObjects} objet{checkedObjects > 1 ? "s" : ""} vérifié
          {checkedObjects > 1 ? "s" : ""}
        </span>
      </header>

      {clean ? (
        <p className="cp-empty">
          Rien à signaler — ce visuel respecte l&apos;identité.
        </p>
      ) : (
        <ul className="cp-list">
          {errors.map((v, i) => (
            <Row key={`e${i}`} v={v} onSelect={onSelect} onFix={onFix} />
          ))}
          {warnings.map((v, i) => (
            <Row key={`w${i}`} v={v} onSelect={onSelect} onFix={onFix} />
          ))}
        </ul>
      )}

      {!valid && (
        <p className="cp-note">
          Les erreurs bloquent la publication. Les avertissements sont des écarts
          tolérés — à assumer sciemment.
        </p>
      )}
    </aside>
  );
}
