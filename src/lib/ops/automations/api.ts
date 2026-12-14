import "server-only";
import { HttpError } from "../../api";

/**
 * CONTRACT — implemented by the automations module; used by User 360 actions.
 */
export interface EnrollResult {
  enrolled: boolean;
  enrollmentId?: string;
  /** Why not: "not_active", "already_enrolled", "reentry_blocked", "audience" … */
  reason?: string;
}

/** Put a user into a flow now (manual = an owner did it from User 360). */
export async function enrollUser(_flowId: string, _userId: string, _opts: { reason: "manual" | "trigger"; triggerEventId?: number } = { reason: "manual" }): Promise<EnrollResult> {
  throw new HttpError(501, "not_implemented", "Automations aren't built yet.");
}

/** End an active enrollment (status exited). */
export async function exitEnrollment(_enrollmentId: string, _reason: string): Promise<void> {
  throw new HttpError(501, "not_implemented", "Automations aren't built yet.");
}
