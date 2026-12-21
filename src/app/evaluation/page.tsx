import type { Metadata } from "next";
import { PageHeader } from "@/components/ui/primitives";
import { Evaluation } from "@/features/recognition/Evaluation";

export const metadata: Metadata = { title: "Evaluation" };

export default function Page() {
  return (
    <>
      <PageHeader title="Evaluation">
        Record labelled landmark samples, train the optional kNN classifier, and measure per-class precision, recall and F1 with session-aware testing.
      </PageHeader>
      <Evaluation />
    </>
  );
}
