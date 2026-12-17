import { db } from "../db/client";
import {
  workflowEnvironments,
  workflowEnvironmentDeployments,
  workflows,
} from "../db/schema";
import { workflowScope } from "./execution/ExecutionAccess";
import { eq, and, desc, sql, inArray } from "drizzle-orm";
import {
  CreateEnvironmentInput,
  DeployEnvironmentInput,
  DeploymentStatus,
  EnvironmentComparison,
  EnvironmentDeploymentHistory,
  EnvironmentStatus,
  EnvironmentSummary,
  EnvironmentType,
  PromoteEnvironmentInput,
  RollbackEnvironmentInput,
  UpdateEnvironmentInput,
  WorkflowEnvironment,
} from "../types/environment";
import { AppError } from "../utils/errors";

/**
 * Service for managing workflow environments using Drizzle ORM
 * Handles deployment, promotion, rollback, and comparison of workflows across environments
 */
export class WorkflowEnvironmentServiceDrizzle {
  constructor(private readonly workspaceId: string) {
    if (!workspaceId) throw new AppError("Workspace required", 403);
  }

  private scope(workflowId: string, userId: string, write = false) {
    return and(eq(workflows.id, workflowId), workflowScope(userId, this.workspaceId, write));
  }

  private writableEnvironment(workflowId: string, userId: string) {
    return inArray(workflowEnvironments.workflowId,
      db.select({ id: workflows.id }).from(workflows).where(this.scope(workflowId, userId, true)));
  }

  /**
   * Get all environments for a workflow
   */
  async getWorkflowEnvironments(
    workflowId: string,
    userId: string
  ): Promise<WorkflowEnvironment[]> {
    // Verify workflow ownership
    await this.verifyWorkflowOwnership(workflowId, userId);

    const environments = await db.query.workflowEnvironments.findMany({
      where: eq(workflowEnvironments.workflowId, workflowId),
      orderBy: workflowEnvironments.environment,
    });

    return environments as any[];
  }

  /**
   * Get a specific environment
   */
  async getEnvironment(
    workflowId: string,
    environment: EnvironmentType,
    userId: string
  ): Promise<WorkflowEnvironment | null> {
    // Verify workflow ownership
    await this.verifyWorkflowOwnership(workflowId, userId);

    const env = await db.query.workflowEnvironments.findFirst({
      where: and(
        eq(workflowEnvironments.workflowId, workflowId),
        eq(workflowEnvironments.environment, environment)
      ),
    });

    return env as any;
  }

  /**
   * Create or initialize an environment from current workflow state
   */
  async createEnvironment(
    userId: string,
    input: CreateEnvironmentInput
  ): Promise<WorkflowEnvironment> {
    const { workflowId, environment, version, deploymentNote } = input;

    // Verify workflow ownership
    await this.verifyWorkflowOwnership(workflowId, userId, true);

    // Check if environment already exists
    const existing = await db.query.workflowEnvironments.findFirst({
      where: and(
        this.writableEnvironment(workflowId, userId),
        eq(workflowEnvironments.environment, environment)
      ),
    });

    if (existing) {
      throw new AppError(
        `Environment ${environment} already exists for this workflow`,
        400
      );
    }

    // Get current workflow state
    const workflow = await db.query.workflows.findFirst({
      where: this.scope(workflowId, userId, true),
    });

    if (!workflow) {
      throw new AppError("Workflow not found", 404);
    }

    // Create environment with current workflow state
    const [newEnvironment] = await db
      .insert(workflowEnvironments)
      .values({
        workflowId,
        environment,
        version: version || "1.0.0",
        nodes: workflow.nodes as any,
        connections: workflow.connections as any,
        triggers: workflow.triggers as any,
        settings: workflow.settings as any,
        variables: {},
        status: EnvironmentStatus.DRAFT,
        active: false,
        deployedAt: new Date(),
        deployedBy: userId,
        deploymentNote,
      })
      .returning();

    // Create deployment record
    await this.createDeploymentRecord(
      newEnvironment.id,
      userId,
      version || "1.0.0",
      undefined,
      deploymentNote,
      newEnvironment
    );

    return newEnvironment as any;
  }

