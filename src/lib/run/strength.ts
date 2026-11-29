/**
 * Running-specific strength and mobility programming (deterministic, original
 * content). Sessions support running; they are not presented as injury
 * prevention guarantees or rehabilitation.
 */

export type Equipment = "none" | "dumbbells" | "bands" | "kettlebell" | "barbell" | "bench" | "box" | "machines" | "pullup_bar";
export type Location = "home" | "gym";
export type Region = "lower" | "posterior" | "calf_foot" | "core" | "upper" | "balance";

export interface Exercise {
  key: string;
  name: string;
  region: Region;
  muscles: string[];
  equipment: Equipment[]; // any one of these is enough; "none" means bodyweight
  difficulty: 1 | 2 | 3;
  /** loaded lower-body work that shouldn't land right before a key run */
  heavyLower: boolean;
  unit: "reps" | "seconds";
  perSide?: boolean;
  steps: string[];
  mistakes: string[];
  alternatives: string[];
  /** limitation tags that exclude this exercise */
  avoidIf: string[];
}

export const EXERCISES: Exercise[] = [
  { key: "goblet_squat", name: "Goblet Squat", region: "lower", muscles: ["quads", "glutes"], equipment: ["dumbbells", "kettlebell"], difficulty: 1, heavyLower: true, unit: "reps", steps: ["Hold the weight at your chest, feet shoulder-width.", "Sit hips down and back, chest tall.", "Drive up through the whole foot."], mistakes: ["Heels lifting", "Knees collapsing inward"], alternatives: ["bodyweight_squat", "box_squat"], avoidIf: ["knee", "squats"] },
  { key: "bodyweight_squat", name: "Bodyweight Squat", region: "lower", muscles: ["quads", "glutes"], equipment: ["none"], difficulty: 1, heavyLower: false, unit: "reps", steps: ["Stand tall, feet shoulder-width.", "Lower under control to a comfortable depth.", "Stand fully, squeezing glutes."], mistakes: ["Rushing the descent", "Rounding the back"], alternatives: ["box_squat"], avoidIf: ["knee", "squats"] },
  { key: "box_squat", name: "Box Squat", region: "lower", muscles: ["quads", "glutes"], equipment: ["box", "bench", "none"], difficulty: 1, heavyLower: false, unit: "reps", steps: ["Stand in front of a chair, box or bench.", "Sit back until you lightly touch it.", "Stand without rocking."], mistakes: ["Dropping onto the seat"], alternatives: ["bodyweight_squat"], avoidIf: ["squats"] },
  { key: "back_squat", name: "Back Squat", region: "lower", muscles: ["quads", "glutes", "core"], equipment: ["barbell"], difficulty: 3, heavyLower: true, unit: "reps", steps: ["Bar on upper back, brace your trunk.", "Squat to a depth you control.", "Drive up keeping the bar over mid-foot."], mistakes: ["Losing the brace", "Going too heavy too soon"], alternatives: ["goblet_squat"], avoidIf: ["knee", "back", "squats"] },
  { key: "split_squat", name: "Split Squat", region: "lower", muscles: ["quads", "glutes"], equipment: ["none", "dumbbells"], difficulty: 2, heavyLower: true, unit: "reps", perSide: true, steps: ["Staggered stance, back heel up.", "Lower the back knee toward the floor.", "Push through the front foot to rise."], mistakes: ["Front knee caving in", "Too short a stance"], alternatives: ["reverse_lunge", "step_up"], avoidIf: ["knee", "lunges"] },
  { key: "rear_foot_split_squat", name: "Rear-Foot-Elevated Split Squat", region: "lower", muscles: ["quads", "glutes"], equipment: ["bench", "box"], difficulty: 3, heavyLower: true, unit: "reps", perSide: true, steps: ["Back foot on a bench.", "Lower straight down under control.", "Drive up through the front heel."], mistakes: ["Leaning far forward", "Bouncing at the bottom"], alternatives: ["split_squat"], avoidIf: ["knee", "lunges"] },
  { key: "reverse_lunge", name: "Reverse Lunge", region: "lower", muscles: ["quads", "glutes"], equipment: ["none", "dumbbells"], difficulty: 2, heavyLower: false, unit: "reps", perSide: true, steps: ["Step back into a lunge.", "Both knees near 90°.", "Return to standing by pushing through the front foot."], mistakes: ["Torso collapsing"], alternatives: ["split_squat"], avoidIf: ["knee", "lunges"] },
  { key: "step_up", name: "Step-Up", region: "lower", muscles: ["quads", "glutes"], equipment: ["box", "bench", "none"], difficulty: 1, heavyLower: false, unit: "reps", perSide: true, steps: ["Whole foot on a sturdy step.", "Drive up without pushing off the back leg.", "Lower slowly."], mistakes: ["Pushing off the trailing foot"], alternatives: ["split_squat"], avoidIf: ["knee"] },
  { key: "rdl", name: "Romanian Deadlift", region: "posterior", muscles: ["hamstrings", "glutes"], equipment: ["dumbbells", "kettlebell", "barbell"], difficulty: 2, heavyLower: true, unit: "reps", steps: ["Soft knees, hinge at the hips.", "Weight slides down the thighs, back flat.", "Stand by driving hips forward."], mistakes: ["Rounding the back", "Turning it into a squat"], alternatives: ["single_leg_rdl", "glute_bridge"], avoidIf: ["back", "hamstring"] },
  { key: "single_leg_rdl", name: "Single-Leg Romanian Deadlift", region: "posterior", muscles: ["hamstrings", "glutes", "balance"], equipment: ["none", "dumbbells", "kettlebell"], difficulty: 2, heavyLower: false, unit: "reps", perSide: true, steps: ["Balance on one leg, slight knee bend.", "Hinge forward as the other leg reaches back.", "Return with control."], mistakes: ["Hips rotating open"], alternatives: ["rdl", "glute_bridge"], avoidIf: ["hamstring", "balance"] },
  { key: "hip_thrust", name: "Hip Thrust", region: "posterior", muscles: ["glutes"], equipment: ["bench", "barbell", "dumbbells"], difficulty: 2, heavyLower: true, unit: "reps", steps: ["Upper back on a bench, feet flat.", "Drive hips up until in line with shoulders.", "Pause, then lower."], mistakes: ["Arching the lower back"], alternatives: ["glute_bridge"], avoidIf: [] },
  { key: "glute_bridge", name: "Glute Bridge", region: "posterior", muscles: ["glutes", "hamstrings"], equipment: ["none", "bands"], difficulty: 1, heavyLower: false, unit: "reps", steps: ["Lie on your back, knees bent.", "Press through heels to lift hips.", "Squeeze glutes at the top for a second."], mistakes: ["Pushing through the toes"], alternatives: ["single_leg_bridge"], avoidIf: [] },
  { key: "single_leg_bridge", name: "Single-Leg Glute Bridge", region: "posterior", muscles: ["glutes", "hamstrings"], equipment: ["none"], difficulty: 2, heavyLower: false, unit: "reps", perSide: true, steps: ["One foot down, other leg extended.", "Lift hips level.", "Lower slowly."], mistakes: ["Hips dropping to one side"], alternatives: ["glute_bridge"], avoidIf: [] },
  { key: "hamstring_curl", name: "Hamstring Curl", region: "posterior", muscles: ["hamstrings"], equipment: ["machines", "bands"], difficulty: 1, heavyLower: false, unit: "reps", steps: ["Curl the heel toward the glutes.", "Control the return."], mistakes: ["Lifting hips", "Swinging"], alternatives: ["glute_bridge"], avoidIf: ["hamstring"] },
  { key: "calf_raise", name: "Standing Calf Raise", region: "calf_foot", muscles: ["calves", "achilles"], equipment: ["none", "dumbbells", "machines"], difficulty: 1, heavyLower: false, unit: "reps", steps: ["Balls of feet on a step if available.", "Rise high, pause.", "Lower slowly below level."], mistakes: ["Bouncing", "Partial range"], alternatives: ["single_calf_raise", "seated_calf_raise"], avoidIf: ["achilles"] },
  { key: "single_calf_raise", name: "Single-Leg Calf Raise", region: "calf_foot", muscles: ["calves", "achilles"], equipment: ["none", "dumbbells"], difficulty: 2, heavyLower: false, unit: "reps", perSide: true, steps: ["Stand on one foot, light support for balance.", "Rise fully, lower over 3 seconds."], mistakes: ["Rolling outward"], alternatives: ["calf_raise"], avoidIf: ["achilles"] },
  { key: "seated_calf_raise", name: "Seated Calf Raise", region: "calf_foot", muscles: ["soleus"], equipment: ["dumbbells", "machines", "none"], difficulty: 1, heavyLower: false, unit: "reps", steps: ["Sit with weight on your knees.", "Raise heels high, lower slowly."], mistakes: ["Rushing reps"], alternatives: ["calf_raise"], avoidIf: ["achilles"] },
  { key: "toe_yoga", name: "Toe Control Drill", region: "calf_foot", muscles: ["foot intrinsics"], equipment: ["none"], difficulty: 1, heavyLower: false, unit: "reps", steps: ["Seated, lift big toe while others stay down.", "Then lift the small toes while the big toe stays down."], mistakes: ["Moving the whole foot"], alternatives: ["short_foot"], avoidIf: [] },
  { key: "short_foot", name: "Short-Foot Hold", region: "calf_foot", muscles: ["arch"], equipment: ["none"], difficulty: 1, heavyLower: false, unit: "seconds", steps: ["Gently draw the ball of the foot toward the heel, lifting the arch.", "Keep toes relaxed and hold."], mistakes: ["Curling the toes"], alternatives: ["toe_yoga"], avoidIf: [] },
  { key: "plank", name: "Front Plank", region: "core", muscles: ["core"], equipment: ["none"], difficulty: 1, heavyLower: false, unit: "seconds", steps: ["Forearms under shoulders.", "Body in a straight line, ribs down.", "Breathe steadily."], mistakes: ["Hips sagging"], alternatives: ["dead_bug"], avoidIf: ["shoulder"] },
  { key: "side_plank", name: "Side Plank", region: "core", muscles: ["obliques", "hips"], equipment: ["none"], difficulty: 2, heavyLower: false, unit: "seconds", perSide: true, steps: ["Elbow under shoulder, hips lifted.", "Hold a straight line."], mistakes: ["Hips rotating"], alternatives: ["dead_bug"], avoidIf: ["shoulder"] },
  { key: "dead_bug", name: "Dead Bug", region: "core", muscles: ["deep core"], equipment: ["none"], difficulty: 1, heavyLower: false, unit: "reps", perSide: true, steps: ["On your back, arms up, knees over hips.", "Lower opposite arm and leg slowly, back flat.", "Return and switch."], mistakes: ["Lower back arching"], alternatives: ["plank"], avoidIf: [] },
  { key: "pallof_press", name: "Pallof Press", region: "core", muscles: ["anti-rotation core"], equipment: ["bands", "machines"], difficulty: 2, heavyLower: false, unit: "reps", perSide: true, steps: ["Band at chest height, stand side-on.", "Press straight out and resist the twist.", "Return slowly."], mistakes: ["Twisting toward the anchor"], alternatives: ["dead_bug"], avoidIf: [] },
  { key: "single_leg_balance", name: "Single-Leg Balance Reach", region: "balance", muscles: ["ankle", "hip stabilisers"], equipment: ["none"], difficulty: 1, heavyLower: false, unit: "seconds", perSide: true, steps: ["Stand on one leg, soft knee.", "Reach the free foot forward, side and back.", "Stay tall."], mistakes: ["Knee collapsing inward"], alternatives: [], avoidIf: ["balance"] },
  { key: "pushup", name: "Push-Up", region: "upper", muscles: ["chest", "triceps", "core"], equipment: ["none"], difficulty: 1, heavyLower: false, unit: "reps", steps: ["Hands under shoulders, body straight.", "Lower chest toward the floor.", "Press back up. Use an incline to make it easier."], mistakes: ["Hips sagging", "Flared elbows"], alternatives: ["db_press"], avoidIf: ["shoulder", "wrist"] },
  { key: "db_press", name: "Dumbbell Bench Press", region: "upper", muscles: ["chest", "triceps"], equipment: ["dumbbells", "bench"], difficulty: 2, heavyLower: false, unit: "reps", steps: ["Lie on a bench, weights over chest.", "Lower with control, press up."], mistakes: ["Bouncing"], alternatives: ["pushup"], avoidIf: ["shoulder"] },
  { key: "row", name: "One-Arm Row", region: "upper", muscles: ["back", "biceps"], equipment: ["dumbbells", "kettlebell", "bands"], difficulty: 1, heavyLower: false, unit: "reps", perSide: true, steps: ["Hand on a bench, back flat.", "Row elbow toward the hip.", "Lower slowly."], mistakes: ["Twisting the torso"], alternatives: ["band_row"], avoidIf: ["back"] },
  { key: "band_row", name: "Band Row", region: "upper", muscles: ["back"], equipment: ["bands", "machines"], difficulty: 1, heavyLower: false, unit: "reps", steps: ["Anchor the band at chest height.", "Pull elbows back, squeeze shoulder blades.", "Return slowly."], mistakes: ["Shrugging"], alternatives: ["row"], avoidIf: [] },
  { key: "pullup", name: "Pull-Up (assisted as needed)", region: "upper", muscles: ["lats", "biceps"], equipment: ["pullup_bar"], difficulty: 3, heavyLower: false, unit: "reps", steps: ["Hang with hands just wider than shoulders.", "Pull chest toward the bar.", "Lower fully. Use a band for assistance."], mistakes: ["Kipping"], alternatives: ["band_row"], avoidIf: ["shoulder"] },
];

