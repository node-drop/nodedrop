import { Router, type Response } from "express";
import { and, asc, count, eq, gt, inArray, isNull } from "drizzle-orm";
import { v5 as uuidV5 } from "uuid";
import { z } from "zod";
import { db } from "../db/client";
import { credentials } from "../db/schema/credentials";
import { variables } from "../db/schema/variables";
import { workflowEnvironments, workflows } from "../db/schema/workflows";
import { workspaces } from "../db/schema/workspace";
import { requireAuth } from "../middleware/auth";
import { AppError, asyncHandler } from "../middleware/errorHandler";
import { requireWorkspace, requireWorkspaceRole, type WorkspaceRequest } from "../middleware/workspace";
import { CreateWorkflowSchema } from "../types/api";

const router = Router();
router.use(requireAuth, requireWorkspace, requireWorkspaceRole(["OWNER", "ADMIN"]));

const optionsSchema = z.object({
  includeWorkflows: z.boolean().default(true),
  includeVariables: z.boolean().default(true),
  includeEnvironments: z.boolean().default(true),
  includeCredentials: z.boolean().default(true),
  // Only an explicit caller choice may bind a destination secret. Never trust a
  // credential ID, name or binding table supplied by the portable file itself.
  credentialBindings: z.record(z.string(), z.string().min(1)).default({}),
});
const id = z.string().min(1);
const backupSchema = z.object({
  version: z.literal("1.0.0"),
  workflows: z.array(CreateWorkflowSchema.extend({ id })),
  variables: z.array(z.object({
    id: id.optional(), key: id, value: z.string(), description: z.string().nullish(),
    scope: z.enum(["GLOBAL", "LOCAL"]), workflowId: id.nullish(),
  })),
  credentials: z.array(z.object({ id, name: id, type: id })),
  environments: z.array(z.object({
    id: id.optional(), workflowId: id, environment: z.enum(["DEVELOPMENT", "STAGING", "PRODUCTION"]),
    version: id, nodes: CreateWorkflowSchema.shape.nodes, connections: CreateWorkflowSchema.shape.connections,
    triggers: CreateWorkflowSchema.shape.triggers, settings: CreateWorkflowSchema.shape.settings,
    variables: z.record(z.string(), z.unknown()).default({}),
  })),
});

function invalid(message: string): never {
  throw new AppError(message, 400, "INVALID_BACKUP");
}

function options(req: WorkspaceRequest) {
  const result = optionsSchema.safeParse(req.body?.options ?? {});
  return result.success ? result.data : invalid("Invalid backup options");
}

// Environments inherit access from their parent workflow. Keep the same scope
// for counts and export, including when a user belongs to several workspaces.
function scope(req: WorkspaceRequest) {
  const userId = req.user!.id;
  const workspaceId = req.workspace!.workspaceId;
  const workflow = and(eq(workflows.userId, userId), eq(workflows.workspaceId, workspaceId));
  return {
    userId, workspaceId, workflow,
    variable: and(eq(variables.userId, userId), eq(variables.workspaceId, workspaceId)),
    credential: and(eq(credentials.userId, userId), eq(credentials.workspaceId, workspaceId)),
    environment: inArray(workflowEnvironments.workflowId, db.select({ id: workflows.id }).from(workflows).where(workflow)),
  };
}

router.get("/summary", asyncHandler(async (req: WorkspaceRequest, res: Response) => {
  const s = scope(req);
  const [flows, vars, creds, envs] = await Promise.all([
    db.$count(workflows, s.workflow), db.$count(variables, s.variable),
    db.$count(credentials, s.credential), db.$count(workflowEnvironments, s.environment),
  ]);
  res.json({ success: true, data: { workflows: flows, variables: vars, credentials: creds, environments: envs } });
}));

