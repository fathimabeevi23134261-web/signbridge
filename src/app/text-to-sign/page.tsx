import type { Metadata } from "next";
import { PageHeader } from "@/components/ui/primitives";
import { TextToSign } from "@/features/text-to-sign/TextToSign";

export const metadata: Metadata = { title: "Text to Sign" };

export default function Page() {
  return (
    <>
      <PageHeader title="Text to Sign">
        Type a supported word or phrase to watch a 3D signer sign it (a 2D signer is available for slower devices). Words outside the curated vocabulary are flagged, never replaced with another sign.
      </PageHeader>
      <TextToSign />
    </>
  );
}
