import { APIError } from "better-auth/api";
import { randomBytes } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { getWorkspacePlanForEdition } from "@nodedrop/types";
import { isCommunity } from "../config/edition";
import { db } from "../db/client";
import { users } from "../db/schema/auth";
import { workspaces, workspaceMembers } from "../db/schema/workspace";
import { cloud, personalLabel, workspaceLabel } from "./domains";

export async function membership(userId: string, slug: string) {
  const [workspace] = await db.select({ id: workspaces.id, slug: workspaces.slug, role: workspaceMembers.role })
    .from(workspaces).innerJoin(workspaceMembers, eq(workspaceMembers.workspaceId, workspaces.id))
    .where(and(eq(workspaceMembers.userId, userId), eq(workspaces.slug, slug))).limit(1);
  return workspace;
}

export type WorkspaceTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

export async function workspaceAddressAvailable(slug: unknown) {
  if (!workspaceLabel(slug)) return false;
  const [existing] = await db.select({ id: workspaces.id }).from(workspaces).where(eq(workspaces.slug, slug)).limit(1);
  return !existing;
}

// Also runs on first login to repair an interrupted signup. Serialize retries per user.
export async function ensurePersonalWorkspace(userId: string) {
  return db.transaction(tx => provisionPersonalWorkspace(tx, userId));
}

export async function provisionPersonalWorkspace(tx: WorkspaceTransaction, userId: string, requested?: string) {
  const [user] = await tx.select({ name: users.name, current: users.defaultWorkspaceId })
    .from(users).where(eq(users.id, userId)).for("update");
  if (!user) throw new Error("Cannot provision workspace without an account");
  const existing = await tx.select({ id: workspaces.id, slug: workspaces.slug, owner: workspaces.ownerId })
    .from(workspaces).innerJoin(workspaceMembers, eq(workspaceMembers.workspaceId, workspaces.id))
    .where(eq(workspaceMembers.userId, userId));
  let selected = existing.find(w => w.id === user.current) ?? existing.find(w => w.owner === userId);
  if (!selected) {
    const { maxMembers, maxWorkflows, maxCredentials, maxExecutionsPerMonth } =
      getWorkspacePlanForEdition("free", isCommunity());
    const name = user.name ? user.name + "'s Workspace" : "My Workspace";
    if (requested !== undefined && !workspaceLabel(requested)) {
      throw new APIError("BAD_REQUEST", { code: "INVALID_WORKSPACE_ADDRESS", message: "Choose a valid workspace address." });
    }
    for (let attempt = 0; attempt < 6 && !selected; attempt++) {
      const slug = requested ?? personalLabel(cloud ? user.name?.trim().split(/\s+/)[0] ?? null : name, attempt ? randomBytes(5).toString("hex") : "");
      if (!workspaceLabel(slug)) continue;
      [selected] = await tx.insert(workspaces).values({
        slug, name, ownerId: userId, plan: "free", maxMembers, maxWorkflows, maxCredentials, maxExecutionsPerMonth,
      }).onConflictDoNothing({ target: workspaces.slug })
        .returning({ id: workspaces.id, slug: workspaces.slug, owner: workspaces.ownerId });
      if (requested && !selected) {
        throw new APIError("CONFLICT", {
          code: "WORKSPACE_ADDRESS_TAKEN", message: "That workspace address is taken. Choose another one.",
        });
      }
    }
    if (!selected) throw new Error("Workspace name allocation failed");
    await tx.insert(workspaceMembers).values({ workspaceId: selected.id, userId, role: "OWNER" });
  }
  if (user.current !== selected.id) {
    await tx.update(users).set({ defaultWorkspaceId: selected.id }).where(eq(users.id, userId));
  }
  return selected;
}
