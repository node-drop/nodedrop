import { authorizedWorkflow, membershipsFor, canRunInWorkspace } from './execution/ExecutionAccess';
import { ne, inArray, eq, and, or, ilike, isNull } from 'drizzle-orm';
import { db } from '../db/client';
import { variables } from '../db/schema/variables';
import { AppError } from '../utils/errors';
import { logger } from '../utils/logger';

export interface VariableData {
  key: string;
  value: string;
  description?: string;
  scope?: "GLOBAL" | "LOCAL";
  workflowId?: string;
}

export interface Variable {
  id: string;
  key: string;
  value: string;
  description?: string | null;
  scope: string;
  workflowId?: string | null;
  workspaceId?: string | null;
  userId: string;
  createdAt: Date | null;
  updatedAt: Date | null;
}

/**
 * Options for workspace-scoped queries
 */
interface WorkspaceQueryOptions {
  workspaceId?: string;
  workflowId?: string;
}

export class VariableServiceDrizzle {
  constructor() {}

  /**
   * Create a new variable
   */
  async createVariable(
    userId: string,
    key: string,
    value: string,
    description?: string,
    scope: "GLOBAL" | "LOCAL" = "GLOBAL",
    workflowId?: string,
    options?: WorkspaceQueryOptions
  ): Promise<Variable> {
    if (!options?.workspaceId || !await canRunInWorkspace(userId, options.workspaceId)) {
      throw new AppError("Workspace access denied", 403);
    }

    // Validate variable key format (alphanumeric, underscore, dot allowed)
    if (!this.isValidVariableKey(key)) {
      throw new AppError(
        "Variable key must contain only letters, numbers, underscores, and dots",
        400
      );
    }

    // Validate scope and workflowId combination
    if (scope === "LOCAL" && !workflowId) {
      throw new AppError(
        "Local variables must be associated with a workflow",
        400
      );
    }

    if (scope === "LOCAL" && workflowId && (!options?.workspaceId ||
        !await authorizedWorkflow(workflowId, userId, true, options.workspaceId))) {
      throw new AppError("Workflow not found", 404);
    }
    if (scope === "GLOBAL" && workflowId) {
      throw new AppError(
        "Global variables cannot be associated with a specific workflow",
        400
      );
    }

    // Check if variable key already exists for this user in the same scope (and workspace)
    const whereConditions = [
      eq(variables.key, key),
      eq(variables.userId, userId),
      eq(variables.scope, scope),
    ];

    if (scope === "LOCAL") {
      whereConditions.push(eq(variables.workflowId, workflowId!));
    } else {
      whereConditions.push(isNull(variables.workflowId));
    }

    // Filter by workspace if provided
    if (options?.workspaceId) {
      whereConditions.push(eq(variables.workspaceId, options.workspaceId));
    }

    const existingVariable = await db.query.variables.findFirst({
      where: and(...whereConditions),
    });

    if (existingVariable) {
      const scopeText =
        scope === "LOCAL" ? `in workflow ${workflowId}` : "globally";
      throw new AppError(
        `A variable with this key already exists ${scopeText}`,
        400
      );
    }

    const [variable] = await db
      .insert(variables)
      .values({
        key,
        value,
        description,
        scope,
        workflowId: scope === "LOCAL" ? workflowId : null,
        workspaceId: options?.workspaceId,
        userId,
      })
      .returning();

    logger.info(`Variable created: ${key} for user ${userId}`);

    return variable;
  }

  /**
   * Get variable by ID
   */
  async getVariable(
    id: string,
    userId: string,
    options?: WorkspaceQueryOptions
  ): Promise<Variable | null> {
    const whereConditions = [eq(variables.id, id), eq(variables.userId, userId),
      inArray(variables.workspaceId, membershipsFor(userId))];

    if (options?.workspaceId) {
      whereConditions.push(eq(variables.workspaceId, options.workspaceId));
    }

    const variable = await db.query.variables.findFirst({
      where: and(...whereConditions),
    });

    return variable || null;
  }

  /**
   * Get variable by key
   */
  async getVariableByKey(
    key: string, userId: string, options?: WorkspaceQueryOptions
  ): Promise<Variable | null> {
    const variable = await db.query.variables.findFirst({
      where: and(eq(variables.key, key), eq(variables.userId, userId),
        inArray(variables.workspaceId, membershipsFor(userId)),
        eq(variables.scope, "GLOBAL"), isNull(variables.workflowId),
        options?.workspaceId ? eq(variables.workspaceId, options.workspaceId) : isNull(variables.workspaceId)),
    });

    return variable || null;
  }

