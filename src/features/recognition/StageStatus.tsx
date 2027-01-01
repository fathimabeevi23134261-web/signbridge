import { Camera, CameraOff, Check, CircleCheck, CircleQuestionMark, Hand, EyeOff, LoaderCircle, ScanLine, TriangleExclamationPoint, Type, type LucideIcon } from "lucide-react";
import { stepsDone, type Stage } from "./stage";

const TINT = {
  neutral: "bg-subtle text-ink-2",
  primary: "bg-primary-soft text-primary",
  ok: "bg-ok-soft text-ok",
  warn: "bg-warn-soft text-warn",
  bad: "bg-bad-soft text-bad",
};

const VIEW: Record<Stage, { icon: LucideIcon; tone: keyof typeof TINT; title: string; words: string; letters: string }> = {
  inactive: { icon: CameraOff, tone: "neutral", title: "Camera inactive", words: "Start the camera to translate signs.", letters: "Start the camera to read letters and numbers." },
  starting: { icon: LoaderCircle, tone: "primary", title: "Camera starting", words: "Allow the camera if your browser asks. The hand model takes a few seconds the first time.", letters: "Allow the camera if your browser asks. The hand model takes a few seconds the first time." },
  unavailable: { icon: TriangleExclamationPoint, tone: "bad", title: "Recognition unavailable", words: "The camera or a model did not start. The camera panel says what to do.", letters: "The camera or a model did not start. The camera panel says what to do." },
  detecting: { icon: Hand, tone: "primary", title: "Detecting hands", words: "Bring your hands into the frame.", letters: "Bring your hand into the frame, palm toward the camera." },
  "no-hand": { icon: EyeOff, tone: "warn", title: "No hand detected", words: "Sit an arm’s length away, in even light, with both hands in view.", letters: "Hold your hand inside the frame, in even light." },
  ready: { icon: Hand, tone: "ok", title: "Hands found", words: "Make one sign, then pause or drop your hands.", letters: "Hold the letter or number still." },
  recognising: { icon: ScanLine, tone: "primary", title: "Recognising signs", words: "Following your movement. It is read when your hands rest.", letters: "Checking that several frames agree." },
  recognised: { icon: CircleCheck, tone: "ok", title: "Sign recognised", words: "Written to your text. Sign the next one when you are ready.", letters: "Written to your text. Show the next one when you are ready." },
  unsure: { icon: CircleQuestionMark, tone: "warn", title: "Not sure about that one", words: "Nothing was written. Try again, a little slower.", letters: "Nothing was written. Adjust your hand and hold it still." },
};

/** Where signing a sentence needs other advice than signing one word. */
const SENTENCES: Partial<Record<Stage, string>> = {
  ready: "Sign one whole sentence without stopping, then drop your hands.",
  recognised: "Written to your text. Sign the next sentence when you are ready.",
};

const STEPS: [string, LucideIcon][] = [
  ["Camera", Camera],
  ["Hands", Hand],
  ["Reading", ScanLine],
  ["Text", Type],
];

/** Live state of the recognition, straight from the camera, the hand tracker and the models. */
export function StageStatus({ stage, reading, detail }: { stage: Stage; reading: "words" | "sentences" | "letters"; detail?: string }) {
  const v = VIEW[stage];
  const done = stepsDone(stage);
  const busy = stage === "starting" || stage === "detecting" || stage === "recognising";
  return (
    <section aria-label="Recognition status" data-stage={stage} className="card flex flex-wrap items-center gap-x-6 gap-y-4 p-4 sm:p-5">
      <div className="flex min-w-[15rem] flex-1 items-center gap-4">
        <span key={stage} className={`flex size-12 shrink-0 animate-pop items-center justify-center rounded-2xl ${TINT[v.tone]}`}>
          <v.icon aria-hidden="true" size={23} className={stage === "starting" ? "animate-spin motion-reduce:animate-none" : ""} />
        </span>
        <div className="min-w-0">
          <p className="flex items-center gap-2.5 font-display text-lg font-semibold leading-tight text-ink">
            {v.title}
            {stage === "recognising" && (
              <span aria-hidden="true" className="flex h-4 items-center gap-[3px] text-primary">
                {[0, 1, 2, 3].map((i) => (
                  <span key={i} className="h-full w-[3px] animate-wave-bar rounded-full bg-current" style={{ animationDelay: `${i * 120}ms` }} />
                ))}
              </span>
            )}
          </p>
          <p className="mt-0.5 text-sm leading-snug text-ink-3">{detail ?? (reading === "sentences" ? (SENTENCES[stage] ?? v.words) : v[reading])}</p>
        </div>
      </div>
      <ol className="flex w-full items-center" aria-label="Steps">
        {STEPS.map(([label, I], i) => {
          const isDone = i < done;
          const now = i === done && busy;
          return (
            <li key={label} className={`flex items-center ${i > 0 ? "flex-1" : ""}`}>
              {i > 0 && <span aria-hidden="true" className={`mb-5 h-0.5 min-w-3 flex-1 rounded-full transition-colors duration-300 ${isDone ? "bg-success" : "bg-line-strong"}`} />}
              <span className="flex flex-col items-center gap-1 px-1.5">
                <span
                  className={`flex size-8 items-center justify-center rounded-full transition-colors duration-300 ${isDone ? "bg-success text-[#06291a]" : now ? "bg-primary text-on-primary" : "bg-subtle text-ink-3"}`}
                >
                  {isDone ? <Check aria-hidden="true" size={16} strokeWidth={2.5} /> : <I aria-hidden="true" size={15} />}
                </span>
                <span className="text-xs font-medium text-ink-2">
                  {label}
                  <span className="sr-only">{isDone ? ", done" : now ? ", working" : ", waiting"}</span>
                </span>
              </span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
