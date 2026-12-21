import type { Metadata } from "next";
import { PageHeader } from "@/components/ui/primitives";
import { TextToSign } from "@/features/text-to-sign/TextToSign";

export const metadata: Metadata = { title: "Text to Sign" };

export default function Page() {
  return (
    <>
      <PageHeader title="Text to Sign">
        Type or speak, and a signer signs it. Curated signs are used where they exist; with AI assist on, AI signs the rest and marks them as AI-generated.
      </PageHeader>
      <TextToSign />
    </>
  );
}