  /**
   * Update an environment with current workflow state
   * This syncs the environment with the latest workflow changes
   */
  async updateEnvironment(
    workflowId: string,
    userId: string,
    input: UpdateEnvironmentInput
  ): Promise<WorkflowEnvironment> {
    const {
      environment,
      version,
      deploymentNote,
      copyVariables = false,
    } = input;

    // Verify workflow ownership
    await this.verifyWorkflowOwnership(workflowId, userId, true);

    // Get current workflow state
    const workflow = await db.query.workflows.findFirst({
      where: this.scope(workflowId, userId, true),
    });

    if (!workflow) {
      throw new AppError("Workflow not found", 404);
    }

    // Get existing environment
    const existingEnv = await db.query.workflowEnvironments.findFirst({
      where: and(
        this.writableEnvironment(workflowId, userId),
        eq(workflowEnvironments.environment, environment)
      ),
    });

    if (!existingEnv) {
      throw new AppError(`Environment ${environment} not found`, 404);
    }

    // Calculate new version if not provided
    const newVersion = version || this.incrementVersion(existingEnv.version);

    // Update environment with current workflow state
    const [updatedEnv] = await db
      .update(workflowEnvironments)
      .set({
        version: newVersion,
        nodes: workflow.nodes as any,
        connections: workflow.connections as any,
        triggers: workflow.triggers as any,
        settings: workflow.settings as any,
        variables: copyVariables
          ? ((workflow as any).variables || existingEnv.variables)
          : existingEnv.variables,
        deployedAt: new Date(),
        deployedBy: userId,
        deploymentNote:
          deploymentNote || `Updated from workflow (v${newVersion})`,
      })
      .where(and(eq(workflowEnvironments.id, existingEnv.id), this.writableEnvironment(workflowId, userId)))
      .returning();

    // Create deployment record
    await this.createDeploymentRecord(
      updatedEnv.id,
      userId,
      newVersion,
      undefined,
      deploymentNote || `Updated from workflow (v${newVersion})`,
      updatedEnv
    );

    return updatedEnv as any;
  }

  /**
   * Deploy workflow from one environment to another
   */
  async deployToEnvironment(
    workflowId: string,
    userId: string,
    input: DeployEnvironmentInput
  ): Promise<WorkflowEnvironment> {
    const {
      sourceEnvironment,
      targetEnvironment,
      version,
      deploymentNote,
      copyVariables = true,
      activateAfterDeploy = false,
    } = input;

    // Verify workflow ownership
    await this.verifyWorkflowOwnership(workflowId, userId, true);

    // Get source environment
    const source = await db.query.workflowEnvironments.findFirst({
      where: and(
        this.writableEnvironment(workflowId, userId),
        eq(workflowEnvironments.environment, sourceEnvironment)
      ),
    });

    if (!source) {
      throw new AppError(
        `Source environment ${sourceEnvironment} not found`,
        404
      );
    }

    // Calculate new version if not provided
    const newVersion = version || this.incrementVersion(source.version);

    // Check if target environment exists
    const existingTarget = await db.query.workflowEnvironments.findFirst({
      where: and(
        this.writableEnvironment(workflowId, userId),
        eq(workflowEnvironments.environment, targetEnvironment)
      ),
    });

    let targetEnv: any;

    if (existingTarget) {
      // Update existing environment
      const [updated] = await db
        .update(workflowEnvironments)
        .set({
          version: newVersion,
          nodes: source.nodes as any,
          connections: source.connections as any,
          triggers: source.triggers as any,
          settings: source.settings as any,
          variables: copyVariables
            ? (source.variables as any)
            : (existingTarget.variables as any),
          deployedAt: new Date(),
          deployedBy: userId,
          deploymentNote,
          active: activateAfterDeploy,
          status: activateAfterDeploy
            ? EnvironmentStatus.ACTIVE
            : EnvironmentStatus.INACTIVE,
        })
        .where(and(eq(workflowEnvironments.id, existingTarget.id), this.writableEnvironment(workflowId, userId)))
        .returning();
      targetEnv = updated;
    } else {
      // Create new environment
      const [created] = await db
        .insert(workflowEnvironments)
        .values({
          workflowId,
          environment: targetEnvironment,
          version: newVersion,
          nodes: source.nodes as any,
          connections: source.connections as any,
          triggers: source.triggers as any,
          settings: source.settings as any,
          variables: copyVariables ? (source.variables as any) : {},
          deployedAt: new Date(),
          deployedBy: userId,
          deploymentNote,
          active: activateAfterDeploy,
          status: activateAfterDeploy
            ? EnvironmentStatus.ACTIVE
            : EnvironmentStatus.DRAFT,
        })
        .returning();
      targetEnv = created;
    }

    // Create deployment record
    await this.createDeploymentRecord(
      targetEnv.id,
      userId,
      newVersion,
      sourceEnvironment,
      deploymentNote,
      targetEnv
    );

    return targetEnv;
  }

