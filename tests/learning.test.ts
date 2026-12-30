import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { signImages } from "@/animation/sign-images";
import images from "@/animation/sign-images.json" with { type: "json" };
import { SIGN_CLIPS } from "@/animation/timelines/signs";
import { badges, currentStreak, dayKey, lastWeek, lessons, longestStreak, nextLesson, nextSign, signUses } from "@/features/learning/progress";
import type { HistoryRow } from "@/lib/api-types";

const row = (r: Partial<HistoryRow>): HistoryRow => ({ id: 1, event_type: "recognition", predicted_label: null, confidence: null, corrected_label: null, input_text: null, classifier: null, created_at: "2026-01-01 10:00:00", ...r });

describe("learning streak", () => {
  it("counts days in a row, across a month end", () => {
    assert.equal(currentStreak(new Set(["2026-02-27", "2026-02-28", "2026-03-01"]), "2026-03-01"), 3);
  });
  it("stays alive when only today is missing, and ends after a full missed day", () => {
    const days = new Set(["2026-05-01", "2026-05-02"]);
    assert.equal(currentStreak(days, "2026-05-03"), 2);
    assert.equal(currentStreak(days, "2026-05-04"), 0);
  });
  it("is zero without activity", () => {
    assert.equal(currentStreak(new Set(), "2026-05-04"), 0);
    assert.equal(longestStreak(new Set()), 0);
  });
  it("finds the longest run", () => {
    assert.equal(longestStreak(new Set(["2026-01-01", "2026-01-02", "2026-01-03", "2026-01-10"])), 3);
  });
  it("lists the last seven days, oldest first", () => {
    const w = lastWeek(new Set(["2026-01-02"]), "2026-01-03");
    assert.deepEqual([w.length, w[0].key, w[6].key, w[5].active, w[6].active], [7, "2025-12-28", "2026-01-03", true, false]);
  });
  it("uses the local date", () => assert.equal(dayKey(new Date(2026, 0, 5, 23, 59)), "2026-01-05"));
});

describe("sign usage from history", () => {
  it("counts signs from both directions and links them to animations", () => {
    const uses = signUses([
      row({ event_type: "text_to_sign", predicted_label: "please help" }),
      row({ predicted_label: "Thank you", classifier: "dynamic" }),
      row({ event_type: "text_to_sign", predicted_label: "thank-you" }),
      row({ predicted_label: "five" }),
    ]);
    assert.deepEqual(uses.map((u) => [u.id, u.count]), [["please", 1], ["help", 1], ["thank-you", 2], ["num-5", 1]]);
    assert.ok(uses.every((u) => u.clipId));
  });
  it("uses the correction, and skips unrecognised results", () => {
    const uses = signUses([row({ predicted_label: "one", corrected_label: "two" }), row({ predicted_label: "unknown" }), row({ predicted_label: "F" }), row({ event_type: "text_to_sign", predicted_label: null })]);
    assert.deepEqual(uses.map((u) => u.id), ["num-2"]);
  });
  it("keeps a sign without an animation, without linking it to another one", () => {
    const [u] = signUses([row({ predicted_label: "What_is_your_name", classifier: "dynamic" })]);
    assert.equal(u.label, "What is your name");
    assert.equal(u.clipId, undefined);
    assert.equal(signUses([row({ predicted_label: "WATER" })])[0].label, "Water");
  });
  it("does not confuse the sign I with the letter I", () => {
    assert.equal(signUses([row({ predicted_label: "I_me", classifier: "dynamic" })])[0].clipId, "me");
    assert.equal(signUses([row({ predicted_label: "I" })]).length, 0);
  });
});

describe("badges", () => {
  it("start locked and unlock at their goal", () => {
    const none = badges({ practised: 0, learned: 0, streak: 0, favourites: 0, translations: 0 });
    assert.ok(none.every((b) => b.have < b.goal));
    const some = badges({ practised: 10, learned: 0, streak: 7, favourites: 0, translations: 24 });
    assert.deepEqual(some.filter((b) => b.have >= b.goal).map((b) => b.id), ["first-sign", "explorer", "week-streak"]);
  });
});

describe("lessons", () => {
  const learned = { best: 90, attempts: 1 };
  const all = lessons(SIGN_CLIPS, {});
  const greeting = all.find((l) => l.id === "greeting")!;
  it("cover every animated sign once, and leave out empty categories", () => {
    assert.equal(all.reduce((n, l) => n + l.signs.length, 0), SIGN_CLIPS.length);
    assert.ok(all.every((l) => l.signs.length > 0 && !l.done));
  });
  it("start with greetings, continue a started lesson, and end when all are done", () => {
    assert.equal(nextLesson(all)?.id, "greeting");
    assert.equal(nextLesson(lessons(SIGN_CLIPS, { "num-1": learned }))?.id, "number");
    const done = Object.fromEntries(SIGN_CLIPS.map((c) => [c.id, learned]));
    assert.ok(lessons(SIGN_CLIPS, done).every((l) => l.done));
    assert.equal(nextLesson(lessons(SIGN_CLIPS, done)), null);
  });
  it("a low score does not complete a lesson", () => {
    const tried = Object.fromEntries(greeting.signs.map((c) => [c.id, { best: 79, attempts: 3 }]));
    const l = lessons(SIGN_CLIPS, tried).find((x) => x.id === "greeting")!;
    assert.deepEqual([l.practised, l.learned, l.done], [greeting.signs.length, 0, false]);
  });
  it("the next sign is the following unlearned one, going round the end", () => {
    const [a, b] = greeting.signs;
    const last = greeting.signs.at(-1)!;
    assert.equal(nextSign(greeting, {}, a.id)?.id, b.id);
    assert.equal(nextSign(greeting, { [a.id]: learned }, last.id)?.id, b.id);
    assert.equal(nextSign({ signs: [a] }, {}, a.id), null);
  });
});

describe("sign pictures", () => {
  it("exist for every sign and were drawn from its current animation", () => {
    const signs = images.signs as Record<string, { hash: string }>;
    for (const c of SIGN_CLIPS) {
      const img = signImages(c.id);
      assert.ok(img, `${c.id}: run node scripts/render-sign-images.mjs`);
      for (const f of [img.still, img.strip]) assert.ok(existsSync(`public${f}`), f);
      assert.equal(signs[c.id].hash, createHash("sha256").update(JSON.stringify(c.keyframes)).digest("hex").slice(0, 16), `${c.id} changed: run node scripts/render-sign-images.mjs`);
    }
  });
});
