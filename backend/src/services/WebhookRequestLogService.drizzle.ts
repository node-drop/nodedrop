import { or, inArray, eq, and, gte, lte, desc, sql } from 'drizzle-orm';
import { workflows } from '../db/schema/workflows';
import { workflowScope } from './execution/ExecutionAccess';
import { db } from '../db/client';
import { webhookRequestLogs } from '../db/schema/webhooks';
import { logger } from '../utils/logger';

export interface WebhookRequestLogData {
  type?: 'webhook' | 'form' | 'chat'; // Type of request (defaults to 'webhook')
  webhookId: string; // Generic ID (webhook ID, form ID, or chat ID)
  workflowId: string;
  userId: string;
  method: string;
  path: string;
  headers: Record<string, string>;
  body?: any;
  query?: Record<string, any>;
  ip: string;
  userAgent?: string;
  status: 'success' | 'rejected' | 'failed';
  reason?: string;
  executionId?: string;
  responseCode: number;
  responseTime: number;
  testMode?: boolean;
  workspaceId?: string;
}

export class WebhookRequestLogServiceDrizzle {
  private maxLogsPerWebhook = 100;
  private retentionDays = 7;

  constructor() {}

  /**
   * Log a request (webhook, form, or chat)
   */
  async logRequest(data: WebhookRequestLogData): Promise<void> {
    try {
      // Resolve ownership from the workflow, never from an inbound header.
      const owner = await db.query.workflows.findFirst({
        where: and(eq(workflows.id, data.workflowId), eq(workflows.userId, data.userId)),
        columns: { workspaceId: true },
      });
      const workspaceId = owner?.workspaceId;
      if (!workspaceId || (data.workspaceId && data.workspaceId !== workspaceId)) return;

      // Persist routing and outcome metadata only.
      await db.insert(webhookRequestLogs).values({
        type: data.type || 'webhook', // Default to 'webhook' for backward compatibility
        webhookId: data.webhookId,
        workflowId: data.workflowId,
        userId: data.userId,
        method: data.method,
        path: "/" + (data.type || "webhook"),
        headers: {},
        ip: data.ip,
        status: data.status,
        executionId: data.executionId,
        responseCode: data.responseCode,
        responseTime: data.responseTime,
        testMode: data.testMode || false,
        workspaceId,
      });

      // Cleanup old logs (async, don't wait)
      this.cleanupOldLogs(data.webhookId, data.workflowId, data.userId, workspaceId).catch((err) => {
        logger.error('Error cleaning up old webhook logs:', err);
      });
    } catch (error) {
      // Don't fail the webhook if logging fails
      logger.error('Error logging webhook request:', error);
    }
  }

  /**
   * Get logs for a specific ID (webhook, form, or chat)
   */
  async getLogsForWebhook(
    webhookId: string,
    userId: string, workspaceId: string,
    options?: {
      limit?: number;
      offset?: number;
      status?: string;
      startDate?: Date;
      endDate?: Date;
      type?: 'webhook' | 'form' | 'chat'; // Filter by type
    }
  ) {
    const limit = Math.min(100, Math.max(1, options?.limit || 50));
    const offset = Math.max(0, options?.offset || 0);

    const whereConditions = [
      eq(webhookRequestLogs.webhookId, webhookId),
      this.scope(userId, workspaceId), // Ensure user can only see their own logs
    ];

    if (options?.type) {
      whereConditions.push(eq(webhookRequestLogs.type, options.type));
    }

    if (options?.status) {
      whereConditions.push(eq(webhookRequestLogs.status, options.status));
    }

    if (options?.startDate || options?.endDate) {
      if (options.startDate) {
        whereConditions.push(gte(webhookRequestLogs.timestamp, options.startDate));
      }
      if (options.endDate) {
        whereConditions.push(lte(webhookRequestLogs.timestamp, options.endDate));
      }
    }

    const [logs, countResult] = await Promise.all([
      db
        .select(logMetadata)
        .from(webhookRequestLogs)
        .where(and(...whereConditions))
        .orderBy(desc(webhookRequestLogs.timestamp))
        .limit(limit)
        .offset(offset),
      db
        .select({ count: sql<number>`count(*)` })
        .from(webhookRequestLogs)
        .where(and(...whereConditions)),
    ]);

    const total = countResult[0]?.count || 0;

    return { logs, total };
  }

  /**
   * Get all logs for a user
   */
  async getAllLogsForUser(
    userId: string, workspaceId: string,
    options?: {
      limit?: number;
      offset?: number;
      status?: string;
      startDate?: Date;
      endDate?: Date;
      type?: 'webhook' | 'form' | 'chat'; // Filter by type
    }
  ) {
    const limit = Math.min(100, Math.max(1, options?.limit || 50));
    const offset = Math.max(0, options?.offset || 0);

    const whereConditions = [this.scope(userId, workspaceId)];

    if (options?.type) {
      whereConditions.push(eq(webhookRequestLogs.type, options.type));
    }

    if (options?.status) {
      whereConditions.push(eq(webhookRequestLogs.status, options.status));
    }

    if (options?.startDate || options?.endDate) {
      if (options.startDate) {
        whereConditions.push(gte(webhookRequestLogs.timestamp, options.startDate));
      }
      if (options.endDate) {
        whereConditions.push(lte(webhookRequestLogs.timestamp, options.endDate));
      }
    }

    const [logs, countResult] = await Promise.all([
      db
        .select(logMetadata)
        .from(webhookRequestLogs)
        .where(and(...whereConditions))
        .orderBy(desc(webhookRequestLogs.timestamp))
        .limit(limit)
        .offset(offset),
      db
        .select({ count: sql<number>`count(*)` })
        .from(webhookRequestLogs)
        .where(and(...whereConditions)),
    ]);

    const total = countResult[0]?.count || 0;

    return { logs, total };
  }