  /**
   * Get all variables for a user
   */
  async getVariables(
    userId: string,
    search?: string,
    scope?: "GLOBAL" | "LOCAL",
    workflowId?: string,
    options?: WorkspaceQueryOptions
  ): Promise<Variable[]> {
    const whereConditions = [eq(variables.userId, userId),
      inArray(variables.workspaceId, membershipsFor(userId))];

    // Filter by workspace if provided
    if (options?.workspaceId) {
      whereConditions.push(eq(variables.workspaceId, options.workspaceId));
    }

    if (scope) {
      whereConditions.push(eq(variables.scope, scope));

      if (scope === "LOCAL" && workflowId) {
        whereConditions.push(eq(variables.workflowId, workflowId));
      } else if (scope === "GLOBAL") {
        whereConditions.push(isNull(variables.workflowId));
      }
    }

    let finalWhere = whereConditions.length > 0 ? and(...whereConditions) : undefined;

    if (search) {
      const searchCondition = or(
        ilike(variables.key, `%${search}%`),
        ilike(variables.description, `%${search}%`)
      );
      finalWhere = finalWhere ? and(finalWhere, searchCondition) : searchCondition;
    }

    const result = await db.query.variables.findMany({
      where: finalWhere,
      orderBy: (vars) => vars.key,
    });

    return result;
  }

  /**
   * Update variable
   */
  async updateVariable(
    id: string,
    userId: string,
    updates: {
      key?: string;
      value?: string;
      description?: string | null;
    },
    options?: WorkspaceQueryOptions
  ): Promise<Variable> {
    const whereConditions = [eq(variables.id, id), eq(variables.userId, userId),
      inArray(variables.workspaceId, membershipsFor(userId, true))];
    if (options?.workspaceId) {
      whereConditions.push(eq(variables.workspaceId, options.workspaceId));
    }

    const existingVariable = await db.query.variables.findFirst({
      where: and(...whereConditions),
    });

    if (!existingVariable) {
      throw new AppError("Variable not found", 404);
    }

    // Check key conflicts if key is being updated
    if (updates.key && updates.key !== existingVariable.key) {
      if (!this.isValidVariableKey(updates.key)) {
        throw new AppError(
          "Variable key must contain only letters, numbers, underscores, and dots",
          400
        );
      }

      const keyConflict = await db.query.variables.findFirst({
        where: and(
          eq(variables.key, updates.key),
          eq(variables.userId, userId),
          ne(variables.id, id),
          eq(variables.scope, existingVariable.scope),
          existingVariable.workspaceId ? eq(variables.workspaceId, existingVariable.workspaceId) : isNull(variables.workspaceId),
          existingVariable.workflowId ? eq(variables.workflowId, existingVariable.workflowId) : isNull(variables.workflowId)
        ),
      });

      if (keyConflict) {
        throw new AppError("A variable with this key already exists", 400);
      }
    }

    const updateData: any = {};

    if (updates.key) {
      updateData.key = updates.key;
    }

    if (updates.value !== undefined) {
      updateData.value = updates.value;
    }

    if (updates.description !== undefined) {
      updateData.description = updates.description;
    }

    const [variable] = await db
      .update(variables)
      .set(updateData)
      .where(and(...whereConditions))
      .returning();

    if (!variable) throw new AppError("Variable not found", 404);
    logger.info(`Variable updated: ${variable.key} for user ${userId}`);

    return variable;
  }

  /**
   * Delete variable
   */
  async deleteVariable(
    id: string,
    userId: string,
    options?: WorkspaceQueryOptions
  ): Promise<void> {
    const whereConditions = [eq(variables.id, id), eq(variables.userId, userId),
      inArray(variables.workspaceId, membershipsFor(userId, true))];
    if (options?.workspaceId) {
      whereConditions.push(eq(variables.workspaceId, options.workspaceId));
    }

    const variable = await db.query.variables.findFirst({
      where: and(...whereConditions),
    });

    if (!variable) {
      throw new AppError("Variable not found", 404);
    }

    const [deleted] = await db.delete(variables).where(and(...whereConditions)).returning({ id: variables.id });
    if (!deleted) throw new AppError("Variable not found", 404);

    logger.info(`Variable deleted: ${variable.key} for user ${userId}`);
  }

