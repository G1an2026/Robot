import type { Metadata, Viewport } from "next";
import "./globals.css";
import { DemoBanner } from "@/components/ui/demo-banner";

export const metadata: Metadata = {
  title: "Escritório Inteligente · WeUnfold Demo",
  description: "Uma operação jurídica modular, humana e apoiada por inteligência. Conteúdo fictício · demonstração.",
};

export const viewport: Viewport = {
  themeColor: "#0a0e1a",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR">
      <body className="min-h-dvh">
        <DemoBanner />
        {children}
      </body>
    </html>
  );
}