  /**
   * Get logs for a workflow
   */
  async getLogsForWorkflow(
    workflowId: string,
    userId: string, workspaceId: string,
    options?: {
      limit?: number;
      offset?: number;
    }
  ) {
    const limit = Math.min(100, Math.max(1, options?.limit || 50));
    const offset = Math.max(0, options?.offset || 0);

    const whereConditions = [
      eq(webhookRequestLogs.workflowId, workflowId),
      this.scope(userId, workspaceId),
    ];

    const [logs, countResult] = await Promise.all([
      db
        .select(logMetadata)
        .from(webhookRequestLogs)
        .where(and(...whereConditions))
        .orderBy(desc(webhookRequestLogs.timestamp))
        .limit(limit)
        .offset(offset),
      db
        .select({ count: sql<number>`count(*)` })
        .from(webhookRequestLogs)
        .where(and(...whereConditions)),
    ]);

    const total = countResult[0]?.count || 0;

    return { logs, total };
  }

  /**
   * Get a single log entry
   */
  async getLog(logId: string, userId: string, workspaceId: string) {
    const log = await db
      .select(logMetadata)
      .from(webhookRequestLogs)
      .where(
        and(
          eq(webhookRequestLogs.id, logId),
          this.scope(userId, workspaceId) // Ensure user can only see their own logs
        )
      )
      .limit(1);

    return log[0] || null;
  }

  /**
   * Get statistics for a webhook
   */
  async getWebhookStats(webhookId: string, userId: string, workspaceId: string) {
    const last24h = new Date(Date.now() - 24 * 60 * 60 * 1000);

    const baseConditions = [
      eq(webhookRequestLogs.webhookId, webhookId),
      this.scope(userId, workspaceId),
    ];

    const [totalResult, last24hResult, successResult, rejectedResult, failedResult] =
      await Promise.all([
        db
          .select({ count: sql<number>`count(*)` })
          .from(webhookRequestLogs)
          .where(and(...baseConditions)),
        db
          .select({ count: sql<number>`count(*)` })
          .from(webhookRequestLogs)
          .where(
            and(...baseConditions, gte(webhookRequestLogs.timestamp, last24h))
          ),
        db
          .select({ count: sql<number>`count(*)` })
          .from(webhookRequestLogs)
          .where(
            and(...baseConditions, eq(webhookRequestLogs.status, 'success'))
          ),
        db
          .select({ count: sql<number>`count(*)` })
          .from(webhookRequestLogs)
          .where(
            and(...baseConditions, eq(webhookRequestLogs.status, 'rejected'))
          ),
        db
          .select({ count: sql<number>`count(*)` })
          .from(webhookRequestLogs)
          .where(
            and(...baseConditions, eq(webhookRequestLogs.status, 'failed'))
          ),
      ]);

    const total = totalResult[0]?.count || 0;
    const last24hCount = last24hResult[0]?.count || 0;
    const successCount = successResult[0]?.count || 0;
    const rejectedCount = rejectedResult[0]?.count || 0;
    const failedCount = failedResult[0]?.count || 0;

    return {
      total,
      last24h: last24hCount,
      success: successCount,
      rejected: rejectedCount,
      failed: failedCount,
      successRate: total > 0 ? (successCount / total) * 100 : 0,
    };
  }

  /**
   * Delete logs for a webhook
   */
  async deleteLogsForWebhook(webhookId: string, userId: string, workspaceId: string) {
    await db
      .delete(webhookRequestLogs)
      .where(
        and(
          eq(webhookRequestLogs.webhookId, webhookId),
          this.scope(userId, workspaceId, true)
        )
      );
  }

  /**
   * Cleanup old logs (keep only last N per webhook)
   */
  private async cleanupOldLogs(webhookId: string, workflowId: string, userId: string, workspaceId: string) {
    const scope = and(eq(webhookRequestLogs.webhookId, webhookId),
      eq(webhookRequestLogs.workflowId, workflowId), eq(webhookRequestLogs.userId, userId),
      eq(webhookRequestLogs.workspaceId, workspaceId));
    const cutoff = new Date(Date.now() - this.retentionDays * 86400000);
    const oldest = db.select({ id: webhookRequestLogs.id }).from(webhookRequestLogs)
      .where(scope).orderBy(desc(webhookRequestLogs.timestamp), desc(webhookRequestLogs.id))
      .offset(this.maxLogsPerWebhook);
    await db.delete(webhookRequestLogs).where(and(scope,
      or(lte(webhookRequestLogs.timestamp, cutoff), inArray(webhookRequestLogs.id, oldest))));
  }

  private scope(userId: string, workspaceId: string, write = false) {
    return and(eq(webhookRequestLogs.userId, userId), eq(webhookRequestLogs.workspaceId, workspaceId),
      inArray(webhookRequestLogs.workflowId, db.select({ id: workflows.id }).from(workflows)
        .where(workflowScope(userId, workspaceId, write))))!;
  }
}

// Explicit projection also protects records written by older versions.
const logMetadata = {
  id: webhookRequestLogs.id, type: webhookRequestLogs.type,
  webhookId: webhookRequestLogs.webhookId, workflowId: webhookRequestLogs.workflowId,
  workspaceId: webhookRequestLogs.workspaceId, executionId: webhookRequestLogs.executionId,
  method: webhookRequestLogs.method, ip: webhookRequestLogs.ip, status: webhookRequestLogs.status,
  responseCode: webhookRequestLogs.responseCode, responseTime: webhookRequestLogs.responseTime,
  testMode: webhookRequestLogs.testMode, timestamp: webhookRequestLogs.timestamp,
};