export const exerciseByKey = (k: string) => EXERCISES.find((e) => e.key === k);

export interface StrengthPrefs {
  location: Location;
  equipment: Equipment[];
  minutes: number;
  level: 1 | 2 | 3;
  exclusions: string[]; // limitation tags or exercise keys
}

export interface SessionExercise {
  key: string;
  name: string;
  sets: number;
  reps?: number;
  seconds?: number;
  perSide?: boolean;
  restS: number;
}
export interface StrengthSession {
  focus: "full" | "lower_light" | "maintenance";
  minutes: number;
  exercises: SessionExercise[];
  note: string;
}

function available(e: Exercise, p: StrengthPrefs): boolean {
  if (p.exclusions.includes(e.key) || e.avoidIf.some((t) => p.exclusions.includes(t))) return false;
  if (e.difficulty > p.level + 1) return false;
  const eq = p.location === "home" ? p.equipment.filter((x) => x !== "machines" && x !== "barbell") : [...p.equipment, "machines" as Equipment, "barbell" as Equipment, "bench" as Equipment, "dumbbells" as Equipment];
  return e.equipment.includes("none") || e.equipment.some((x) => eq.includes(x));
}

function pick(region: Region, p: StrengthPrefs, variant: number, avoidHeavy: boolean, taken: Set<string>): Exercise | null {
  const opts = EXERCISES.filter((e) => e.region === region && available(e, p) && !taken.has(e.key) && !(avoidHeavy && e.heavyLower)).sort((a, b) => Math.abs(a.difficulty - p.level) - Math.abs(b.difficulty - p.level) || a.key.localeCompare(b.key));
  if (!opts.length) return null;
  return opts[variant % opts.length];
}