router.post("/export", asyncHandler(async (req: WorkspaceRequest, res: Response) => {
  const s = scope(req);
  const opt = options(req);
  const data = await db.transaction(async tx => {
    const rows: (typeof workflows.$inferSelect)[] = [];
    if (opt.includeWorkflows) {
      const pageSize = 250;
      for (;;) {
        const last = rows.at(-1);
        const page = await tx.select().from(workflows)
          .where(and(s.workflow, last ? gt(workflows.id, last.id) : undefined))
          .orderBy(asc(workflows.id)).limit(pageSize);
        rows.push(...page);
        if (page.length < pageSize) break;
      }
    }
    return {
      version: "1.0.0", exportedAt: new Date().toISOString(), userId: s.userId,
      workflows: rows,
      variables: opt.includeVariables ? await tx.select().from(variables).where(s.variable) : [],
      environments: opt.includeEnvironments ? await tx.select().from(workflowEnvironments).where(s.environment) : [],
      credentials: opt.includeCredentials ? await tx.select({
        id: credentials.id, name: credentials.name, type: credentials.type,
      }).from(credentials).where(s.credential) : [],
    };
  }, { isolationLevel: "repeatable read", accessMode: "read only" });
  res.set("Cache-Control", "no-store").json({ success: true, data });
}));

