import type { Metadata } from "next";
import View from "@/components/pages/Curves";

export const metadata: Metadata = { title: "Yield Curves" };
export default function Page() {
  return <View />;
}
