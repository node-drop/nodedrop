import { missedOccurrence } from "./occurrence";
import { measure } from "../utils/timings";
import { positiveSetting } from "../services/execution/Limits";
import { claimDispatch } from "../services/execution/DispatchReceipt";
import { drainWorker } from "../utils/drainWorker";
import { redisConnection } from "../config/execution";
/**
 * ScheduleJobManager - Manages scheduled workflow executions using BullMQ
 * 
 * Database-backed approach: Uses trigger_jobs table as single source of truth.
 * Jobs are loaded from database on startup, and all operations persist to database.
 */

import { Queue, Worker, Job, QueueEvents } from 'bullmq';
import { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { and, eq, getTableColumns } from 'drizzle-orm';
import * as schema from '../db/schema';
import { logger } from '../utils/logger';
import type { IExecutionService as ExecutionService } from '../services/execution/ExecutionService.factory';
import { triggerJobs } from '../db/schema/triggers';

export interface ScheduleJobData {
    workflowId: string;
    triggerId: string;
    triggerNodeId: string;
    cronExpression: string;
    timezone: string;
    description: string;
    userId: string;
}

export interface ScheduleJobInfo {
    id: string;
    workflowId: string;
    workflowName: string;
    triggerId: string;
    cronExpression: string;
    timezone: string;
    description: string;
    nextRun: Date | null;
    lastRun: Date | null;
    status: 'active' | 'paused' | 'failed';
    failCount: number;
}

// Older rows used a node ID. Current rows reference a trigger definition.
function startNode(job: { triggerId: string; definitions: unknown }) {
    const trigger = Array.isArray(job.definitions) && job.definitions.find(item => item?.id === job.triggerId);
    return trigger ? trigger.nodeId : job.triggerId;
}

export class ScheduleJobManager {
    private scheduleQueue: Queue<ScheduleJobData>;
    private worker: Worker<ScheduleJobData>;
    private queueEvents: QueueEvents;
    private db: NodePgDatabase<typeof schema>;
    private executionService: ExecutionService;

    constructor(
        db: NodePgDatabase<typeof schema>,
        executionService: ExecutionService,
        redisConfig?: any
    ) {
        this.db = db;
        this.executionService = executionService;

        const connection = {
            ...redisConnection(),
            ...redisConfig?.redis,
        };

        // Initialize BullMQ queue for scheduled jobs
        this.scheduleQueue = new Queue<ScheduleJobData>('schedule-jobs', {
            connection,
            defaultJobOptions: {
                removeOnComplete: {
                    count: 100,
                },
                removeOnFail: {
                    count: 50,
                },
                attempts: 3,
                backoff: {
                    type: 'exponential',
                    delay: 2000,
                },
            },
        });

        // Initialize worker
        this.worker = new Worker<ScheduleJobData>(
            'schedule-jobs',
            async (job: Job<ScheduleJobData>) => {
                try {
                    logger.info(`Processing scheduled job: ${job.data.workflowId}`);
                    
                    // A queued occurrence may outlive deactivation or an ownership change.
                    const [current] = await this.activeSchedules(job.data.workflowId, job.data.triggerId);
                    if (!current || current.userId !== job.data.userId ||
                        startNode(current) !== job.data.triggerNodeId ||
                        current.cronExpression !== job.data.cronExpression ||
                        current.timezone !== job.data.timezone) {
                        return { skipped: true };
                    }

                    if (missedOccurrence(job.opts, Date.now(), positiveSetting("SCHEDULE_GRACE_MS", 300000))) {
                        measure("missedSchedule");
                        return { skipped: true };
                    }
                    const receipt = await claimDispatch(["schedule", current.id], job.id, job.data);
                    if (receipt?.previous) return { skipped: true };
                    // Execute the workflow
                    const result = await this.executionService.executeWorkflow(
                        job.data.workflowId,
                        job.data.userId,
                        { triggerType: 'schedule', triggerId: job.data.triggerId },
                        { workspaceId: current.workspaceId || undefined }, job.data.triggerNodeId
                    );
                    if (!result.data?.executionId) {
                        await receipt?.reject?.();
                        throw new Error("Schedule dispatch failed");
                    }
                    await receipt?.accept?.(result.data.executionId, "started");

                    // Update last run time
                    await this.db
                        .update(triggerJobs)
                        .set({
                            lastRun: new Date(),
                            failCount: 0,
                        })
                        .where(eq(triggerJobs.id, job.data.triggerId));

                    return { success: true };
                } catch (error) {
                    logger.error(`Failed to execute scheduled job: ${job.data.workflowId}`, error);
                    
                    // Increment fail count
                    const currentJob = await this.db
                        .select()
                        .from(triggerJobs)
                        .where(eq(triggerJobs.id, job.data.triggerId))
                        .limit(1);
                    
                    if (currentJob.length > 0) {
                        await this.db
                            .update(triggerJobs)
                            .set({
                                failCount: (currentJob[0].failCount || 0) + 1,
                            })
                            .where(eq(triggerJobs.id, job.data.triggerId));
                    }

                    throw error;
                }
            },
            { connection, drainDelay: 1 }
        );

        // Initialize queue events
        this.queueEvents = new QueueEvents('schedule-jobs', { connection });

        this.setupQueueHandlers();
    }

    private setupQueueHandlers(): void {
        this.worker.on('failed', (job: Job<ScheduleJobData> | undefined, err: Error) => {
            if (job) {
                logger.error(`Schedule job failed: ${job.data.workflowId}`, err);
            }
        });

        this.worker.on('completed', (job: Job<ScheduleJobData>) => {
            logger.info(`Schedule job completed: ${job.data.workflowId}`);
        });
    }

    private activeSchedules(workflowId?: string, triggerId?: string) {
        return this.db
            .select({ ...getTableColumns(triggerJobs), definitions: schema.workflows.triggers, userId: schema.workflows.userId,
                workspaceId: schema.workflows.workspaceId })
            .from(triggerJobs)
            .innerJoin(schema.workflows, eq(triggerJobs.workflowId, schema.workflows.id))
            .where(and(
                eq(triggerJobs.active, true), eq(triggerJobs.type, 'schedule'),
                eq(schema.workflows.active, true),
                workflowId === undefined ? undefined : eq(triggerJobs.workflowId, workflowId),
                triggerId === undefined ? undefined : eq(triggerJobs.id, triggerId),
            ));
    }

    async initialize(): Promise<void> {
        await this.reconcile();
    }

    async shutdown(): Promise<void> {
        try {
            await drainWorker(this.worker);
            await this.scheduleQueue.close();
            await this.queueEvents.close();
            logger.info('ScheduleJobManager shut down');
        } catch (error) {
            logger.error('Failed to shut down ScheduleJobManager', error);
            throw error;
        }
    }

    async syncWorkflowJobs(workflowId: string): Promise<void> {
        if (!workflowId) throw new Error('Workflow ID is required');
        await this.reconcile(workflowId);
    }

    private async reconcile(workflowId?: string): Promise<void> {
        // Never obliterate the queue. Other replicas may own an active occurrence.
        // Snapshot Redis before reading the authoritative set to avoid pruning new entries.
        const existing = await this.scheduleQueue.getJobSchedulers();
        const desired = await this.activeSchedules(workflowId);
        const prefix = (id: string) => 'nd.' + Buffer.from(id).toString('base64url') + '.';
        const keep = new Set<string>();
        for (const job of desired) {
            if (!job.cronExpression) continue;
            const key = prefix(job.workflowId) + job.id;
            keep.add(key);
            const timezone = job.timezone || 'UTC';
            await this.scheduleQueue.upsertJobScheduler(key,
                { pattern: job.cronExpression, tz: timezone },
                { name: 'scheduled-execution', data: {
                    workflowId: job.workflowId, triggerId: job.id, triggerNodeId: startNode(job),
                    userId: job.userId, cronExpression: job.cronExpression, timezone,
                    description: job.description || '',
                } });
        }

        for (const entry of existing) {
            if (entry.name !== 'scheduled-execution' || keep.has(entry.key)) continue;
            if (workflowId !== undefined && !entry.key.startsWith(prefix(workflowId))) continue;
            // Old repeatable keys do not encode the owning workflow. Only migrate
            // those during a full reconciliation, after the replacements exist.
            if (entry.key.startsWith('nd.')) await this.scheduleQueue.removeJobScheduler(entry.key);
            else await this.scheduleQueue.removeRepeatableByKey(entry.key);
        }
    }
}
