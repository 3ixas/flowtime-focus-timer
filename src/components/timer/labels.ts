import type { Action, TimerKind } from "@/lib/session/engine";

/** The primary action's label in each state: a verb (DESIGN.md, Copy rules). */
export const PRIMARY: Record<TimerKind, string> = {
  start: "Start Focus",
  focus: "Take a break",
  breakOffer: "Start break",
  break: "Back to Focus",
  breakEnded: "Start Focus",
};

export const QUIET: Partial<Record<Action, string>> = {
  endSession: "End session",
  discard: "Discard",
};
