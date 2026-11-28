"use client";
import { supabaseBrowser } from "@/lib/supabase/client";

export type ImagePurpose = "food" | "label" | "progress";

const SETTINGS: Record<ImagePurpose, { maxDim: number; quality: number }> = {
  food: { maxDim: 1280, quality: 0.78 }, // enough detail for recognition, small for cost
  label: { maxDim: 1800, quality: 0.85 }, // text-heavy: keep more resolution
  progress: { maxDim: 1600, quality: 0.82 },
};

const MAX_INPUT_BYTES = 30 * 1024 * 1024;

async function decode(file: Blob): Promise<ImageBitmap | HTMLImageElement> {
  // createImageBitmap applies EXIF orientation with imageOrientation: "from-image".
  if (typeof createImageBitmap === "function") {
    try {
      return await createImageBitmap(file, { imageOrientation: "from-image" });
    } catch {
      /* fall through to <img> decoding (Safari handles HEIC here) */
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = "async";
    img.src = url;
    await img.decode();
    return img;
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

/**
 * Resize, auto-orient and re-encode as JPEG. Re-encoding through a canvas
 * strips EXIF metadata (including GPS location).
 */
export async function compressImage(file: Blob, purpose: ImagePurpose): Promise<Blob> {
  if (file.size > MAX_INPUT_BYTES) throw new Error("That photo is too large. Please choose a smaller one.");
  if (file.type && !file.type.startsWith("image/")) throw new Error("Please choose a photo (JPEG, PNG, HEIC or WebP).");
  let src: ImageBitmap | HTMLImageElement;
  try {
    src = await decode(file);
  } catch {
    throw new Error("We couldn't read this photo format. Try taking a new photo, or set your iPhone camera to 'Most Compatible'.");
  }
  const { maxDim, quality } = SETTINGS[purpose];
  const w = "naturalWidth" in src ? src.naturalWidth : src.width;
  const h = "naturalHeight" in src ? src.naturalHeight : src.height;
  if (!w || !h) throw new Error("This image appears to be empty or corrupted.");
  const scale = Math.min(1, maxDim / Math.max(w, h));
  const cw = Math.round(w * scale);
  const ch = Math.round(h * scale);
  const canvas = document.createElement("canvas");
  canvas.width = cw;
  canvas.height = ch;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Image processing isn't supported on this device.");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, cw, ch);
  ctx.drawImage(src as CanvasImageSource, 0, 0, cw, ch);
  if ("close" in src) src.close();
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
  if (!blob) throw new Error("Couldn't process the photo.");
  return blob;
}

/** Upload a processed image to the user's private folder; returns the storage path. */
export async function uploadImage(blob: Blob, bucket: "meal-photos" | "progress-photos"): Promise<string> {
  const supabase = supabaseBrowser();
  const { data } = await supabase.auth.getUser();
  if (!data.user) throw new Error("Please sign in again.");
  const path = `${data.user.id}/${crypto.randomUUID()}.jpg`;
  const { error } = await supabase.storage.from(bucket).upload(path, blob, { contentType: "image/jpeg", upsert: false });
  if (error) throw new Error("Photo upload failed. Check your connection and try again.");
  return path;
}

export async function removeUploads(paths: string[], bucket: "meal-photos" | "progress-photos" = "meal-photos") {
  if (!paths.length) return;
  try {
    await supabaseBrowser().storage.from(bucket).remove(paths);
  } catch {
    /* orphans are cleaned up by the daily job */
  }
}
