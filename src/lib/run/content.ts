/**
 * Original Fuel Run coaching content per workout type (deterministic, no AI).
 */
import type { WorkoutType } from "./workout-model";

export interface Coaching {
  feel: string;
  howToPace: string;
  mistakes: string[];
  stopIf: string;
  treadmill: string;
  fueling?: string;
}

const STOP = "Stop and walk if you feel sharp or worsening pain, chest pain, dizziness, or unusual shortness of breath. Seek medical help for chest pain, fainting or severe breathlessness.";

const EASY: Coaching = {
  feel: "Relaxed and conversational. You should finish feeling you could have kept going.",
  howToPace: "Let effort lead — if hills, heat or tiredness push your pace slower, that's correct. Slow down rather than speed up when in doubt.",
  mistakes: ["Running easy days too fast", "Chasing the faster end of the range every time"],
  stopIf: STOP,
  treadmill: "Use the speed range shown, or set an effort you can talk at. A 0–1% incline feels closest to outdoor running for many people, but it isn't required.",
};

export const COACHING: Partial<Record<WorkoutType, Coaching>> = {
  easy: EASY,
  recovery: { ...EASY, feel: "Very easy — slower than you think. The purpose is to loosen up, not to train hard.", howToPace: "Stay at the slow end of the range or slower. Walking breaks are fine." },
  steady: { ...EASY, feel: "Purposeful but controlled. Short sentences are possible.", howToPace: "Settle into a rhythm after an easy first kilometre and hold it evenly." },
  strides: { ...EASY, feel: "Easy run, then short relaxed accelerations — fast but smooth, never a sprint.", howToPace: "Build over the first 5 seconds, hold quick relaxed form, ease off. Full walk recovery between strides.", treadmill: "Strides are easiest outdoors. On a treadmill, raise the speed for 20 seconds and step to the side rails to recover, or skip them." },
  long: { ...EASY, feel: "Comfortable throughout; the last third will feel more tiring — that's the point.", howToPace: "Start at the slow end of the range. Keep effort steady on hills.", mistakes: ["Starting too fast", "Skipping fuel on runs over 75–90 minutes"], fueling: "For runs over about 75 minutes, practise taking carbohydrate (e.g. a gel every 30–45 minutes) and drink to thirst." },
  long_progressive: { ...EASY, feel: "Easy for most of the run, then a controlled steady finish.", howToPace: "Hold back early; only pick up the pace for the final section if you feel good.", mistakes: ["Turning the finish into a race"], fueling: "Fuel as you would on race day for runs over 75 minutes." },
  long_fast_finish: { ...EASY, feel: "Mostly easy; the last section at goal-race effort on tired legs.", howToPace: "The fast finish should be controlled — stop the fast section early if your form falls apart.", mistakes: ["Starting the fast section too hard"], fueling: "Practise your race-day fueling before the fast section." },
  long_race_pace: { ...EASY, feel: "Easy running with blocks at goal race pace — rehearsal, not a race.", howToPace: "Hit the race-pace range, not faster. Easy running between blocks should feel genuinely easy.", mistakes: ["Running the blocks too fast", "Not practising fuel"], fueling: "Use the gels/drinks you plan to race with, at race timing." },
  long_time: { ...EASY, feel: "Time on feet at a comfortable effort. On trails, walking steep climbs is smart.", howToPace: "Ignore pace on technical or hilly terrain; keep breathing relaxed.", fueling: "Eat and drink regularly from early on — practise your race nutrition." },
  tempo: { feel: "Comfortably hard: you can say a few words but not hold a conversation.", howToPace: "Ease into it over the first minute. Aim for even effort; on hills, keep effort steady rather than pace.", mistakes: ["Starting too fast", "Turning a tempo into a race"], stopIf: STOP, treadmill: "Set the treadmill to the speed range shown. If heat makes it feel harder indoors, use a fan and allow the slower end." },
  tempo_broken: { feel: "Comfortably hard blocks with short jogs between.", howToPace: "Each block at the same effort; the jogs keep moving.", mistakes: ["Running the first block too fast"], stopIf: STOP, treadmill: "Drop to an easy jog speed for the recovery jogs; the belt takes a few seconds to change speed, so start the change a little early." },
  tempo_progressive: { feel: "Steady, then tempo, then threshold — each third a little harder.", howToPace: "Change gears smoothly; the final third should be hard but controlled.", mistakes: ["Starting at the final pace"], stopIf: STOP, treadmill: "Increase the speed at each section using the ranges shown." },
  threshold: { feel: "Hard but controlled — an effort you could sustain for about an hour in a race.", howToPace: "Keep every rep in range. If you can't, shorten the session rather than slowing to a jog.", mistakes: ["First reps too fast", "Making recoveries too long or too short"], stopIf: STOP, treadmill: "Allow for treadmill acceleration: begin the speed change a few seconds before each rep starts." },
  intervals: { feel: "Very hard but controlled; the last rep should be as quick as the first.", howToPace: "Run reps at the range shown; if your pace falls more than ~5 seconds per km, finish the session early.", mistakes: ["Racing the first reps", "Standing still during jogs"], stopIf: STOP, treadmill: "Belts take 5–15 seconds to speed up and slow down — count the rep from when you reach speed, or use time-based reps.", fueling: "Have a light carbohydrate snack 1–2 hours before." },
  intervals_time: { feel: "Hard, rhythmic efforts with easy jogs.", howToPace: "Run by effort; the target pace range is a guide.", mistakes: ["Turning recoveries into walks"], stopIf: STOP, treadmill: "Time-based reps work well on a treadmill: change speed at each beep." },
  hills: { feel: "Strong, powerful running uphill; walk or jog down easily.", howToPace: "Judge by effort, not pace — uphill pace will be much slower than flat pace.", mistakes: ["Leaning from the waist", "Sprinting all-out"], stopIf: STOP, treadmill: "Use a 4–6% incline for the uphill reps at a hard effort, then lower to 0–1% and jog for recovery." },
  fartlek: { feel: "Playful: faster bursts with easy running between, by feel.", howToPace: "Faster sections at a strong effort, not a sprint.", mistakes: ["Making every surge an all-out effort"], stopIf: STOP, treadmill: "Raise and lower the speed for each surge — or play with incline instead." },
  progression: { feel: "Starts easy and finishes strong.", howToPace: "Each third a little quicker; only the last third should feel hard.", mistakes: ["Starting too fast"], stopIf: STOP, treadmill: "Increase speed at each third using the ranges shown." },
  race_pace: { feel: "Goal race rhythm — controlled and repeatable.", howToPace: "Stay in the range; this is about locking in rhythm, not going faster than goal pace.", mistakes: ["Running faster than race pace"], stopIf: STOP, treadmill: "Set the exact race-pace speed; treadmills are great for practising even pacing." },
  run_walk: { ...EASY, feel: "Run sections are easy and relaxed; walking breaks are part of the plan, not a failure.", howToPace: "If you can't talk while running, slow down. Finish wanting more.", mistakes: ["Running too fast during run intervals", "Skipping the walk breaks"] },
  time_trial: { feel: "A hard, honest effort — a benchmark, not a race against your best day.", howToPace: "Start controlled for the first quarter, then build. Even pacing gives the most accurate result.", mistakes: ["Going out too fast", "Doing it on a hilly or windy route"], stopIf: STOP, treadmill: "A treadmill time trial is fine; set 1% incline if you like and note it was indoors." },
  shakeout: { ...EASY, feel: "Short and easy to loosen up — you should feel fresher afterwards." },
  race: { feel: "Race effort — follow your pacing plan and run your own race.", howToPace: "Start controlled; settle into goal pace; finish strong.", mistakes: ["Starting too fast", "Trying new food or shoes"], stopIf: STOP, treadmill: "—", fueling: "Follow your race fueling plan." },
};

export function coachingFor(type: string): Coaching {
  return COACHING[type as WorkoutType] ?? EASY;
}
