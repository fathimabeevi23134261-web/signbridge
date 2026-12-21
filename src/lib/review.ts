// Validation of an ISL review submission. Pure, so it is unit-tested and
// shared by the API route. A sign may only be marked reviewed when the
// submission names WHERE the check came from: a citable reference (for
// example an ISLRTC dictionary entry) and/or the person who reviewed it.

export interface ReviewInput {
  validation_status: "verified" | "unverified";
  reference_note: string;
  reference_source: string;
  reviewed_by: string;
}

const clean = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

export function parseReview(body: unknown): { ok: true; value: ReviewInput } | { ok: false; error: string } {
  if (!body || typeof body !== "object") return { ok: false, error: "Invalid JSON body" };
  const b = body as Record<string, unknown>;
  const status = b.validation_status;
  if (status !== "verified" && status !== "unverified") return { ok: false, error: "validation_status must be 'verified' or 'unverified'" };
  const value: ReviewInput = {
    validation_status: status,
    reference_note: clean(b.reference_note, 1000),
    reference_source: clean(b.reference_source, 500),
    reviewed_by: clean(b.reviewed_by, 200),
  };
  if (status === "verified" && value.reference_source.length < 3 && value.reviewed_by.length < 3) {
    return { ok: false, error: "To mark a sign as reviewed, name the reference source (e.g. an ISLRTC dictionary entry) or the ISL reviewer" };
  }
  return { ok: true, value };
}
