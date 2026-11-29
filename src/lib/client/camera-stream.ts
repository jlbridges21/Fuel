/**
 * One camera stream shared by every camera screen (food photos, labels,
 * barcodes). iOS asks for camera permission again on each new getUserMedia
 * call once the previous stream was stopped, especially in an installed PWA.
 * So instead of stopping the camera when a screen closes, we pause its track
 * (enabled = false, which turns capture off) and hand the same stream to the
 * next screen — no new permission prompt. The stream is fully released after
 * a period of disuse, or when iOS ends it (e.g. the app was backgrounded).
 */
const IDLE_RELEASE_MS = 10 * 60_000;
const CONSTRAINTS: MediaStreamConstraints = {
  video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1440 } },
  audio: false,
};

let shared: MediaStream | null = null;
let pending: Promise<MediaStream> | null = null;
let releaseTimer: ReturnType<typeof setTimeout> | null = null;
let users = 0;

const isLive = (s: MediaStream | null): s is MediaStream => Boolean(s && s.getVideoTracks().some((t) => t.readyState === "live"));

export function cameraSupported() {
  return typeof navigator !== "undefined" && Boolean(navigator.mediaDevices?.getUserMedia);
}

/** Get the shared camera stream, asking for permission only if there isn't a live one. */
export async function acquireCamera(): Promise<MediaStream> {
  if (releaseTimer) clearTimeout(releaseTimer);
  releaseTimer = null;
  users++;
  try {
    if (isLive(shared)) {
      shared.getTracks().forEach((t) => (t.enabled = true));
      return shared;
    }
    shared = null;
    pending ??= navigator.mediaDevices.getUserMedia(CONSTRAINTS).finally(() => (pending = null));
    const stream = await pending;
    shared = stream;
    // Everyone who asked may have closed their screen while the prompt was up.
    if (users === 0) {
      users = 1;
      releaseCamera();
    }
    return stream;
  } catch (e) {
    users = Math.max(0, users - 1);
    throw e;
  }
}

/** A screen is done with the camera: pause it, and release it fully later if unused. */
export function releaseCamera() {
  users = Math.max(0, users - 1);
  if (users > 0 || !shared) return;
  shared.getTracks().forEach((t) => (t.enabled = false));
  if (releaseTimer) clearTimeout(releaseTimer);
  releaseTimer = setTimeout(stopCamera, IDLE_RELEASE_MS);
}

/** Turn the camera off completely. */
export function stopCamera() {
  if (releaseTimer) clearTimeout(releaseTimer);
  releaseTimer = null;
  shared?.getTracks().forEach((t) => t.stop());
  shared = null;
}
