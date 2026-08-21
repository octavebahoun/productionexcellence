"use client";

import { useCallback, useEffect, useState, useTransition } from "react";
import { FORMATS } from "@/lib/validation/contracts";
import type { DesignSummary } from "@/lib/actions/designs";
import { deleteDesign, listDesigns } from "@/lib/actions/designs";

/**
 * La bibliothèque.
 *
 * Sans elle, fermer l'onglet fait perdre l'accès au travail : les designs sont
 * en base depuis le début, mais rien ne permettait de les rouvrir.
 */

const STATUS_LABEL: Record<string, string> = {
  draft: "Brouillon",
  valid: "Conforme",
  rejected: "Refusé",
  published: "Publié",
};

function when(date: Date): string {
  const d = new Date(date);
  const minutes = Math.round((Date.now() - d.getTime()) / 60000);
  if (minutes < 1) return "à l'instant";
  if (minutes < 60) return `il y a ${minutes} min`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `il y a ${hours} h`;
  return d.toLocaleDateString("fr-FR", { day: "numeric", month: "short" });
}

interface Props {
  onOpen: (id: string) => void;
  onClose: () => void;
  /** Design actuellement ouvert dans l'éditeur, mis en évidence. */
  currentId?: string;
}

export default function Library({ onOpen, onClose, currentId }: Props) {
  const [items, setItems] = useState<DesignSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  const refresh = useCallback(async () => {
    try {
      setItems(await listDesigns());
      setError(null);
    } catch (e) {
      // Sans base configurée, la bibliothèque est vide — on le dit sans planter.
      setError(e instanceof Error ? e.message : "Bibliothèque indisponible");
      setItems([]);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const remove = useCallback(
    (id: string) => {
      startTransition(async () => {
        const res = await deleteDesign(id);
        if (!res.ok) setError(res.error ?? "Suppression impossible");
        setConfirming(null);
        await refresh();
      });
    },
    [refresh]
  );

  return (
    <div className="lib" role="dialog" aria-label="Bibliothèque">
      <header className="lib-head">
        <span className="lib-kicker">Bibliothèque</span>
        <strong className="lib-title">Mes visuels</strong>
        <span className="ed-spacer" />
        <button type="button" className="ed-btn ed-btn-ghost" onClick={() => void refresh()}>
          Rafraîchir
        </button>
        <button type="button" className="ed-btn" onClick={onClose}>
          Fermer
        </button>
      </header>

      {error && <p className="lib-error">{error}</p>}

      {items === null ? (
        <p className="lib-empty">Chargement…</p>
      ) : items.length === 0 ? (
        <p className="lib-empty">
          Aucun visuel enregistré. Créez-en un dans l&apos;éditeur puis cliquez
          sur « Enregistrer ».
        </p>
      ) : (
        <ul className="lib-grid">
          {items.map((d) => {
            const spec = FORMATS[d.format];
            return (
              <li
                key={d.id}
                className={`lib-card ${d.id === currentId ? "lib-card-current" : ""}`}
              >
                <button
                  type="button"
                  className="lib-open"
                  onClick={() => onOpen(d.id)}
                  title="Ouvrir dans l'éditeur"
                >
                  <span
                    className="lib-thumb"
                    style={{ aspectRatio: `${spec.width} / ${spec.height}` }}
                  >
                    {d.thumbnailUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={d.thumbnailUrl} alt="" loading="lazy" />
                    ) : (
                      <span className="lib-thumb-none">Sans aperçu</span>
                    )}
                  </span>

                  <span className="lib-meta">
                    <span className="lib-name">{d.title}</span>
                    <span className="lib-sub">
                      {spec.label} · {when(d.updatedAt)}
                    </span>
                  </span>
                </button>

                <span className={`lib-status lib-status-${d.status}`}>
                  {STATUS_LABEL[d.status] ?? d.status}
                </span>

                {confirming === d.id ? (
                  <span className="lib-confirm">
                    <button type="button" className="lib-del" onClick={() => remove(d.id)}>
                      Confirmer
                    </button>
                    <button
                      type="button"
                      className="lib-cancel"
                      onClick={() => setConfirming(null)}
                    >
                      Annuler
                    </button>
                  </span>
                ) : (
                  <button
                    type="button"
                    className="lib-del"
                    onClick={() => setConfirming(d.id)}
                    title="Supprimer définitivement"
                  >
                    Supprimer
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