/**
 * One session. "maintenance" (taper/recovery weeks) halves volume and avoids heavy lower-body work;
 * "lower_light" is used when the next day holds a key run.
 */
export function buildStrengthSession(p: StrengthPrefs, focus: StrengthSession["focus"], variant = 0): StrengthSession {
  const avoidHeavy = focus !== "full";
  const order: Region[] = ["lower", "posterior", "calf_foot", "core", "upper", "balance", "posterior", "core"];
  const count = Math.max(4, Math.min(8, Math.round(p.minutes / 6)));
  const taken = new Set<string>();
  const exs: SessionExercise[] = [];
  for (let i = 0; i < order.length && exs.length < count; i++) {
    const e = pick(order[i], p, variant + i, avoidHeavy, taken);
    if (!e) continue;
    taken.add(e.key);
    const baseSets = p.level === 1 ? 2 : 3;
    const sets = focus === "maintenance" ? Math.max(1, baseSets - 1) : baseSets;
    const heavy = e.heavyLower && focus === "full";
    exs.push({
      key: e.key,
      name: e.name,
      sets,
      ...(e.unit === "reps" ? { reps: heavy ? (p.level === 3 ? 6 : 8) : e.region === "calf_foot" ? 15 : e.region === "core" ? 10 : 10 } : { seconds: p.level === 1 ? 20 : 30 }),
      perSide: e.perSide,
      restS: heavy ? 90 : 45,
    });
  }
  const note =
    focus === "maintenance"
      ? "Lighter maintenance session — leave plenty in reserve."
      : focus === "lower_light"
        ? "Key run tomorrow: keep lower-body work light and stop well short of fatigue."
        : "Finish each set with 2–3 good reps in reserve. Increase load only when every set feels controlled.";
  return { focus, minutes: Math.min(p.minutes, Math.max(15, exs.length * 6)), exercises: exs, note };
}