  /**
   * Promote environment (dev → staging → production)
   */
  async promoteEnvironment(
    workflowId: string,
    currentEnvironment: EnvironmentType,
    userId: string,
    input: PromoteEnvironmentInput
  ): Promise<WorkflowEnvironment> {
    const promotionMap: Record<EnvironmentType, EnvironmentType | null> = {
      [EnvironmentType.DEVELOPMENT]: EnvironmentType.STAGING,
      [EnvironmentType.STAGING]: EnvironmentType.PRODUCTION,
      [EnvironmentType.PRODUCTION]: null,
    };

    const targetEnvironment = promotionMap[currentEnvironment];

    if (!targetEnvironment) {
      throw new AppError("Cannot promote from production environment", 400);
    }

    return this.deployToEnvironment(workflowId, userId, {
      sourceEnvironment: currentEnvironment,
      targetEnvironment,
      version: input.version,
      deploymentNote: input.deploymentNote,
      copyVariables: true,
      activateAfterDeploy: input.activateAfterDeploy,
    });
  }

  /**
   * Rollback environment to a previous deployment
   */
  async rollbackEnvironment(
    workflowId: string,
    environment: EnvironmentType,
    userId: string,
    input: RollbackEnvironmentInput
  ): Promise<WorkflowEnvironment> {
    const { deploymentId, deploymentNote } = input;

    // Verify workflow ownership
    await this.verifyWorkflowOwnership(workflowId, userId, true);

    // Get deployment record with environment
    const deployment = await db.query.workflowEnvironmentDeployments.findFirst({
      where: and(eq(workflowEnvironmentDeployments.id, deploymentId),
        inArray(workflowEnvironmentDeployments.environmentId, db.select({ id: workflowEnvironments.id })
          .from(workflowEnvironments).where(and(this.writableEnvironment(workflowId, userId),
            eq(workflowEnvironments.environment, environment))))),
      with: { environment: true },
    });

    if (!deployment) throw new AppError("Deployment record not found", 404);

    const snapshot = deployment.snapshot as any;

    // Update environment with snapshot data
    const [rolledBackEnv] = await db
      .update(workflowEnvironments)
      .set({
        version: this.incrementVersion(deployment.environment.version),
        nodes: snapshot.nodes,
        connections: snapshot.connections,
        triggers: snapshot.triggers,
        settings: snapshot.settings,
        variables: snapshot.variables,
        deployedAt: new Date(),
        deployedBy: userId,
        deploymentNote:
          deploymentNote || `Rollback to version ${deployment.version}`,
      })
      .where(and(eq(workflowEnvironments.id, deployment.environmentId), this.writableEnvironment(workflowId, userId)))
      .returning();

    // Create rollback deployment record
    await db.insert(workflowEnvironmentDeployments).values({
      environmentId: deployment.environmentId,
      version: rolledBackEnv.version,
      deployedBy: userId,
      deployedAt: new Date(),
      deploymentNote:
        deploymentNote || `Rollback to version ${deployment.version}`,
      snapshot: snapshot,
      status: DeploymentStatus.ROLLBACK,
      rollbackFrom: deploymentId,
    });

    return rolledBackEnv as any;
  }

