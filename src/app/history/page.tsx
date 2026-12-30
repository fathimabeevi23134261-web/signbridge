import type { Metadata } from "next";
import { Clock } from "lucide-react";
import { PageHeader } from "@/components/ui/primitives";
import { HistoryView } from "@/features/history/HistoryView";

export const metadata: Metadata = { title: "History" };

export default function Page() {
  return (
    <>
      <PageHeader icon={Clock} title="History">
        Your translations, streak and achievements. Only labels and scores are kept. No video or images are ever stored.
      </PageHeader>
      <HistoryView />
    </>
  );
}
