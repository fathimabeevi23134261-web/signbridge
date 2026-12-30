import type { Metadata } from "next";
import { ChartNoAxesColumn } from "lucide-react";
import { PageHeader } from "@/components/ui/primitives";
import { Evaluation } from "@/features/recognition/Evaluation";

export const metadata: Metadata = { title: "Evaluation" };

export default function Page() {
  return (
    <>
      <PageHeader icon={ChartNoAxesColumn} title="Evaluation">
        Record labelled landmark samples, train the optional kNN classifier, and measure per-class precision, recall and F1 with session-aware testing.
      </PageHeader>
      <Evaluation />
    </>
  );
}
