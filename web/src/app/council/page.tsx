import type { Metadata } from "next";
import { CouncilRoom } from "@/features/council";

export const metadata: Metadata = {
  title: "Council Room",
};

export default function CouncilPage() {
  return <CouncilRoom />;
}
