import type { Metadata } from "next";
import { Camera } from "lucide-react";
import { PageHeader } from "@/components/ui/primitives";
import { SignToText } from "@/features/recognition/SignToText";

export const metadata: Metadata = { title: "Sign to Text" };

export default function Page() {
  return (
    <>
      <PageHeader icon={Camera} title="Sign to Text">
        Sign to the camera and read it as text. Words, whole sentences, letters and numbers are read by models on this device. No video leaves it.
      </PageHeader>
      <SignToText />
    </>
  );
}
