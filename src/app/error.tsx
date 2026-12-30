"use client";

import { useEffect } from "react";
import { RotateCcw } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { LinkButton } from "@/components/ui/link-button";
import { Button } from "@/components/ui/primitives";

/** Shown in place of a page that failed. The navigation keeps working. */
export default function PageError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <EmptyState
      className="py-16"
      title="This page stopped working"
      actions={
        <>
          <Button variant="primary" icon={RotateCcw} onClick={() => retry()}>
            Try again
          </Button>
          <LinkButton href="/" variant="secondary">
            Go to the dashboard
          </LinkButton>
        </>
      }
    >
      Nothing you saved is lost. Try again, or reload the page if it keeps happening.
    </EmptyState>
  );
}
