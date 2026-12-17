import { afterEach, expect, it, vi } from "vitest";
import { useNodeTypesStore } from "@/stores/nodeTypes";
import { getNodeTypeMetadata } from "@/utils/nodeTypeClassification";
import type { NodeType } from "@/types";

vi.mock("@/services/node", () => ({ nodeService: {} }));

afterEach(() => useNodeTypesStore.getState().setNodeTypes([]));

it("replaces only the matching node and refreshes the classification cache", () => {
  const { setNodeTypes, updateNodeType } = useNodeTypesStore.getState();
  const first = { name: "source", group: ["trigger"], canBeDisabled: true } as NodeType;
  const other = { name: "sink", group: ["action"], canBeDisabled: true } as NodeType;
  setNodeTypes([first, other]);
  const updated = { ...first, canBeDisabled: false };
  updateNodeType(updated);
  const { nodeTypes } = useNodeTypesStore.getState();
  expect(nodeTypes).toEqual([updated, other]);
  expect(nodeTypes[1]).toBe(other);
  expect(getNodeTypeMetadata("source")?.canBeDisabled).toBe(false);
  expect(getNodeTypeMetadata("sink")?.canBeDisabled).toBe(true);
});
