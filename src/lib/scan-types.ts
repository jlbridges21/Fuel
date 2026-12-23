import type { LabelAnalysis } from "./ai/schemas";

/** Shared by the server and the app. `waiting` and `uploading` exist only on the phone, before the server has the scan. */
export type ScanStatus = "queued" | "processing" | "done" | "review" | "no_food" | "failed" | "canceled";

export interface ScanView {
  id: string;
  kind: "photo" | "label" | "text";
  status: ScanStatus;
  local_date: string;
  captured_at: string;
  description: string | null;
  photo_url: string | null;
  /** Why it stopped: "ai_consent", "ai_trial_ended", "ai_budget", "ai_disabled", "no_food", "failed"… */
  code: string | null;
  message: string | null;
  questions: string[];
  entry_id: string | null;
  /** Finished meals: what to show in a notification. */
  entry_name?: string | null;
  confidence?: "high" | "medium" | "low" | null;
  /** Nutrition labels waiting for the person to confirm the amount. */
  label?: LabelAnalysis | null;
}

export const scanIsOpen = (s: Pick<ScanView, "status">) => s.status === "queued" || s.status === "processing";
