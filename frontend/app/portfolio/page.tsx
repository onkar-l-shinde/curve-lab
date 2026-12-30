import type { Metadata } from "next";
import View from "@/components/pages/Portfolio";

export const metadata: Metadata = { title: "Portfolio Lab" };
export default function Page() {
  return <View />;
}
