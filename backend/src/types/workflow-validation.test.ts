import { expect, test } from "bun:test";
import { CreateWorkflowSchema, UpdateWorkflowSchema } from "./api";

test("workflow creation fills defaults while a rename leaves the graph and active flag alone", () => {
  const name = "New workflow";
  const created = CreateWorkflowSchema.parse({ name });
  expect(created.nodes).toEqual([]);
  expect(created.active).toBe(false);
  expect(created.settings.saveExecutionProgress).toBe(true);
  expect(UpdateWorkflowSchema.parse({ name })).toStrictEqual({ name });
  const explicit = { nodes: [], connections: [], active: false };
  expect(UpdateWorkflowSchema.parse(explicit)).toStrictEqual(explicit);
});
