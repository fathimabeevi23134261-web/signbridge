import type { Metadata } from "next";
import Link from "next/link";
import { BookOpen, Camera, CircleCheck, Hand, Info, Languages, ShieldCheck, TriangleExclamationPoint, Type, type LucideIcon } from "lucide-react";
import { Suspense } from "react";
import { LinkButton } from "@/components/ui/link-button";
import { PageHeader } from "@/components/ui/primitives";
import { AboutVocabularyStats } from "@/components/VocabularyCounts";

export const metadata: Metadata = { title: "About, limitations & privacy" };

const SECTIONS: { id: string; title: string; icon: LucideIcon }[] = [
  { id: "purpose", title: "Project purpose", icon: BookOpen },
  { id: "sign-to-text", title: "How Sign to Text works", icon: Hand },
  { id: "text-to-sign", title: "How Text to Sign works", icon: Type },
  { id: "privacy", title: "Privacy and local processing", icon: ShieldCheck },
  { id: "vocabulary", title: "Supported vocabulary", icon: Camera },
  { id: "limitations", title: "Limitations", icon: TriangleExclamationPoint },
  { id: "validation", title: "Validation and prototype status", icon: CircleCheck },
];

function Section({ id, children }: { id: string; children: React.ReactNode }) {
  const s = SECTIONS.find((x) => x.id === id)!;
  return (
    <section id={id} aria-labelledby={`${id}-h`} className="scroll-mt-24 card p-6 sm:p-7">
      <h2 id={`${id}-h`} className="flex items-center gap-3 text-xl font-semibold text-ink">
        <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-primary-soft text-primary">
          <s.icon aria-hidden="true" size={20} />
        </span>
        {s.title}
      </h2>
      <div className="mt-4 space-y-3 leading-relaxed text-ink-2">{children}</div>
    </section>
  );
}

function Steps({ items }: { items: string[] }) {
  return (
    <ol className="grid gap-2 sm:grid-cols-2">
      {items.map((t, i) => (
        <li key={t} className="flex gap-3 rounded-2xl bg-subtle p-4 text-[0.95rem]">
          <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-[image:var(--brand)] text-xs font-semibold text-white">{i + 1}</span>
          <span>{t}</span>
        </li>
      ))}
    </ol>
  );
}

