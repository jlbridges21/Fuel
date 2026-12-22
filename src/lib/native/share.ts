"use client";
import { ApiError } from "../client/api";
import { apiFetch } from "../client/http";
import { NATIVE } from "./flag";
import { native } from "./native";

function base64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/** Save a CSV from our API: the share sheet in the iPhone app, a normal download on the web. */
export async function exportCsv(path: string, fallbackName: string): Promise<void> {
  if (!NATIVE) {
    const a = document.createElement("a");
    a.href = path;
    a.download = "";
    a.click();
    return;
  }
  let res: Response;
  try {
    res = await apiFetch(path);
  } catch {
    throw new ApiError(0, "network", "Couldn't reach Point & Eat. Check your connection and try again.");
  }
  if (!res.ok) throw new ApiError(res.status, "export_failed", "Couldn't create the file. Please try again.");
  const name = /filename="?([\w.-]+)"?/.exec(res.headers.get("content-disposition") ?? "")?.[1] ?? fallbackName;
  const { Directory, Filesystem, Share } = await native();
  const file = { path: `exports/${name}`, directory: Directory.Cache };
  const { uri } = await Filesystem.writeFile({ ...file, data: base64(new Uint8Array(await res.arrayBuffer())), recursive: true });
  try {
    await Share.share({ files: [uri] });
  } catch (e) {
    if (!/cancel/i.test((e as Error).message ?? "")) throw new Error("Couldn't open the share sheet. Please try again.");
  } finally {
    // The export holds personal data: don't leave a copy behind.
    await Filesystem.deleteFile(file).catch(() => undefined);
  }
}
