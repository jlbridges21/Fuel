/** Answers for the one-question cancellation survey (client-safe). */
export const CANCEL_REASONS = [
  { value: "too_expensive", label: "It costs too much" },
  { value: "not_using", label: "I wasn't using it enough" },
  { value: "estimates", label: "The estimates weren't accurate enough for me" },
  { value: "missing_feature", label: "It's missing something I need" },
  { value: "other_app", label: "I switched to another app" },
  { value: "taking_break", label: "I'm taking a break from tracking" },
  { value: "other", label: "Something else" },
] as const;

export type CancelReason = (typeof CANCEL_REASONS)[number]["value"];
export const CANCEL_REASON_VALUES = CANCEL_REASONS.map((r) => r.value) as [CancelReason, ...CancelReason[]];
export const CANCEL_COMMENT_MAX = 500;
/** Comments this short are kept in the event; longer ones only record their length. */
export const CANCEL_COMMENT_STORED_MAX = 200;
