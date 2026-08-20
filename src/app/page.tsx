import dynamic from "next/dynamic";

/**
 * L'éditeur touche au DOM canvas et charge Fabric : il ne peut pas être
 * rendu côté serveur.
 */
const Editor = dynamic(() => import("@/components/Editor"), {
  loading: () => <p style={{ padding: 32 }}>Chargement du studio…</p>,
});

export default function Page() {
  return <Editor />;
}
