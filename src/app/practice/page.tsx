import type { Metadata } from "next";
import { Suspense } from "react";
import { PageHeader, Skeleton } from "@/components/ui/primitives";
import { Practice } from "@/features/practice/Practice";

export const metadata: Metadata = { title: "Learn ISL" };

export default function Page() {
  return (
    <>
      <PageHeader title="Learn Indian Sign Language">
        New to signing? Pick a sign, watch it, then try it on camera. You get specific, friendly corrections on your handshape, position and movement.
      </PageHeader>
      <Suspense fallback={<Skeleton className="h-96 w-full" />}>
        <Practice />
      </Suspense>
    </>
  );
}
