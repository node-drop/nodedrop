import { durableNode } from "./DurableNodes";
type Step = { id: string; type: string; parameters?: Record<string, unknown> };
type Link = {
  sourceNodeId: string;
  sourceOutput?: string;
  targetNodeId: string;
  targetInput?: string;
};
type Output = { branches?: Record<string, unknown>; main?: unknown };

export function carriesData(output: Output | undefined, port = "main"): boolean {
  const items = output?.branches ? output.branches[port || "main"] : output?.main;
  return Array.isArray(items) && items.length > 0;
}

/**
 * Plan one connected data-flow DAG. The same order is used by both engines.
 * All parents settle before a join, including skipped parents. Only a live
 * incoming edge can activate a node. Empty inputs keep their original slots.
 */
export function planDataFlow(nodes: Step[], connections: Link[], start: string) {
  const steps = new Map(nodes.map(node => [node.id, node]));
  if (!start || !steps.has(start) || steps.size !== nodes.length || steps.has("")) {
    throw new Error("Invalid workflow start or duplicate node ID");
  }
  const incoming = new Map<string, Link[]>();
  const outgoing = new Map<string, string[]>();
  const pending = new Map<string, number>();
  const ports = new Set<string>();
  for (const node of nodes) {
    if (node.type === "loop" && !["repeat", "field", "items"].includes(String(node.parameters?.loopOver))) {
      throw new Error("Loop requires a supported input mode");
    }
    if (node.type === "wait" && !["afterInterval", "atDateTime"].includes(String(node.parameters?.mode))) {
      throw new Error("Dedicated waits require a timer");
    }
    incoming.set(node.id, []);
    outgoing.set(node.id, []);
  }
  for (const link of connections) {
    const { sourceNodeId: from, targetNodeId: to } = link;
    const source = steps.get(from);
    if (!source || !steps.has(to)) throw new Error("Unknown workflow node");
    if (link.targetInput && link.targetInput !== "main") throw new Error("Unsupported service or named input");
    const port = link.sourceOutput || "main";
    if (source.type === "if-else" && !["true", "false"].includes(port)) throw new Error("Invalid conditional output");
    if (source.type === "switch" && !/^output\d+$/.test(port)) throw new Error("Invalid switch output");
    const key = JSON.stringify([from, port, to]);
    if (ports.has(key)) throw new Error("Duplicate workflow edge");
    ports.add(key);
    incoming.get(to)!.push(link);
    outgoing.get(from)!.push(to);
  }
  const hasWait = nodes.some(n => durableNode(n.type));
  const loops = nodes.filter(n => n.type === "loop");
  const loop = loops[0];
  if (loops.length > 1 || (loop && hasWait)) throw new Error("Nested loops and waits in loops are unsupported");
  const legs = connections.filter(link => link.sourceNodeId === loop?.id);
  if (loop && (legs.filter(edge => edge.sourceOutput === "loop").length !== 1 ||
      legs.filter(edge => edge.sourceOutput === "done").length !== 1 || legs.length !== 2)) {
    throw new Error("Expected one loop body and one completion edge");
  }
  for (const [id, links] of incoming) {
    if (loop && (links.length > 1 || (id !== loop.id && outgoing.get(id)!.length > 1))) {
      throw new Error("A loop requires separate linear body and completion paths");
    }
    if (hasWait && (links.length > 1 || outgoing.get(id)!.length > 1)) {
      throw new Error("A timer requires a linear workflow");
    }
    if ((id === start) !== (links.length === 0)) throw new Error("Expected one connected workflow start");
    pending.set(id, links.length);
  }

  // A stack preserves the editor's outgoing connection order when a branch
  // has several steps before a join. Each edge releases its target once.
  const ready = [start];
  const order: string[] = [];
  while (ready.length) {
    const id = ready.pop()!;
    order.push(id);
    const released: string[] = [];
    for (const to of outgoing.get(id)!) {
      const remaining = pending.get(to)! - 1;
      pending.set(to, remaining);
      if (remaining === 0) released.push(to);
    }
    for (let i = released.length - 1; i >= 0; i--) ready.push(released[i]);
  }
  if (order.length !== steps.size) throw new Error("Cycles are not supported in data flows");

  const leg = (name: string) => {
    const path: string[] = [];
    let id = legs.find(edge => edge.sourceOutput === name)?.targetNodeId;
    while (id) {
      path.push(id);
      id = outgoing.get(id)![0];
    }
    return path;
  };
  const body = leg("loop");
  const done = leg("done");
  return {
    order,
    // Both engines advance this iterator only after persisting the previous
    // step. Clear the body before each batch so a skipped node cannot reuse
    // a previous iteration's output.
    *sequence(outputs: Map<string, Output>, startIndex = 0) {
      if (!loop) {
        for (let i = startIndex; i < order.length; i++) yield order[i];
        return;
      }
      if (startIndex) throw new Error("Cannot resume mid-loop");
      for (const id of order) {
        if (id === loop.id) break;
        yield id;
      }
      // A maximum of 100,000 batches plus one call for the completion port.
      for (let iteration = 0; iteration <= 100000; iteration++) {
        outputs.delete(loop.id);
        yield loop.id;
        const result = outputs.get(loop.id);
        if (!result) return;
        const more = carriesData(result, "loop");
        const finished = carriesData(result, "done");
        if (more === finished) throw new Error("Loop did not select exactly one output");
        if (finished) {
          yield* done;
          return;
        }
        if (iteration === 100000) throw new Error("Loop exceeded the batch limit");
        for (const id of body) outputs.delete(id);
        yield* body;
      }
    },
    active(id: string, outputs: ReadonlyMap<string, Output>) {
      return id === start || !!incoming.get(id)?.some(link =>
        carriesData(outputs.get(link.sourceNodeId), link.sourceOutput));
    },
  };
}
