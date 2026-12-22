/**
 * Camera access for the camera screens (food photos, labels, barcodes).
 *
 * The camera is turned fully off as soon as the last camera screen closes.
 *
 * One exception: web apps installed on an iPhone's Home Screen ask for camera
 * permission on every getUserMedia call that isn't backed by a stream the page
 * already holds. There, the stream is kept but disabled (the camera goes idle)
 * so the next camera screen opens without a new prompt. It is really stopped
 * when the app goes to the background, or after a long idle spell.
 * Overlapping requests share one getUserMedia call so a quick re-render never
 * triggers two permission prompts.
 */
import { NATIVE } from "../native/flag";
import { isStandalone } from "./hooks";

const CONSTRAINTS: MediaStreamConstraints = {
  video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1440 } },
  audio: false,
};

let shared: MediaStream | null = null;
let pending: Promise<MediaStream> | null = null;
let users = 0;
let idleTimer: ReturnType<typeof setTimeout> | null = null;
let watchingVisibility = false;

/** How long an idle (disabled) stream is kept for a quick return to a camera screen. */
const IDLE_KEEP_MS = 10 * 60 * 1000;

const isLive = (s: MediaStream | null): s is MediaStream => Boolean(s && s.getVideoTracks().some((t) => t.readyState === "live"));

/** Resolves true once the stream's video is flowing (not muted by the system), false after `ms`. */
function flowing(s: MediaStream, ms: number) {
  const track = s.getVideoTracks()[0];
  if (!track?.muted) return Promise.resolve(true);
  return new Promise<boolean>((resolve) => {
    const done = (ok: boolean) => {
      track.removeEventListener("unmute", onUnmute);
      clearTimeout(timer);
      resolve(ok);
    };
    const onUnmute = () => done(true);
    const timer = setTimeout(() => done(!track.muted), ms);
    track.addEventListener("unmute", onUnmute);
  });
}

const setEnabled = (s: MediaStream, on: boolean) => s.getTracks().forEach((t) => (t.enabled = on));

function clearIdle() {
  if (idleTimer) clearTimeout(idleTimer);
  idleTimer = null;
}

function watchVisibility() {
  if (watchingVisibility || typeof document === "undefined") return;
  watchingVisibility = true;
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden" && users === 0) stopCamera();
  });
}

export function cameraSupported() {
  return typeof navigator !== "undefined" && Boolean(navigator.mediaDevices?.getUserMedia);
}

/** Turn the camera on (asking for permission if needed). Pair with releaseCamera(). */
export async function acquireCamera(): Promise<MediaStream> {
  users++;
  clearIdle();
  watchVisibility();
  try {
    if (isLive(shared)) {
      const held = shared;
      setEnabled(held, true);
      // Disabled tracks can report muted until capture resumes; if the system
      // has cut the held stream off for good, fall through to a fresh request.
      if (await flowing(held, 1500)) return held;
    }
    stopCamera();
    pending ??= navigator.mediaDevices.getUserMedia(CONSTRAINTS).finally(() => (pending = null));
    const stream = await pending;
    shared = stream;
    // Everyone who asked may have closed their screen while the prompt was up.
    if (users === 0) idle();
    return stream;
  } catch (e) {
    users = Math.max(0, users - 1);
    throw e;
  }
}

/** A screen is done with the camera; turn it off once no screen is using it. */
export function releaseCamera() {
  users = Math.max(0, users - 1);
  if (users === 0) idle();
}

const keepsGrant = () => !NATIVE && isStandalone() && /iPhone|iPad|iPod/.test(navigator.userAgent);

/** Turn the camera off, or on an installed iPhone web app only disable it to keep the permission. */
function idle() {
  if (!shared) return;
  if (!keepsGrant() || document.visibilityState === "hidden") return stopCamera();
  setEnabled(shared, false);
  clearIdle();
  idleTimer = setTimeout(() => {
    if (users === 0) stopCamera();
  }, IDLE_KEEP_MS);
}

/** Turn the camera off completely. */
export function stopCamera() {
  clearIdle();
  shared?.getTracks().forEach((t) => t.stop());
  shared = null;
}