router.post("/import", asyncHandler(async (req: WorkspaceRequest, res: Response) => {
  const s = scope(req);
  const opt = options(req);
  const parsed = backupSchema.safeParse(req.body?.data);
  if (!parsed.success) invalid("Unsupported backup version or invalid records");
  const source = parsed.data;
  const selected = opt.includeWorkflows ? source.workflows : [];
  if (!opt.includeWorkflows && !opt.includeVariables && !opt.includeCredentials && !opt.includeEnvironments) {
    invalid("Select at least one group to import");
  }
  const ids = new Map<string, string>();
  for (const flow of selected) {
    if (ids.has(flow.id)) invalid("Duplicate workflow ID");
    // A repeat import from the same source must not silently duplicate a graph.
    ids.set(flow.id, uuidV5(JSON.stringify(["nodedrop/import/v1", s.workspaceId, s.userId, flow.id]), uuidV5.URL));
  }
  const parent = (oldId: string) => ids.get(oldId) ?? invalid("Include each referenced workflow in this import");
  function remap(records: { id?: string }[]) {
    const mapped = new Map<string, string>();
    for (const { id } of records) {
      if (!id) continue;
      if (mapped.has(id)) invalid("Duplicate record ID");
      mapped.set(id, crypto.randomUUID());
    }
    return mapped;
  }
  const vars = remap(opt.includeVariables ? source.variables : []);
  const envs = remap(opt.includeEnvironments ? source.environments : []);
  const metadata = new Map(source.credentials.map(row => [row.id, row.type]));
  if (metadata.size !== source.credentials.length) invalid("Duplicate credential ID");
  const bindings = new Map(Object.entries(opt.credentialBindings));
  if (!opt.includeCredentials && bindings.size) invalid("Enable credentials before selecting bindings");
  const types = await global.nodeService.getNodeTypes({ workspaceId: s.workspaceId });
  const fields = new Map(types.map(type => [type.name,
    new Set((type.properties ?? []).filter(property => property.type === "credential").map(property => property.name))
  ]));
  let needsCredentials = false;
  function graph(record: { nodes: z.infer<typeof CreateWorkflowSchema>["nodes"]; connections: z.infer<typeof CreateWorkflowSchema>["connections"] }) {
    const nodes = new Set(record.nodes.map(node => node.id));
    if (nodes.size !== record.nodes.length || nodes.has("")) invalid("Invalid or duplicate node ID");
    const edges = new Set<string>();
    for (const edge of record.connections) {
      if (!edge.id || edges.has(edge.id) || !nodes.has(edge.sourceNodeId) || !nodes.has(edge.targetNodeId)) {
        invalid("Invalid connection in backup");
      }
      edges.add(edge.id);
    }
    return record.nodes.map(node => {
      const parameters = { ...node.parameters };
      const credentialFields = fields.get(node.type);
      for (const [name, value] of Object.entries(parameters)) {
        if (typeof value !== "string" || !value) continue;
        if (credentialFields?.has(name) || /credentialId$/i.test(name) ||
            (name === "authentication" && metadata.has(value))) {
          const linked = bindings.get(value);
          if (linked) parameters[name] = linked;
          else {
            delete parameters[name];
            needsCredentials = true;
          }
        } else if (name === "workflowId" || name === "targetWorkflowId") parameters[name] = parent(value);
        else if (name === "environmentId") parameters[name] = envs.get(value) ?? invalid("Missing referenced environment");
        else if (name === "variableId") parameters[name] = vars.get(value) ?? invalid("Missing referenced variable");
      }
      const linked = (node.credentials ?? []).flatMap(old => {
        const replacement = bindings.get(old);
        if (!replacement) needsCredentials = true;
        return replacement ? [replacement] : [];
      });
      return { ...node, parameters, credentials: linked };
    });
  }
  const result = {
    workflows: { imported: 0, errors: [] as string[] },
    variables: { imported: 0, errors: [] as string[] },
    environments: { imported: 0, errors: [] as string[] },
    credentials: { imported: 0, errors: [] as string[] },
  };
  await db.transaction(async tx => {
    const [workspace] = await tx.select({ limit: workspaces.maxWorkflows }).from(workspaces)
      .where(eq(workspaces.id, s.workspaceId)).for("update");
    if (!workspace) invalid("Destination workspace does not exist");
    for (const [from, to] of bindings) {
      const expected = metadata.get(from);
      const [match] = await tx.select({ type: credentials.type }).from(credentials)
        .where(and(s.credential, eq(credentials.id, to))).for("share");
      if (!expected || !match || match.type !== expected) invalid("Invalid destination credential binding");
    }
    if (ids.size) {
      const [duplicate] = await tx.select({ id: workflows.id }).from(workflows)
        .where(and(s.workflow, inArray(workflows.id, Array.from(ids.values())))).limit(1);
      if (duplicate) throw new AppError("This workflow was already imported into this workspace", 409, "BACKUP_CONFLICT");
    }
    const [{ total }] = await tx.select({ total: count() }).from(workflows)
      .where(eq(workflows.workspaceId, s.workspaceId));
    const limit = workspace.limit ?? 100;
    if (limit !== -1 && total + selected.length > limit) invalid("Workspace workflow limit exceeded");
    for (const flow of selected) {
      await tx.insert(workflows).values({
        id: parent(flow.id), name: flow.name, description: flow.description, tags: flow.tags,
        category: flow.category, userId: s.userId, workspaceId: s.workspaceId, active: false,
        nodes: graph(flow),
        connections: flow.connections, triggers: flow.triggers, settings: flow.settings,
      });
      result.workflows.imported++;
    }
    for (const variable of opt.includeVariables ? source.variables : []) {
      const workflowId = variable.workflowId ? parent(variable.workflowId) : null;
      const [existing] = await tx.select({ id: variables.id }).from(variables).where(and(
        s.variable, eq(variables.key, variable.key),
        workflowId ? eq(variables.workflowId, workflowId) : isNull(variables.workflowId)
      )).limit(1);
      if (existing) invalid("Duplicate variable in the destination workspace");
      await tx.insert(variables).values({ ...variable, id: variable.id ? vars.get(variable.id) : undefined, userId: s.userId, workspaceId: s.workspaceId, workflowId });
      result.variables.imported++;
    }
    const environments = new Set<string>();
    for (const env of opt.includeEnvironments ? source.environments : []) {
      const key = JSON.stringify([env.workflowId, env.environment]);
      if (environments.has(key)) invalid("Duplicate workflow environment");
      environments.add(key);
      await tx.insert(workflowEnvironments).values({
        ...env, id: env.id ? envs.get(env.id) : undefined, workflowId: parent(env.workflowId), active: false, status: "DRAFT",
        nodes: graph(env),
      });
      result.environments.imported++;
    }
  });
  const incomplete = needsCredentials || (opt.includeCredentials && bindings.size < metadata.size);
  if (incomplete) result.credentials.errors.push("Reconnect missing credentials before activation.");
  res.json({ success: true, data: { ...result, status: incomplete ? "partial" : "complete", linkedCredentials: bindings.size } });
}));

export { router as backupRoutes };