  /**
   * Compare two environments
   */
  async compareEnvironments(
    workflowId: string,
    sourceEnvironment: EnvironmentType,
    targetEnvironment: EnvironmentType,
    userId: string
  ): Promise<EnvironmentComparison> {
    // Verify workflow ownership
    await this.verifyWorkflowOwnership(workflowId, userId);

    // Get both environments
    const source = await this.getEnvironment(
      workflowId,
      sourceEnvironment,
      userId
    );
    const target = await this.getEnvironment(
      workflowId,
      targetEnvironment,
      userId
    );

    if (!source) {
      throw new AppError(
        `Source environment ${sourceEnvironment} not found`,
        404
      );
    }

    if (!target) {
      throw new AppError(
        `Target environment ${targetEnvironment} not found`,
        404
      );
    }

    // Compare nodes
    const sourceNodes = (source.nodes as any[]) || [];
    const targetNodes = (target.nodes as any[]) || [];
    const sourceNodeIds = new Set(sourceNodes.map((n) => n.id));
    const targetNodeIds = new Set(targetNodes.map((n) => n.id));

    const addedNodes = sourceNodes.filter((n) => !targetNodeIds.has(n.id));
    const removedNodes = targetNodes.filter((n) => !sourceNodeIds.has(n.id));
    const modifiedNodes = sourceNodes.filter((sn) => {
      const tn = targetNodes.find((n) => n.id === sn.id);
      return tn && JSON.stringify(sn) !== JSON.stringify(tn);
    });

    // Compare connections
    const sourceConnections = (source.connections as any[]) || [];
    const targetConnections = (target.connections as any[]) || [];
    const sourceConnectionIds = new Set(sourceConnections.map((c) => c.id));
    const targetConnectionIds = new Set(targetConnections.map((c) => c.id));

    const addedConnections = sourceConnections.filter(
      (c) => !targetConnectionIds.has(c.id)
    );
    const removedConnections = targetConnections.filter(
      (c) => !sourceConnectionIds.has(c.id)
    );

    // Compare triggers
    const sourceTriggers = (source.triggers as any[]) || [];
    const targetTriggers = (target.triggers as any[]) || [];
    const sourceTriggerIds = new Set(sourceTriggers.map((t) => t.id));
    const targetTriggerIds = new Set(targetTriggers.map((t) => t.id));

    const addedTriggers = sourceTriggers.filter(
      (t) => !targetTriggerIds.has(t.id)
    );
    const removedTriggers = targetTriggers.filter(
      (t) => !sourceTriggerIds.has(t.id)
    );
    const modifiedTriggers = sourceTriggers.filter((st) => {
      const tt = targetTriggers.find((t) => t.id === st.id);
      return tt && JSON.stringify(st) !== JSON.stringify(tt);
    });

    // Compare settings
    const sourceSettings = (source.settings as Record<string, any>) || {};
    const targetSettings = (target.settings as Record<string, any>) || {};
    const changedSettings: Array<{
      key: string;
      sourceValue: any;
      targetValue: any;
    }> = [];

    const allSettingKeys = new Set([
      ...Object.keys(sourceSettings),
      ...Object.keys(targetSettings),
    ]);

    allSettingKeys.forEach((key) => {
      if (
        JSON.stringify(sourceSettings[key]) !==
        JSON.stringify(targetSettings[key])
      ) {
        changedSettings.push({
          key,
          sourceValue: sourceSettings[key],
          targetValue: targetSettings[key],
        });
      }
    });

    // Compare variables
    const sourceVariables = (source.variables as Record<string, any>) || {};
    const targetVariables = (target.variables as Record<string, any>) || {};
    const sourceVarKeys = new Set(Object.keys(sourceVariables));
    const targetVarKeys = new Set(Object.keys(targetVariables));

    const addedVariables = Array.from(sourceVarKeys).filter(
      (k) => !targetVarKeys.has(k)
    );
    const removedVariables = Array.from(targetVarKeys).filter(
      (k) => !sourceVarKeys.has(k)
    );
    const modifiedVariables = Array.from(sourceVarKeys).filter(
      (k) =>
        targetVarKeys.has(k) &&
        JSON.stringify(sourceVariables[k]) !==
          JSON.stringify(targetVariables[k])
    );

    return {
      workflowId,
      sourceEnvironment,
      targetEnvironment,
      differences: {
        nodes: {
          added: addedNodes,
          removed: removedNodes,
          modified: modifiedNodes,
        },
        connections: {
          added: addedConnections,
          removed: removedConnections,
        },
        triggers: {
          added: addedTriggers,
          removed: removedTriggers,
          modified: modifiedTriggers,
        },
        settings: {
          changed: changedSettings,
        },
        variables: {
          added: addedVariables,
          removed: removedVariables,
          modified: modifiedVariables,
        },
      },
      sourceVersion: source.version,
      targetVersion: target.version,
    };
  }

