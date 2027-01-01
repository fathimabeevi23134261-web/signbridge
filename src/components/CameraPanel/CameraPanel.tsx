"use client";

import Link from "next/link";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import type { HandLandmarker, PoseLandmarker } from "@mediapipe/tasks-vision";
import { Camera, CameraOff, Eye, EyeOff, FlipHorizontal2, Hand, LoaderCircle, ShieldCheck, SwitchCamera, TriangleExclamationPoint } from "lucide-react";
import { HAND_CONNECTIONS } from "@/features/recognition/connections";
import { loadHandLandmarker, loadPoseLandmarker } from "@/features/recognition/landmarker";
import type { Pt3 } from "@/features/recognition/features";
import { Button } from "@/components/ui/primitives";

export interface DetectedHand {
  landmarks: Pt3[];
  /** Metric 3D landmarks (MediaPipe worldLandmarks), when the model provides them. */
  world?: Pt3[];
  handedness: "Left" | "Right";
  score: number;
}
export interface FrameResult {
  hands: DetectedHand[];
  aspect: number;
  inferenceMs: number;
  /** Nose, left and right shoulder, on the frames where the body was read. */
  body?: { x: number; y: number }[] | null;
}

export type CameraStatus = "idle" | "requesting" | "loading-model" | "running" | "denied" | "no-camera" | "in-use" | "unsupported" | "error";

/** The shoulders hardly move while signing, so reading them now and then is enough. */
const BODY_INTERVAL_MS = 500;
const SAMPLE_INTERVAL_MS = 40; // up to ~25 processed frames per second: a clear sign settles in a few frames

