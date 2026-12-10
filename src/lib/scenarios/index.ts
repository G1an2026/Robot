import type { ScenarioScript } from "./types";
import { SCENARIO_A } from "./scenario-a";
import { SCENARIO_B } from "./scenario-b";
import { SCENARIO_D } from "./scenario-d";

// Roteiros com fluxo de sete etapas. Os cenários C, E e F nascem no motor de conversa e no monitor.
export const SCENARIOS: Record<string, ScenarioScript> = {
  A: SCENARIO_A,
  B: SCENARIO_B,
  D: SCENARIO_D,
};
