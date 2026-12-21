import type { Metadata } from "next";
import { PageHeader } from "@/components/ui/primitives";
import { SignToText } from "@/features/recognition/SignToText";

export const metadata: Metadata = { title: "Sign to Text" };

export default function Page() {
  return (
    <>
      <PageHeader title="Sign to Text">
        Show one of six supported handshapes to the camera. The result appears once it has been stable for about two-thirds of a second.
      </PageHeader>
      <SignToText />
    </>
  );
}
