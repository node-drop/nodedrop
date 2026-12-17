import { expect, test } from "bun:test";
import { planDataFlow } from "./DataFlowPlan";

const step = (id: string, type = "set") => ({ id, type });
const edge = (sourceNodeId: string, targetNodeId: string, sourceOutput = "main") =>
  ({ sourceNodeId, targetNodeId, sourceOutput });
const gate = step("gate", "if-else");

test("a skipped arm settles and the join runs once after the active arm", () => {
  const plan = planDataFlow([gate, step("yes"), step("no"), step("skip"), step("join", "merge")],
    [edge("gate", "yes", "true"), edge("gate", "no", "false"), edge("no", "skip"),
     edge("yes", "join"), edge("skip", "join")], "gate");
  const calls = [];
  const outputs = new Map<string, { main?: unknown; branches?: Record<string, unknown> }>();
  for (const id of plan.order) {
    if (!plan.active(id, outputs)) continue;
    calls.push(id);
    outputs.set(id, id === "gate" ? { branches: { true: [1], false: [] } } : { main: [1] });
  }
  expect(calls).toEqual(["gate", "yes", "join"]);
  expect(plan.active("join", new Map([["yes", { main: [] }]]))).toBe(false);
});

test("two ports feeding the same join release it once", () => {
  const plan = planDataFlow([gate, step("join", "merge")],
    [edge("gate", "join", "true"), edge("gate", "join", "false")], "gate");
  expect(plan.order).toEqual(["gate", "join"]);
  expect(plan.active("join", new Map([["gate", { branches: { true: [], false: [1] } }]]))).toBe(true);
});

test("invalid inputs do not schedule side effects", () => {
  const nodes = [step("a"), step("b")];
  const link = edge("a", "b");
  expect(() => planDataFlow(nodes, [link, link], "a")).toThrow();
  expect(() => planDataFlow(nodes, [{ ...link, targetInput: "toolService" }], "a")).toThrow();
  expect(() => planDataFlow([gate, step("b")], [edge("gate", "b")], "gate")).toThrow();
  expect(() => planDataFlow(nodes, [link, edge("b", "a")], "a")).toThrow();
});
