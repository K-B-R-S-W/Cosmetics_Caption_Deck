import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import "@/lib/design/tokens.css";
import "@/components/ui/styles.css";
import "@/components/editor/styles.css";
import "@/app/styles.css";
import { themePrePaintScript } from "@/lib/design/themeScript";

export const metadata: Metadata = {
  title: "CaptionDeck — Cosmetics.lk",
  description:
    "Private video captioning tool for Cosmetics.lk with mixed Sinhala & English burned-in export.",
  icons: {
    icon: [
      { url: "/brand/favicon-16.png", sizes: "16x16", type: "image/png" },
      { url: "/brand/favicon-32.png", sizes: "32x32", type: "image/png" },
      { url: "/brand/favicon-48.png", sizes: "48x48", type: "image/png" },
    ],
    apple: [
      { url: "/brand/favicon-180.png", sizes: "180x180", type: "image/png" },
    ],
    other: [
      {
        rel: "icon",
        url: "/brand/favicon-192.png",
        sizes: "192x192",
        type: "image/png",
      },
      {
        rel: "icon",
        url: "/brand/favicon-512.png",
        sizes: "512x512",
        type: "image/png",
      },
    ],
  },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: dark)", color: "#14110E" },
    { media: "(prefers-color-scheme: light)", color: "#FBF8F4" },
  ],
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const nonce = (await headers()).get("x-nonce") ?? undefined;

  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        {/* Browsers hide the nonce attribute from the DOM, so it never matches on hydration. */}
        <script
          nonce={nonce}
          suppressHydrationWarning
          dangerouslySetInnerHTML={{
            __html: themePrePaintScript,
          }}
        />
      </head>
      <body>{children}</body>
    </html>
  );
}
