import type { Metadata, Viewport } from "next";
import "./globals.css";
import { SITE_URL } from "@/lib/site";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: "AILearn: visual explainers for engineers",
    template: "%s · AILearn",
  },
  description:
    "Concise, interactive explainers for engineers. Each topic is one page: a step-by-step explainer around a live diagram, a lab to experiment in, and a reference to come back to.",
  icons: { icon: "/favicon.ico" },
  openGraph: { siteName: "AILearn", type: "website" },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f7f6f2" },
    { media: "(prefers-color-scheme: dark)", color: "#111214" },
  ],
};

/** Applies the saved theme before first paint so dark-mode readers don't see a light flash. Light is the default. */
const themeScript = `try{if(localStorage.getItem("theme")==="dark")document.documentElement.dataset.theme="dark"}catch(e){}`;

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
