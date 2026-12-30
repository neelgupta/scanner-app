import type { Metadata, Viewport } from "next";
import "@fontsource-variable/bricolage-grotesque/wght.css";
import "@fontsource-variable/inter/wght.css";
import "../landing/styles/tokens.css";
import "../landing/styles/base.css";
import "../landing/styles/ui.css";
import "../landing/styles/layout.css";
import "../landing/styles/hero.css";
import "../landing/styles/sections.css";
import "../landing/styles/responsive.css";
import App from "../landing/App";
import { ENV, SITE } from "../landing/config/site";
import { buildJsonLd } from "../landing/seo/head";

const image = { url: "/og-image.png", width: 1200, height: 630, alt: "NoKard: scan the card, remember the person, follow up on time" };

/** The public landing page. It overrides the root layout's "noindex", which is for the admin panel. */
export const metadata: Metadata = {
  metadataBase: new URL(SITE.url),
  title: SITE.title,
  description: SITE.description,
  applicationName: SITE.name,
  authors: [{ name: SITE.name }],
  robots: { index: true, follow: true, "max-image-preview": "large", "max-snippet": -1, "max-video-preview": -1 },
  alternates: { canonical: "/", types: { "text/markdown": "/llms.txt" } },
  icons: { icon: ["/favicon.png", { url: "/favicon-32.png", sizes: "32x32" }], apple: "/apple-touch-icon.png" },
  manifest: "/site.webmanifest",
  appleWebApp: { title: SITE.name },
  formatDetection: { telephone: false },
  openGraph: { type: "website", siteName: SITE.name, locale: "en_IN", url: "/", title: SITE.title, description: SITE.description, images: [image] },
  twitter: { card: "summary_large_image", title: SITE.title, description: SITE.description, images: [image] },
};

export const viewport: Viewport = { themeColor: "#C6FF3D", colorScheme: "light" };

// Entrance animations hide content only while JS is running; if the app never signals "ready", show everything.
const JS_FLAG = `var d=document.documentElement;d.classList.add('js');setTimeout(function(){if(!d.classList.contains('ready'))d.classList.add('no-js-anim')},4000)`;

export default function Home() {
  return (
    <>
      <script dangerouslySetInnerHTML={{ __html: JS_FLAG }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: buildJsonLd(ENV).replace(/</g, "\\u003c") }} />
      <App />
    </>
  );
}
