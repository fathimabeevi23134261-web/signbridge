import type { Metadata } from "next";
import { PageHeader } from "@/components/ui/primitives";
import { SignToText } from "@/features/recognition/SignToText";

export const metadata: Metadata = { title: "Sign to Text" };

export default function Page() {
  return (
    <>
      <PageHeader title="Sign to Text">
        Sign to the camera and read it as text. Letters, numbers and a small set of moving signs are read on this device; AI assist can read others.
      </PageHeader>
      <SignToText />
    </>
  );
}
