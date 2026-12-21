import type { Metadata } from "next";
import { PageHeader } from "@/components/ui/primitives";
import { HistoryView } from "@/features/history/HistoryView";

export const metadata: Metadata = { title: "History" };

export default function Page() {
  return (
    <>
      <PageHeader title="History">
        Recent recognitions, corrections and lookups from the local SQLite database. Only labels and scores are kept. No video or images are ever stored.
      </PageHeader>
      <HistoryView />
    </>
  );
}