  /**
   * Get environment summary for all environments
   */
  async getEnvironmentSummaries(
    workflowId: string,
    userId: string
  ): Promise<EnvironmentSummary[]> {
    // Verify workflow ownership
    await this.verifyWorkflowOwnership(workflowId, userId);

    const environments = await db.query.workflowEnvironments.findMany({
      where: eq(workflowEnvironments.workflowId, workflowId),
      with: {
        deployments: {
          orderBy: desc(workflowEnvironmentDeployments.deployedAt),
          limit: 1,
        },
      },
    });

    return environments.map((env) => {
      const nodes = (env.nodes as any[]) || [];
      const lastDeployment = env.deployments[0];

      return {
        environment: env.environment as EnvironmentType,
        version: env.version,
        status: env.status as EnvironmentStatus,
        active: env.active || false,
        nodeCount: nodes.length,
        lastDeployment: lastDeployment && lastDeployment.deployedAt
          ? {
              deployedAt: lastDeployment.deployedAt,
              deployedBy: lastDeployment.deployedBy,
              note: lastDeployment.deploymentNote || undefined,
            }
          : undefined,
      };
    });
  }

  /**
   * Get deployment history for an environment
   */
  async getDeploymentHistory(
    workflowId: string,
    environment: EnvironmentType,
    userId: string,
    page: number = 1,
    limit: number = 20
  ): Promise<EnvironmentDeploymentHistory> {
    // Verify workflow ownership
    await this.verifyWorkflowOwnership(workflowId, userId);

    // Get environment
    const env = await db.query.workflowEnvironments.findFirst({
      where: and(
        eq(workflowEnvironments.workflowId, workflowId),
        eq(workflowEnvironments.environment, environment)
      ),
    });

    if (!env) {
      throw new AppError(`Environment ${environment} not found`, 404);
    }

    const skip = (page - 1) * limit;

    const [deployments, countResult] = await Promise.all([
      db.query.workflowEnvironmentDeployments.findMany({
        where: eq(workflowEnvironmentDeployments.environmentId, env.id),
        orderBy: desc(workflowEnvironmentDeployments.deployedAt),
        offset: skip,
        limit,
      }),
      db
        .select({ count: sql<number>`count(*)` })
        .from(workflowEnvironmentDeployments)
        .where(eq(workflowEnvironmentDeployments.environmentId, env.id)),
    ]);

    const totalCount = countResult[0]?.count || 0;

    return {
      deployments: deployments as any[],
      totalCount,
      page,
      limit,
    };
  }

