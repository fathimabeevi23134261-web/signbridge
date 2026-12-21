import type { Metadata } from "next";
import { PageHeader } from "@/components/ui/primitives";
import { SignToText } from "@/features/recognition/SignToText";

export const metadata: Metadata = { title: "Sign to Text" };

export default function Page() {
  return (
    <>
      <PageHeader title="Sign to Text">
        Sign to the camera. With AI assist on, any sign is read automatically; without it, six handshapes are recognised on this device.
      </PageHeader>
      <SignToText />
    </>
  );
}
