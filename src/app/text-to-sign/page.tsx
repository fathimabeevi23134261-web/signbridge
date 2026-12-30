import type { Metadata } from "next";
import { Languages } from "lucide-react";
import { Suspense } from "react";
import { PageHeader, Skeleton } from "@/components/ui/primitives";
import { TextToSign } from "@/features/text-to-sign/TextToSign";

export const metadata: Metadata = { title: "Text to Sign" };

export default function Page() {
  return (
    <>
      <PageHeader icon={Languages} title="Text to Sign">
        Type or speak, and a signer signs it. Curated signs are used where they exist; with AI assist on, AI signs the rest and marks them as AI-generated.
      </PageHeader>
      <Suspense
        fallback={
          <div className="grid gap-6 lg:grid-cols-12 lg:gap-x-8" aria-hidden="true">
            <Skeleton className="h-96 lg:col-span-5" />
            <Skeleton className="aspect-[480/420] lg:col-span-7" />
          </div>
        }
      >
        <TextToSign />
      </Suspense>
    </>
  );
}