export default function Page() {
  return (
    <>
      <PageHeader icon={Info} title="What SignBridge is, and what it is not">
        A final-year Computer Science prototype that demonstrates two limited communication flows between a hearing person and a person who uses Indian Sign Language (ISL).
      </PageHeader>

      <div className="grid gap-10 lg:grid-cols-12">
        <nav aria-label="On this page" className="hidden lg:col-span-3 lg:block">
          <ul className="sticky top-8 space-y-1">
            {SECTIONS.map((s) => (
              <li key={s.id}>
                <a href={`#${s.id}`} className="flex items-center gap-2.5 rounded-[10px] px-3 py-2 text-sm font-medium text-ink-2 transition-colors hover:bg-primary-soft hover:text-primary">
                  <s.icon aria-hidden="true" size={16} className="shrink-0" />
                  {s.title}
                </a>
              </li>
            ))}
          </ul>
        </nav>

        <div className="stagger space-y-5 lg:col-span-9">
          <Section id="purpose">
            <p>
              SignBridge explores whether a small, honest, fully local tool can support simple exchanges: a signer shows a handshape and it appears as text; a hearing person types a word and sees it signed by an avatar. It is
              designed for demonstration and evaluation, not for everyday interpretation.
            </p>
            <div className="flex flex-wrap gap-2 pt-1">
              <LinkButton href="/sign-to-text" icon={Camera}>
                Try Sign to Text
              </LinkButton>
              <LinkButton href="/text-to-sign" icon={Languages} variant="secondary">
                Try Text to Sign
              </LinkButton>
            </div>
          </Section>

          <Section id="sign-to-text">
            <Steps
              items={[
                "The webcam frame is read in memory by the browser.",
                "MediaPipe Hand Landmarker finds 21 points per hand, on this computer.",
                "Points are normalised relative to the wrist and palm size.",
                "MediaPipe Pose Landmarker finds the nose and shoulders, so that a sign at the chin differs from one at the chest.",
                "Small trained models score ISL words, whole sentences, letters and numbers, each on its own. You can also use handshape rules or a model trained on your own samples.",
                "A held sign must pass a confidence threshold and a stability check. A word or sentence is read when the hands rest.",
                "The text is shown, can be spoken or corrected, and is logged in the history.",
              ]}
            />
            <p className="text-sm">If the best score is below the threshold, or two signs score too closely, the app says “Not recognised” instead of guessing. For words and sentences it then offers its closest matches to tap.</p>
            <p className="text-sm">
              The words were learned from{" "}
              <a href="https://zenodo.org/records/4010759" className="font-semibold text-primary underline-offset-2 hover:underline">
                INCLUDE
              </a>{" "}
              (AI4Bharat) and the sentences from{" "}
              <a href="https://data.mendeley.com/datasets/kcmpdxky7p/1" className="font-semibold text-primary underline-offset-2 hover:underline">
                ISL-CSLTR
              </a>{" "}
              (Elakkiya R, Natarajan B), both licensed under CC BY 4.0. Only hand and body positions were used. The{" "}
              <a href="/isl-100-words-100-sentences.pdf" className="font-semibold text-primary underline-offset-2 hover:underline">
                guide (PDF)
              </a>{" "}
              shows every sign.
            </p>
          </Section>

          <Section id="text-to-sign">
            <Steps
              items={[
                "Typed text is normalised (lower case, punctuation removed).",
                "Curated phrases are matched first, then single words.",
                "Each match maps to a sign clip made of keyframes.",
                "A 3D signer (three.js, rendered on this device) plays the clips in sequence, with jointed fingers and a camera you can turn. A 2D SVG signer remains as a fallback.",
              ]}
            />
            <p className="text-sm">Words outside the vocabulary are reported as not available. They are never replaced by another sign.</p>
            <p className="text-sm">
              The signer:{" "}
              <a href="https://sketchfab.com/3d-models/free-stylized-cartoon-girl-rigged-character-dcaa822909ae4e04ad7eb85bc371a8c4" className="font-semibold text-primary underline-offset-2 hover:underline">
                Free Stylized Cartoon Girl Rigged Character
              </a>{" "}
              by Canino3d, licensed under{" "}
              <a href="http://creativecommons.org/licenses/by/4.0/" className="font-semibold text-primary underline-offset-2 hover:underline">
                CC BY 4.0
              </a>
              , modified for this app.
            </p>
          </Section>

          <Section id="privacy">
            <ul className="list-disc space-y-1.5 pl-5">
              <li>Webcam frames are analysed in memory and discarded. No video, images or audio are recorded or stored.</li>
              <li>The hand model, its runtime and the fonts are served from this app’s own folder. No CDN or analytics is used.</li>
              <li>
                <b>AI assist</b> (on by default, switch on each page) sends data to Google Gemini only when you use an AI feature: your typed text, a voice recording when you press Speak, or 8 still camera frames when you press Check my sign on the Practice page. Sign to Text never uses it. Turn it off to keep everything on this device.
              </li>
              <li>
                History, corrections and training samples (numbers describing landmarks, not pictures) are stored in the app’s own Supabase database when one is connected, otherwise in <code className="font-mono text-sm">data/signbridge.db</code> on this computer. You can clear them at any time.
              </li>
              <li>The camera switches off when you leave the Sign to Text page or press Stop.</li>
              <li>Speech output uses the browser’s speech engine. Most system voices are local, but some browsers offer network voices; check this on the demo computer if it matters.</li>
            </ul>
          </Section>

          <Section id="vocabulary">
            <dl className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              {/* counts are read from the local SQLite database on each request */}
              <Suspense fallback={[0, 1, 2, 3].map((i) => <div key={i} className="h-28 rounded-[var(--radius)] bg-canvas" aria-hidden="true" />)}>
                <AboutVocabularyStats />
              </Suspense>
            </dl>
            <p className="text-sm">
              Browse every entry, with its review status, on the{" "}
              <Link href="/vocabulary" className="font-semibold text-primary underline-offset-2 hover:underline">
                Vocabulary
              </Link>{" "}
              page.
            </p>
          </Section>

          <Section id="limitations">
            <ul className="list-disc space-y-1.5 pl-5">
              <li>It is not an interpreter and does not translate ISL conversations. It handles one sign, phrase or short sentence at a time.</li>
              <li>
                The built-in recogniser works on this device and knows a fixed list of ISL words, sentences, letters and numbers. A sentence is recognised as a whole, only as it was recorded. It does not understand facial expression, spatial grammar or free signing.
              </li>
              <li>
                On the Practice page, <b>AI assist</b> checks a sign from camera frames taken about 0.3 s apart, so it can see some movement and both hands. Its answer is a model’s guess, not a checked reading, and it can be wrong.
              </li>
              <li>
                Without AI assist, typed English is signed in typed order using the curated words and phrases, and words outside that vocabulary are skipped. This order is not ISL grammar. With AI assist, the text is reordered
                towards ISL gloss order and missing words get AI-generated signs. No signer has checked that order or those signs.
              </li>
              <li>Accuracy depends on lighting, distance, camera quality and the person signing.</li>
              <li>The handshape labels (“One” to “Five”, “Good”) name the recogniser’s classes; they need confirmation against an ISL reference before being presented as ISL signs.</li>
            </ul>
          </Section>

          <Section id="validation">
            <p>
              Sign animations are <strong className="text-ink">unverified prototype content</strong> unless the Vocabulary page marks them as reviewed, with a named reference or reviewer. The status is shown wherever a
              sign plays.
            </p>
            <p>
              Each animation should be checked against a reliable ISL source, such as the dictionary published by the Indian Sign Language Research and Training Centre (ISLRTC), or reviewed by an ISL-competent person.
            </p>
            <p>
              Recognition accuracy is measured, not assumed: record labelled samples and run leave-one-session-out evaluation on the{" "}
              <Link href="/evaluation" className="font-semibold text-primary underline-offset-2 hover:underline">
                Evaluation
              </Link>{" "}
              page, which reports precision, recall, F1 and a confusion matrix.
            </p>
          </Section>
        </div>
      </div>
    </>
  );
}
