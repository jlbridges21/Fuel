"use client";
/** Apple Health, read and written by the iPhone app itself (ios/App/Native/Health). */
export const HEALTH_KINDS = ["readWeight", "readWorkouts", "readSteps", "readEnergy", "writeMeals", "writeWater", "writeWeight"] as const;
export type HealthKind = (typeof HEALTH_KINDS)[number];

export interface NativeHealthState {
  available: boolean;
  on: HealthKind[];
  /** Turned off for us in Apple's own settings. Only known for writing: Apple doesn't say whether reading is allowed. */
  refused: HealthKind[];
  lastSync: string | null;
  error: string | null;
}

export interface HealthPlugin {
  status(o: { userId: string }): Promise<NativeHealthState>;
  /** Shows Apple's sheet when something here hasn't been asked about yet. */
  choose(o: { userId: string; on: HealthKind[] }): Promise<NativeHealthState>;
  sync(): Promise<void>;
  removeWritten(o: { userId: string }): Promise<NativeHealthState>;
  /** `imported`: the server may have new weight, workouts or activity. */
  addListener(event: "changed" | "imported", fn: () => void): Promise<{ remove: () => Promise<void> }>;
}