/** Next-load suggestion from history: small step up only when the last session was all completed at RPE ≤ 7. */
export function suggestLoad(history: Array<{ weight_kg: number | null; reps: number | null; rpe: number | null; skipped: boolean }>, targetReps: number, fatigued: boolean, raceSoon: boolean): { weight_kg: number | null; note: string } {
  const last = history.filter((h) => !h.skipped && h.weight_kg !== null);
  if (!last.length) return { weight_kg: null, note: "Choose a weight you could lift 2–3 more times." };
  const w = Math.max(...last.map((h) => h.weight_kg ?? 0));
  if (fatigued || raceSoon) return { weight_kg: w, note: raceSoon ? "Race approaching — hold the load steady." : "You've reported fatigue — keep the same load." };
  const allGood = last.every((h) => (h.reps ?? 0) >= targetReps && (h.rpe ?? 7) <= 7);
  if (allGood) return { weight_kg: Math.round((w + Math.max(1, w * 0.05)) * 2) / 2, note: "Last time felt manageable — a small increase." };
  return { weight_kg: w, note: "Repeat last time's load until every set feels controlled." };
}

// ---------------------------------------------------------------------------------------- mobility

export interface MobilityMove {
  key: string;
  name: string;
  amount: string;
  cue: string;
  alternative?: string;
}
export interface MobilityRoutine {
  key: string;
  title: string;
  minutes: number;
  when: string;
  moves: MobilityMove[];
}

