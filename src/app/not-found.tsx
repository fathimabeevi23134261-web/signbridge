import type { Metadata } from "next";
import { EmptyState } from "@/components/ui/empty-state";
import { LinkButton } from "@/components/ui/link-button";

export const metadata: Metadata = { title: "Page not found" };

export default function NotFound() {
  return (
    <EmptyState
      className="py-16"
      hand="flat"
      title="There is no page here"
      actions={
        <>
          <LinkButton href="/">Go to the dashboard</LinkButton>
          <LinkButton href="/vocabulary" variant="secondary">
            Look up a sign
          </LinkButton>
        </>
      }
    >
      The address may be mistyped, or the page may have moved.
    </EmptyState>
  );
}
