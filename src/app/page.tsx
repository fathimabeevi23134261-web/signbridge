import { Suspense } from "react";
import { HomeVocabularyLine } from "@/components/VocabularyCounts";
import { Dashboard } from "@/features/dashboard/Dashboard";

export default function Home() {
  return (
    <Dashboard
      vocabularyLine={
        // counts are read from the local SQLite database on each request
        <Suspense fallback="A limited, curated vocabulary, each sign labelled with its review status. Not a replacement for a qualified interpreter.">
          <HomeVocabularyLine />
        </Suspense>
      }
    />
  );
}