export const MOBILITY: MobilityRoutine[] = [
  {
    key: "dynamic_warmup",
    title: "Dynamic Warm-Up",
    minutes: 6,
    when: "Before any run, especially quality sessions",
    moves: [
      { key: "leg_swings", name: "Leg swings (front-back, side-side)", amount: "10 each way per leg", cue: "Hold something for balance; let the swing grow gradually." },
      { key: "walking_lunge", name: "Walking lunge with reach", amount: "6 per leg", cue: "Tall torso, reach arms overhead." },
      { key: "a_skips", name: "A-skips", amount: "2 × 20 m", cue: "Quick, light contacts under the hips.", alternative: "Marching in place" },
      { key: "high_knees", name: "High knees", amount: "2 × 15 s", cue: "Stay relaxed through the shoulders." },
      { key: "butt_kicks", name: "Heel flicks", amount: "2 × 15 s", cue: "Light and quick." },
    ],
  },
  {
    key: "post_run",
    title: "Post-Run Cool-Down",
    minutes: 8,
    when: "After easy runs and long runs",
    moves: [
      { key: "calf_wall", name: "Calf stretch at a wall", amount: "30 s per side, bent and straight knee", cue: "Heel stays down; gentle tension only." },
      { key: "hip_flexor", name: "Half-kneeling hip-flexor stretch", amount: "30 s per side", cue: "Tuck the pelvis slightly; don't arch." },
      { key: "hamstring_floss", name: "Supine hamstring floss", amount: "8 slow reps per side", cue: "Move in and out of the stretch rather than forcing it." },
      { key: "figure_four", name: "Figure-four glute stretch", amount: "30 s per side", cue: "Breathe slowly." },
    ],
  },
  {
    key: "lower_mobility",
    title: "Lower-Body Mobility",
    minutes: 15,
    when: "Rest days or after easy days",
    moves: [
      { key: "ankle_rocks", name: "Knee-to-wall ankle rocks", amount: "10 per side", cue: "Knee tracks over the toes; heel down." },
      { key: "ninety_ninety", name: "90/90 hip switches", amount: "8 per side", cue: "Sit tall; use hands for support if needed." },
      { key: "worlds_greatest", name: "Lunge with thoracic rotation", amount: "5 per side", cue: "Rotate through the upper back." },
      { key: "couch_stretch", name: "Couch stretch", amount: "45 s per side", cue: "Gentle; back off if the knee is uncomfortable.", alternative: "Half-kneeling hip-flexor stretch" },
      { key: "cat_cow", name: "Cat–cow", amount: "8 slow reps", cue: "Move one segment at a time." },
      { key: "calf_soleus", name: "Bent-knee soleus stretch", amount: "30 s per side", cue: "Sink the knee forward, heel down." },
    ],
  },
  {
    key: "recovery_flow",
    title: "Recovery Flow",
    minutes: 12,
    when: "After hard days, travel or race week",
    moves: [
      { key: "breathing", name: "Slow nasal breathing on your back", amount: "2 min", cue: "Long exhales." },
      { key: "knee_rocks", name: "Supine knee rocks", amount: "10 per side", cue: "Small, easy range." },
      { key: "childs_pose", name: "Child's pose", amount: "45 s", cue: "Widen knees if more comfortable." },
      { key: "figure_four", name: "Figure-four glute stretch", amount: "30 s per side", cue: "Relax the jaw and shoulders." },
      { key: "legs_up", name: "Legs up the wall", amount: "2 min", cue: "Optional — rest and breathe." },
    ],
  },
];
export const mobilityByKey = (k: string) => MOBILITY.find((m) => m.key === k);
