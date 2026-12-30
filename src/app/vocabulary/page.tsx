import type { Metadata } from "next";
import { Suspense } from "react";
import { PageHeader, Skeleton } from "@/components/ui/primitives";
import { VocabularyBrowser } from "@/features/vocabulary/VocabularyBrowser";

export const metadata: Metadata = { title: "Vocabulary" };

export default function Page() {
  return (
    <>
      <PageHeader title="Vocabulary">
        Everything SignBridge can sign or recognise, with the review status of each animation. Unverified content is a prototype demonstration, not a claim of correct ISL.
      </PageHeader>
      <Suspense fallback={<Skeleton className="h-96 w-full" />}>
        <VocabularyBrowser />
      </Suspense>
    </>
  );
}
