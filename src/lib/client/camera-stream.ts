/**
 * Camera access for the camera screens (food photos, labels, barcodes).
 * The camera is on only while a camera screen is open: as soon as the last
 * screen closes (or a photo is taken and the screen goes away), every track is
 * stopped so iOS turns the camera — and its recording indicator — off.
 * Overlapping requests share one getUserMedia call so a quick re-render never
 * triggers two permission prompts.
 */
const CONSTRAINTS: MediaStreamConstraints = {
  video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1440 } },
  audio: false,
};

let shared: MediaStream | null = null;
let pending: Promise<MediaStream> | null = null;
let users = 0;

const isLive = (s: MediaStream | null): s is MediaStream => Boolean(s && s.getVideoTracks().some((t) => t.readyState === "live"));

export function cameraSupported() {
  return typeof navigator !== "undefined" && Boolean(navigator.mediaDevices?.getUserMedia);
}

/** Turn the camera on (asking for permission if needed). Pair with releaseCamera(). */
export async function acquireCamera(): Promise<MediaStream> {
  users++;
  try {
    if (isLive(shared)) return shared;
    shared = null;
    pending ??= navigator.mediaDevices.getUserMedia(CONSTRAINTS).finally(() => (pending = null));
    const stream = await pending;
    shared = stream;
    // Everyone who asked may have closed their screen while the prompt was up.
    if (users === 0) stopCamera();
    return stream;
  } catch (e) {
    users = Math.max(0, users - 1);
    throw e;
  }
}

/** A screen is done with the camera; turn it off once no screen is using it. */
export function releaseCamera() {
  users = Math.max(0, users - 1);
  if (users === 0) stopCamera();
}

/** Turn the camera off completely. */
export function stopCamera() {
  shared?.getTracks().forEach((t) => t.stop());
  shared = null;
}
