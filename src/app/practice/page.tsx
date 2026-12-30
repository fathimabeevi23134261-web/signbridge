import type { Metadata } from "next";
import { GraduationCap } from "lucide-react";
import { Suspense } from "react";
import { CardsSkeleton, PageHeader } from "@/components/ui/primitives";
import { Practice } from "@/features/practice/Practice";

export const metadata: Metadata = { title: "Learn ISL" };

export default function Page() {
  return (
    <>
      <PageHeader icon={GraduationCap} title="Learn Indian Sign Language">
        New to signing? Open a lesson, watch a sign, then try it on camera. You get specific corrections on your handshape, position and movement.
      </PageHeader>
      <Suspense fallback={<CardsSkeleton />}>
        <Practice />
      </Suspense>
    </>
  );
}
