import type { ScenarioScript } from "./types";
import { SCENARIO_A } from "./scenario-a";

// Roteiros com fluxo de sete etapas. Os cenários C, E e F nascem no motor de conversa e no monitor.
export const SCENARIOS: Record<string, ScenarioScript> = {
  A: SCENARIO_A,
};