  /**
   * Activate an environment
   */
  async activateEnvironment(
    workflowId: string,
    environment: EnvironmentType,
    userId: string
  ): Promise<WorkflowEnvironment> {
    // Verify workflow ownership
    await this.verifyWorkflowOwnership(workflowId, userId, true);

    const [env] = await db
      .update(workflowEnvironments)
      .set({
        active: true,
        status: EnvironmentStatus.ACTIVE,
      })
      .where(
        and(
          this.writableEnvironment(workflowId, userId),
          eq(workflowEnvironments.environment, environment)
        )
      )
      .returning();

    if (!env) throw new AppError("Environment not found", 404);
    return env as any;
  }

  /**
   * Deactivate an environment
   */
  async deactivateEnvironment(
    workflowId: string,
    environment: EnvironmentType,
    userId: string
  ): Promise<WorkflowEnvironment> {
    // Verify workflow ownership
    await this.verifyWorkflowOwnership(workflowId, userId, true);

    const [env] = await db
      .update(workflowEnvironments)
      .set({
        active: false,
        status: EnvironmentStatus.INACTIVE,
      })
      .where(
        and(
          this.writableEnvironment(workflowId, userId),
          eq(workflowEnvironments.environment, environment)
        )
      )
      .returning();

    if (!env) throw new AppError("Environment not found", 404);
    return env as any;
  }

  /**
   * Delete an environment
   */
  async deleteEnvironment(
    workflowId: string,
    environment: EnvironmentType,
    userId: string
  ): Promise<void> {
    // Verify workflow ownership
    await this.verifyWorkflowOwnership(workflowId, userId, true);

    // Don't allow deleting production environment if it's active
    const env = await db.query.workflowEnvironments.findFirst({
      where: and(
        this.writableEnvironment(workflowId, userId),
        eq(workflowEnvironments.environment, environment)
      ),
    });

    if (!env) {
      throw new AppError(`Environment ${environment} not found`, 404);
    }

    if (environment === EnvironmentType.PRODUCTION && env.active) {
      throw new AppError(
        "Cannot delete active production environment. Deactivate it first.",
        400
      );
    }

    await db
      .delete(workflowEnvironments)
      .where(
        and(
          this.writableEnvironment(workflowId, userId),
          eq(workflowEnvironments.environment, environment)
        )
      );
  }

  // Helper methods

  private async verifyWorkflowOwnership(workflowId: string, userId: string, write = false) {
    const workflow = await db.query.workflows.findFirst({
      where: this.scope(workflowId, userId, write),
      columns: { id: true },
    });
    if (!workflow) throw new AppError("Workflow not found", 404);
  }

  private async createDeploymentRecord(
    environmentId: string,
    deployedBy: string,
    version: string,
    sourceEnvironment: EnvironmentType | undefined,
    deploymentNote: string | undefined,
    snapshot: any
  ): Promise<void> {
    await db.insert(workflowEnvironmentDeployments).values({
      environmentId,
      version,
      deployedBy,
      deployedAt: new Date(),
      sourceEnvironment,
      deploymentNote,
      snapshot: {
        nodes: snapshot.nodes,
        connections: snapshot.connections,
        triggers: snapshot.triggers,
        settings: snapshot.settings,
        variables: snapshot.variables,
      },
      status: DeploymentStatus.SUCCESS,
    });
  }

  private incrementVersion(currentVersion: string): string {
    const parts = currentVersion.split(".");
    const patch = parseInt(parts[2] || "0", 10) + 1;
    return `${parts[0]}.${parts[1]}.${patch}`;
  }
}

/**
 * Factory function to get WorkflowEnvironmentService instance
 */
export function getWorkflowEnvironmentService(workspaceId: string): WorkflowEnvironmentServiceDrizzle {
  return new WorkflowEnvironmentServiceDrizzle(workspaceId);
}
