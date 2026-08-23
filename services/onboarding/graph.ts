// The setup interview graph.
//
//   extract -> (researcher | skillScout) -> pathNavigator -> interview | architect
//
// researcher and skillScout are a fan-out: both run in the same superstep and
// pathNavigator waits for both, so the operator sees research and skill chips
// resolve while their answer is still being processed.

import { END, MemorySaver, START, StateGraph } from "@langchain/langgraph";
import { OnboardingState, type OnboardingStateType } from "./state.js";
import { extractNode } from "./nodes/extract.js";
import { researcherNode } from "./nodes/researcher.js";
import { skillScoutNode } from "./nodes/skillScout.js";
import { pathNavigatorNode } from "./nodes/pathNavigator.js";
import { interviewNode } from "./nodes/interview.js";
import { architectNode } from "./nodes/architect.js";

function route(state: OnboardingStateType): "interview" | "architect" {
  return state.decision?.action === "compile" ? "architect" : "interview";
}

export function buildGraph() {
  const graph = new StateGraph(OnboardingState)
    .addNode("extract", extractNode)
    .addNode("researcher", researcherNode)
    .addNode("skillScout", skillScoutNode)
    .addNode("pathNavigator", pathNavigatorNode)
    .addNode("interview", interviewNode)
    .addNode("architect", architectNode)
    .addEdge(START, "extract")
    .addEdge("extract", "researcher")
    .addEdge("extract", "skillScout")
    .addEdge("researcher", "pathNavigator")
    .addEdge("skillScout", "pathNavigator")
    .addConditionalEdges("pathNavigator", route, {
      interview: "interview",
      architect: "architect",
    })
    .addEdge("interview", END)
    .addEdge("architect", END);

  return graph.compile({ checkpointer: new MemorySaver() });
}

export type OnboardingGraph = ReturnType<typeof buildGraph>;
