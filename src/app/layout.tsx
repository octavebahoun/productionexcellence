import type { Metadata } from "next";
import { Archivo } from "next/font/google";
import "./globals.css";

/**
 * Archivo est la seule police du système — titres comme texte.
 * Chargée par next/font, elle est auto-hébergée : pas de requête tierce,
 * et le nom de famille CSS reste « Archivo » pour que le canevas Fabric
 * rende avec exactement la même police que l'interface.
 */
const archivo = Archivo({
  subsets: ["latin"],
  weight: ["400", "600", "800"],
  variable: "--font-archivo",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Studio de design",
  description:
    "Éditeur de bannières et de visuels de post, aligné sur l'identité Modernist.",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="fr" className={archivo.variable}>
      <body>{children}</body>
    </html>
  );
}