  /**
   * Get variable value by key for workflow execution
   */
  async getVariableValue(key: string, userId: string): Promise<string | null> {
    const variable = await this.getVariableByKey(key, userId);
    return variable ? variable.value : null;
  }

  /**
   * Get all variables as key-value pairs for workflow execution
   * Includes both global variables and local variables for the specific workflow
   */
  async getVariablesForExecution(
    userId: string,
    workflowId?: string,
    options?: WorkspaceQueryOptions
  ): Promise<Record<string, string>> {
    const variableMap: Record<string, string> = {};

    // Get global variables (workspace-scoped if provided)
    const globalVariables = await this.getVariables(
      userId,
      undefined,
      "GLOBAL",
      undefined,
      options
    );
    for (const variable of globalVariables) {
      variableMap[variable.key] = variable.value;
    }

    // Get local variables for the specific workflow (if workflowId provided)
    if (workflowId) {
      const localVariables = await this.getVariables(
        userId,
        undefined,
        "LOCAL",
        workflowId,
        options
      );
      for (const variable of localVariables) {
        variableMap[variable.key] = variable.value;
      }
    }

    return variableMap;
  }

  /**
   * Bulk create or update variables
   */
  async bulkUpsertVariables(
    userId: string,
    variablesList: Array<{ key: string; value: string; description?: string }>,
    options?: WorkspaceQueryOptions
  ): Promise<Variable[]> {
    const results: Variable[] = [];

    for (const varData of variablesList) {
      if (!this.isValidVariableKey(varData.key)) {
        throw new AppError(
          `Invalid variable key "${varData.key}". Keys must contain only letters, numbers, underscores, and dots`,
          400
        );
      }

      const existingVariable = await this.getVariableByKey(varData.key, userId, options);

      if (existingVariable) {
        // Update existing variable
        const updated = await this.updateVariable(
          existingVariable.id,
          userId,
          {
            value: varData.value,
            description: varData.description,
          },
          options
        );
        results.push(updated);
      } else {
        // Create new variable
        const created = await this.createVariable(
          userId,
          varData.key,
          varData.value,
          varData.description,
          "GLOBAL",
          undefined,
          options
        );
        results.push(created);
      }
    }

    return results;
  }

  /**
   * Validate variable key format
   */
  private isValidVariableKey(key: string): boolean {
    // Allow alphanumeric characters, underscores, and dots
    // Must start with a letter or underscore
    return /^[a-zA-Z_][a-zA-Z0-9_.]*$/.test(key);
  }

  /**
   * Replace variable references in text with their values
   * Format:
   *   - $vars.variableName (global variables)
   *   - $local.variableName (local/workflow-specific variables)
   *   - $vars['variable.name'] (global with special chars)
   *   - $local['variable.name'] (local with special chars)
   */
  async replaceVariablesInText(
    text: string,
    userId: string,
    options?: WorkspaceQueryOptions
  ): Promise<string> {
    if (!options?.workspaceId) return text;
    const globals = await this.getVariablesForExecution(userId, undefined, options);
    const locals = options.workflowId && text.includes("$local")
      ? Object.fromEntries((await this.getVariables(userId, undefined, "LOCAL", options.workflowId, options))
          .map(({ key, value }) => [key, value]))
      : {};
    // Resolve only the original references. A stored value must never be
    // parsed as another reference in a later replacement pass.
    return text.replace(/\$(vars|local)(?:\.([a-zA-Z_][a-zA-Z0-9_.]*)|\[(['"])([^'"]+)\3\])/g,
      (match, scope, plain, _quote, quoted) => {
        const values = scope === "vars" ? globals : locals;
        const key = plain ?? quoted;
        return Object.prototype.hasOwnProperty.call(values, key) ? values[key] : match;
      });
  }

  /**
   * Get statistics about variables usage
   */
  async getVariableStats(
    userId: string,
    options?: WorkspaceQueryOptions
  ): Promise<{
    totalVariables: number;
    recentlyUpdated: number;
    keysWithDots: number;
  }> {
    const variablesList = await this.getVariables(
      userId,
      undefined,
      undefined,
      undefined,
      options
    );
    const now = new Date();
    const oneDayAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000);

    return {
      totalVariables: variablesList.length,
      recentlyUpdated: variablesList.filter((v) => v.updatedAt! > oneDayAgo)
        .length,
      keysWithDots: variablesList.filter((v) => v.key.includes(".")).length,
    };
  }
}
