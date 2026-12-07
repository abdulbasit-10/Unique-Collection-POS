import type { Metadata } from "next";
import { PosPreview } from "../../features/preview/pos-preview";
import "./preview.css";

export const metadata: Metadata = {
  title: "Checkout Preview | Unique Collection",
  description: "Interactive Phase 1 preview of the Unique Collection retail counter.",
};

export default function PreviewPage() {
  return <PosPreview />;
}
