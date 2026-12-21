import type { Metadata } from "next";
import { PageHeader } from "@/components/ui/primitives";
import { Practice } from "@/features/practice/Practice";

export const metadata: Metadata = { title: "Practice" };

export default function Page() {
  return (
    <>
      <PageHeader title="Practice">
        New to signing? Pick a sign, watch it, then try it on camera. You get specific, friendly corrections on your handshape, position and movement.
      </PageHeader>
      <Practice />
    </>
  );
}