// Frames are read from the <video> element in memory, passed to the local
// model, and discarded. Nothing is recorded or stored here. (AI assist, when on, takes its own still frames.)
export function CameraPanel({
  onFrame,
  onStatus,
  onHands,
  highlight,
  scanning = false,
  overlay,
  subtitle,
  videoRef: externalVideoRef,
  readBody = false,
}: {
  onFrame: (r: FrameResult | null) => void;
  onStatus?: (s: CameraStatus) => void;
  /** How many hands the tracker sees. Called only when the number changes. */
  onHands?: (count: number) => void;
  /** Colour of the glowing frame. */
  highlight?: "ok" | "warn" | "active" | null;
  /** Show the moving scan line: only while something is really being looked for or read. */
  scanning?: boolean;
  overlay?: ReactNode;
  /** Caption shown at the bottom centre of the video, like movie subtitles. */
  subtitle?: ReactNode;
  /** Receives the <video> element, so a parent can grab still frames (AI features). */
  videoRef?: RefObject<HTMLVideoElement | null>;
  /** Also find the nose and shoulders. */
  readBody?: boolean;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  // "user" = front (selfie) camera; "environment" = back camera, for pointing the phone at a signer
  const [facing, setFacing] = useState<"user" | "environment">("user");
  const [cameraCount, setCameraCount] = useState(0);
  useEffect(() => {
    if (externalVideoRef) externalVideoRef.current = videoRef.current;
  });
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const onFrameRef = useRef(onFrame);
  const showLandmarksRef = useRef(true);
  const readBodyRef = useRef(readBody);
  // `active` is the user's intent; the effect below owns the stream.
  const [active, setActive] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [status, setStatus] = useState<CameraStatus>("idle");
  const [errorText, setErrorText] = useState("");
  const [mirror, setMirror] = useState(true);
  const [showLandmarks, setShowLandmarks] = useState(true);
  const [hands, setHands] = useState(0);
  const [stats, setStats] = useState({ ms: 0, fps: 0 });
  const onStatusRef = useRef(onStatus);
  const onHandsRef = useRef(onHands);

  useEffect(() => {
    onFrameRef.current = onFrame;
    onStatusRef.current = onStatus;
    onHandsRef.current = onHands;
    readBodyRef.current = readBody;
  }, [onFrame, onStatus, onHands, readBody]);
  useEffect(() => {
    showLandmarksRef.current = showLandmarks;
    if (!showLandmarks) {
      const c = canvasRef.current;
      c?.getContext("2d")?.clearRect(0, 0, c.width, c.height);
    }
  }, [showLandmarks]);
  useEffect(() => {
    onStatusRef.current?.(status);
  }, [status]);
  useEffect(() => {
    onHandsRef.current?.(hands);
  }, [hands]);
  // decorative page animation pauses while frames are being processed (globals.css)
  useEffect(() => {
    if (!active) return;
    document.documentElement.dataset.camera = "on";
    return () => {
      delete document.documentElement.dataset.camera;
    };
  }, [active]);

  // Navigating away hides this route (Activity) instead of unmounting it.
  // Reset intent so the camera stays off until the user starts it again.
  useLayoutEffect(() => {
    return () => {
      setActive(false);
      setStatus("idle");
    };
  }, []);

  useEffect(() => {
    if (!active) return;
    const video = videoRef.current!;
    const canvas = canvasRef.current;
    let cancelled = false;
    let raf = 0;
    let stream: MediaStream | null = null;
    let landmarker: HandLandmarker | null = null;

    const start = async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setStatus("unsupported");
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { width: { ideal: 960 }, height: { ideal: 540 }, facingMode: facing },
          audio: false,
        });
      } catch (e) {
        if (cancelled) return;
        const name = e instanceof DOMException ? e.name : "";
        setStatus(name === "NotAllowedError" || name === "SecurityError" ? "denied" : name === "NotFoundError" || name === "OverconstrainedError" ? "no-camera" : name === "NotReadableError" ? "in-use" : "error");
        setErrorText(e instanceof Error ? e.message : String(e));
        return;
      }
      if (cancelled) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      video.srcObject = stream;
      await video.play().catch(() => {});
      navigator.mediaDevices
        .enumerateDevices()
        .then((d) => !cancelled && setCameraCount(d.filter((x) => x.kind === "videoinput").length))
        .catch(() => {});
      setStatus("loading-model");
      try {
        landmarker = await loadHandLandmarker();
      } catch (e) {
        if (cancelled) return;
        setStatus("error");
        setErrorText(`The hand model failed to load (${e instanceof Error ? e.message : String(e)}). Run "npm run setup" to restore the local model files.`);
        return;
      }
      if (cancelled) return;
      setStatus("running");

      let pose: PoseLandmarker | null = null;
      let poseAsked = false;
      let bodyAt = 0;
      let last = 0;
      let frames = 0;
      let msSum = 0;
      let shown = 0; // hand count on screen; a new count must hold for a few frames
      let differs = 0;
      let windowStart = performance.now();
      const loop = () => {
        raf = requestAnimationFrame(loop);
        const now = performance.now();
        if (now - last < SAMPLE_INTERVAL_MS || video.readyState < 2 || !landmarker) return;
        last = now;
        const t0 = performance.now();
        const res = landmarker.detectForVideo(video, now);
        let body: FrameResult["body"] = null;
        if (readBodyRef.current) {
          if (!poseAsked) {
            poseAsked = true;
            // signs are still read without it, only less surely
            loadPoseLandmarker().then((p) => (pose = p), () => {});
          }
          if (pose && now - bodyAt >= BODY_INTERVAL_MS) {
            bodyAt = now;
            const p = pose.detectForVideo(video, now).landmarks[0];
            if (p) body = [p[0], p[11], p[12]];
          }
        }
        const ms = performance.now() - t0;
        const aspect = video.videoWidth / (video.videoHeight || 1);
        const hands: DetectedHand[] = res.landmarks.map((lm, i) => ({
          landmarks: lm,
          world: res.worldLandmarks?.[i],
          handedness: (res.handedness[i]?.[0]?.categoryName as "Left" | "Right") ?? "Right",
          score: res.handedness[i]?.[0]?.score ?? 0,
        }));
        if (showLandmarksRef.current) draw(canvas, video, hands);
        onFrameRef.current({ hands, aspect, inferenceMs: ms, body });
        differs = hands.length === shown ? 0 : differs + 1;
        if (differs >= 3) {
          shown = hands.length;
          differs = 0;
          setHands(shown);
        }
        frames += 1;
        msSum += ms;
        if (now - windowStart > 1000) {
          setStats({ ms: msSum / frames, fps: (frames * 1000) / (now - windowStart) });
          frames = 0;
          msSum = 0;
          windowStart = now;
        }
      };
      raf = requestAnimationFrame(loop);
    };
    start();

    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
      stream?.getTracks().forEach((t) => t.stop());
      video.srcObject = null;
      canvas?.getContext("2d")?.clearRect(0, 0, canvas.width, canvas.height);
      onFrameRef.current(null);
      setHands(0);
    };
  }, [active, attempt, facing]);

  const begin = () => {
    setErrorText("");
    setStatus("requesting");
    setAttempt((a) => a + 1);
    setActive(true);
  };
  const stop = () => {
    setActive(false);
    setStatus("idle");
  };

  const flip = () => {
    const next = facing === "user" ? "environment" : "user";
    setFacing(next);
    // a selfie view reads naturally mirrored; a back-camera view does not
    setMirror(next === "user");
  };

  const live = status === "running" || status === "loading-model";
  const glow = { ok: "border-success shadow-[0_18px_50px_-14px_#42c98a]", warn: "border-[#f0a52b] shadow-[0_18px_50px_-14px_#f0a52b]", active: "border-accent shadow-[0_18px_50px_-14px_#7c5cf0]" };
  const frame = highlight ? glow[highlight] : "border-transparent shadow-card";

  return (
    <section aria-label="Camera" className="card p-2 sm:p-2.5">
      <div className={`relative isolate h-[62svh] max-h-[150vw] min-h-[320px] w-full overflow-hidden rounded-[16px] border-[3px] bg-night sm:h-auto sm:max-h-none sm:aspect-video ${live ? "sm:min-h-0" : "sm:min-h-[23rem]"} transition-[border-color,box-shadow] duration-300 ${frame}`}>
        <video
          ref={videoRef}
          muted
          playsInline
          aria-label="Live camera preview"
          className={`absolute inset-0 h-full w-full object-cover transition-opacity duration-300 ${mirror ? "-scale-x-100" : ""} ${live ? "opacity-100" : "opacity-0"}`}
        />
        <canvas ref={canvasRef} aria-hidden="true" className={`pointer-events-none absolute inset-0 h-full w-full object-cover ${mirror ? "-scale-x-100" : ""}`} />
        {status === "running" && scanning && (
          <div aria-hidden="true" className="pointer-events-none absolute inset-0 animate-scan motion-reduce:hidden">
            <div className="h-14 -translate-y-full border-b-2 border-[#b9a8ff] bg-gradient-to-t from-[#7c5cf0]/45 to-transparent" />
          </div>
        )}
        {status === "running" && overlay}
        {status === "running" && subtitle && (
          <div className="pointer-events-none absolute inset-x-0 bottom-0 flex justify-center px-3 pb-4 sm:pb-6" aria-live="polite" aria-atomic="true">
            <p className="max-w-[92%] rounded-md bg-black/70 px-3 py-1.5 text-center font-display text-xl font-semibold leading-snug text-white [text-shadow:0_1px_2px_rgba(0,0,0,0.9)] sm:text-2xl">
              {subtitle}
            </p>
          </div>
        )}
        {!live && <CameraEmptyState status={status} errorText={errorText} onStart={begin} />}
        {status === "loading-model" && (
          <div className="absolute inset-0 flex items-center justify-center bg-night/70 animate-fade" role="status">
            <p className="flex items-center gap-2.5 rounded-full bg-surface/95 px-4 py-2 text-sm font-semibold text-ink">
              <LoaderCircle aria-hidden="true" size={18} className="animate-spin text-primary motion-reduce:animate-none" />
              Loading the hand model from this computer…
            </p>
          </div>
        )}
        {live && (
          // No blur here: it would be redrawn with every video frame. The scan line only moves (transform).
          <div className="pointer-events-none absolute inset-x-4 top-4 flex items-start justify-between gap-3 text-sm font-semibold text-white">
            <p className="flex items-center gap-2 rounded-full bg-[#150c33]/85 px-3.5 py-1.5">
              <span aria-hidden="true" className="size-2.5 rounded-full bg-[#ff5d73]" />
              Live
            </p>
            {status === "running" && (
              <p role="status" className={`flex items-center gap-2 rounded-full px-3.5 py-1.5 ${hands ? "bg-success text-[#06291a]" : "bg-[#150c33]/85"}`}>
                <Hand aria-hidden="true" size={16} />
                {hands === 0 ? "No hands in view" : hands === 1 ? "1 hand in view" : `${hands} hands in view`}
              </p>
            )}
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-2 pb-1 pt-3">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-3" role="status" aria-live="polite">
          <span className="flex items-center gap-1.5">
            <span aria-hidden="true" className={`size-2 rounded-full ${live ? "bg-success" : status === "idle" || status === "requesting" ? "bg-ink-3" : "bg-bad"}`} />
            Camera <b className="font-semibold text-ink">{CAMERA_LABEL[status]}</b>
          </span>
          {status === "running" && (
            <>
              <span className="flex items-center gap-1.5">
                <ShieldCheck aria-hidden="true" size={14} className="text-ok" />
                Video is not recorded
              </span>
              <span className="font-mono">
                {stats.ms.toFixed(0)} ms · {stats.fps.toFixed(0)} fps
              </span>
            </>
          )}
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-1">
          <Button size="sm" variant="ghost" icon={showLandmarks ? Eye : EyeOff} aria-pressed={showLandmarks} onClick={() => setShowLandmarks((s) => !s)}>
            Landmarks {showLandmarks ? "on" : "off"}
          </Button>
          <Button size="sm" variant="ghost" icon={FlipHorizontal2} aria-pressed={mirror} onClick={() => setMirror((m) => !m)}>
            Mirror view {mirror ? "on" : "off"}
          </Button>
          {active && cameraCount > 1 && (
            <Button size="sm" variant="ghost" icon={SwitchCamera} onClick={flip}>
              {facing === "user" ? "Back camera" : "Front camera"}
            </Button>
          )}
          {active && (
            <Button size="sm" variant="danger" icon={CameraOff} onClick={stop}>
              Stop camera
            </Button>
          )}
        </div>
      </div>
    </section>
  );
}

const CAMERA_LABEL: Record<CameraStatus, string> = {
  idle: "off",
  requesting: "waiting for permission",
  "loading-model": "on",
  running: "on",
  denied: "permission denied",
  "no-camera": "not found",
  "in-use": "in use elsewhere",
  unsupported: "not supported",
  error: "error",
};

function CameraEmptyState({ status, errorText, onStart }: { status: CameraStatus; errorText: string; onStart: () => void }) {
  const content: Partial<Record<CameraStatus, { title: string; body: string }>> = {
    idle: { title: "Camera is off", body: "Hand tracking runs on this device and video is never recorded. With AI assist on, a few still frames per sign go to Google Gemini." },
    requesting: { title: "Camera permission required", body: "Your browser is asking to use the camera. Choose Allow to continue." },
    denied: {
      title: "Camera access was blocked",
      body: "Allow camera access for this site in the browser’s address bar or site settings, then try again. Text to Sign works without a camera.",
    },
    "no-camera": { title: "No camera found", body: "Connect a webcam (720p is enough) and try again." },
    "in-use": { title: "Camera is busy", body: "Another app may be using the camera. Close it and try again." },
    unsupported: {
      title: "Camera not available",
      body: "Browsers only allow the camera on a secure page. On a phone, open the app through its https:// address (see README: Use on a phone), or use a recent Chrome, Edge or Safari.",
    },
    error: { title: "Camera or model error", body: errorText || "The camera could not be started." },
  };
  const c = content[status] ?? content.idle!;
  const isError = status !== "idle" && status !== "requesting";
  const Icon = isError ? TriangleExclamationPoint : status === "requesting" ? LoaderCircle : Camera;
  return (
    <div className="absolute inset-0 flex items-center justify-center p-6 text-center animate-fade">
      <div className="max-w-sm">
        {status === "idle" ? (
          // the signer's face, cut from the picture on the home page
          <span className="relative mx-auto mb-4 block size-28 overflow-hidden rounded-full brand-fill">
            {/* eslint-disable-next-line @next/next/no-img-element -- one fixed, already compressed picture */}
            <img src="/avatar/hero.webp" alt="" width={960} height={840} className="absolute -left-[130px] -top-[34px] w-[300px] max-w-none" />
          </span>
        ) : (
        <span className={`mx-auto mb-4 flex size-20 items-center justify-center rounded-[28px] ${isError ? "bg-[#4a1830] text-[#ffb3be]" : "brand-fill"}`}>
          <Icon aria-hidden="true" size={32} strokeWidth={1.6} className={status === "requesting" ? "animate-spin motion-reduce:animate-none" : ""} />
        </span>
        )}
        <p className="font-display text-lg font-semibold text-white">{c.title}</p>
        <p className="mt-1.5 text-sm leading-relaxed text-night-ink-2">{c.body}</p>
        {status !== "requesting" && (
          <div className="mt-5 flex flex-wrap justify-center gap-2">
            <Button variant="primary" size="lg" icon={Camera} onClick={onStart}>
              {status === "idle" ? "Start camera" : "Try again"}
            </Button>
            {isError && (
              <Link href="/text-to-sign" className="inline-flex h-11 items-center rounded-[var(--radius)] px-3 text-sm font-semibold text-accent-night underline-offset-4 hover:underline">
                Use Text to Sign instead
              </Link>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function draw(canvas: HTMLCanvasElement | null, video: HTMLVideoElement, hands: DetectedHand[]) {
  if (!canvas) return;
  const w = video.videoWidth;
  const h = video.videoHeight;
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.clearRect(0, 0, w, h);
  const unit = Math.max(2, w / 320);
  for (const hand of hands) {
    const pts = hand.landmarks;
    // dark halo under white bones keeps the skeleton legible on any background
    ctx.lineCap = "round";
    for (const [stroke, width] of [
      ["rgba(10,20,28,0.55)", unit * 3.2],
      ["#ffffff", unit * 1.6],
    ] as const) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = width;
      ctx.beginPath();
      for (const [a, b] of HAND_CONNECTIONS) {
        ctx.moveTo(pts[a].x * w, pts[a].y * h);
        ctx.lineTo(pts[b].x * w, pts[b].y * h);
      }
      ctx.stroke();
    }
    pts.forEach((p, i) => {
      const tip = i % 4 === 0 && i > 0;
      ctx.beginPath();
      ctx.arc(p.x * w, p.y * h, unit * (tip ? 2.8 : 2.1), 0, Math.PI * 2);
      ctx.fillStyle = tip ? "#42c98a" : "#7c5cf0";
      ctx.fill();
      ctx.lineWidth = unit * 0.9;
      ctx.strokeStyle = "#ffffff";
      ctx.stroke();
    });
  }
}
