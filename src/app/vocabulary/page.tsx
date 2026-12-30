import type { Metadata } from "next";
import { BookOpen } from "lucide-react";
import { Suspense } from "react";
import { CardsSkeleton, PageHeader } from "@/components/ui/primitives";
import { VocabularyBrowser } from "@/features/vocabulary/VocabularyBrowser";

export const metadata: Metadata = { title: "Vocabulary" };

export default function Page() {
  return (
    <>
      <PageHeader icon={BookOpen} title="Vocabulary">
        Everything SignBridge can sign or recognise, with the review status of each animation. Unverified content is a prototype demonstration, not a claim of correct ISL.
      </PageHeader>
      <Suspense fallback={<CardsSkeleton />}>
        <VocabularyBrowser />
      </Suspense>
    </>
  );
}
