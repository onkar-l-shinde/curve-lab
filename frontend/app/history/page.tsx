import type { Metadata } from "next";
import View from "@/components/pages/History";

export const metadata: Metadata = { title: "Historical Simulator" };
export default function Page() {
  return <View />;
}
