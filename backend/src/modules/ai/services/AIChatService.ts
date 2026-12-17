import { db } from '@/db/client'
import { aiChatMessages, aiChatSessions, workflows } from '@/db/schema'
import { AppError } from '@/utils/errors'
import { and, desc, eq, inArray } from 'drizzle-orm'

export class AIChatService {
  constructor(private readonly userId: string, private readonly workspaceId: string) {}

  private ownedWorkflows() {
    return db.select({ id: workflows.id }).from(workflows).where(and(
      eq(workflows.userId, this.userId),
      eq(workflows.workspaceId, this.workspaceId)
    ))
  }

  private sessionFilter(sessionId: string) {
    return and(
      eq(aiChatSessions.id, sessionId),
      eq(aiChatSessions.userId, this.userId),
      inArray(aiChatSessions.workflowId, this.ownedWorkflows())
    )
  }

  async requireWorkflow(workflowId: string) {
    if (!workflowId || typeof workflowId !== 'string') throw new AppError('Workflow ID required', 400)
    const workflow = await db.query.workflows.findFirst({
      columns: { id: true },
      where: and(eq(workflows.id, workflowId), eq(workflows.userId, this.userId),
        eq(workflows.workspaceId, this.workspaceId)),
    })
    if (!workflow) throw new AppError('Workflow not found', 404)
  }

  async getSessions(workflowId: string) {
    await this.requireWorkflow(workflowId)
    return db.query.aiChatSessions.findMany({
      where: and(eq(aiChatSessions.userId, this.userId), eq(aiChatSessions.workflowId, workflowId)),
      orderBy: [desc(aiChatSessions.updatedAt)],
    })
  }

  async createSession(workflowId: string, title: string = 'New Conversation') {
    await this.requireWorkflow(workflowId)
    const [session] = await db.insert(aiChatSessions).values({ userId: this.userId, workflowId, title }).returning()
    return session
  }

  async getSession(sessionId: string) {
    const session = await db.query.aiChatSessions.findFirst({
      where: this.sessionFilter(sessionId),
      with: { messages: { orderBy: (messages, { asc }) => [asc(messages.createdAt)] } },
    })
    if (!session) throw new AppError('Session not found', 404)
    return session
  }

  async addMessage(sessionId: string, role: 'user' | 'assistant', content: string, metadata?: unknown) {
    return db.transaction(async tx => {
      const [session] = await tx.update(aiChatSessions)
        .set({ updatedAt: new Date() }).where(this.sessionFilter(sessionId)).returning({ id: aiChatSessions.id })
      if (!session) throw new AppError('Session not found', 404)
      const [message] = await tx.insert(aiChatMessages).values({ sessionId, role, content, metadata }).returning()
      return message
    })
  }

  async deleteSession(sessionId: string) {
    const [session] = await db.delete(aiChatSessions).where(this.sessionFilter(sessionId)).returning({ id: aiChatSessions.id })
    if (!session) throw new AppError('Session not found', 404)
    return true
  }
}
