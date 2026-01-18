"use client";

import "./globals.css";
import { ReactNode, useEffect } from "react";

export default function RootLayout({ children }: { children: ReactNode }) {
  useEffect(() => {
    const body = document.body;
    body.classList.add("bg-slate-950");
    return () => {
      body.classList.remove("bg-slate-950");
    };
  }, []);

  return (
    <html lang="pt-BR">
      <body className="min-h-screen text-slate-100 antialiased">{children}</body>
    </html>
  );
}
