// Screen-compat cases registry — every case here KEEPS its upstream UID (no code-fx:oblique/* card, no
// re-authoring). Groups: transitions (G10/S1), hud + impact (G10/S2), iris-regression (batch-1 precedent).
//
// Case files are delivered per upstream category; add new files to this list (and nothing else) when the G10
// batch grows. `screen-compat.mjs` re-exports SCREEN_COMPAT_CASES from here.
import { cases as transitionCases } from "./transitions.mjs";
import { cases as uiCases } from "./ui.mjs";
import { cases as irisCases } from "./iris.mjs";

export const SCREEN_COMPAT_CASES = Object.freeze([...transitionCases, ...uiCases, ...irisCases]);