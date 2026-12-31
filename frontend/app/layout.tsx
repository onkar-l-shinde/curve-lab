import "@fontsource-variable/inter";
import "@fontsource/ibm-plex-mono/400.css";
import "@fontsource/ibm-plex-mono/500.css";
import "katex/dist/katex.min.css";
import "./globals.css";
import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import Shell from "@/components/Shell";
import { BROWSER } from "@/lib/mode";

export const metadata: Metadata = {
  title: { default: "Curve Lab | Fixed Income Analytics", template: "%s | Curve Lab" },
  description: "Understand the yield curve. Price the risk. Discover your exposure. Free fixed-income analytics built on official US Treasury data.",
};
export const viewport: Viewport = { width: "device-width", initialScale: 1 };
// Applied before first paint so a saved dark theme does not flash light.
const boot = `try{var u=JSON.parse(localStorage.getItem("curvelab.ui")||"null");document.documentElement.dataset.theme=(u&&u.theme)||(matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light")}catch(e){}`;

// A file host cannot send security headers, so the hosted copy carries its policy in the page: nothing may be sent to another site.
const csp = "default-src 'self'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' blob:; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'";

export default function Root({ children }: { children: ReactNode }) {
  return <html lang="en" suppressHydrationWarning><head>{BROWSER && <meta httpEquiv="Content-Security-Policy" content={csp} />}{BROWSER && <meta name="referrer" content="no-referrer" />}<script dangerouslySetInnerHTML={{ __html: boot }} /></head><body><Shell>{children}</Shell></body></html>;
}
