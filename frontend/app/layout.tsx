import "@fontsource-variable/inter";
import "@fontsource/ibm-plex-mono/400.css";
import "@fontsource/ibm-plex-mono/500.css";
import "katex/dist/katex.min.css";
import "./globals.css";
import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import Shell from "@/components/Shell";

export const metadata: Metadata = {
  title: { default: "Curve Lab | Fixed Income Analytics", template: "%s | Curve Lab" },
  description: "Understand the yield curve. Price the risk. Discover your exposure. Free fixed-income analytics built on official US Treasury data.",
};
export const viewport: Viewport = { width: "device-width", initialScale: 1 };
// Applied before first paint so a saved dark theme does not flash light.
const boot = `try{var u=JSON.parse(localStorage.getItem("curvelab.ui")||"null");document.documentElement.dataset.theme=(u&&u.theme)||(matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light")}catch(e){}`;

export default function Root({ children }: { children: ReactNode }) {
  return <html lang="en" suppressHydrationWarning><head><script dangerouslySetInnerHTML={{ __html: boot }} /></head><body><Shell>{children}</Shell></body></html>;
}
