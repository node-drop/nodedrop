import { AIChatService } from '@/modules/ai/services/AIChatService';
import { AIService } from '@/modules/ai/services/AIService';
import { logger } from '@/utils/logger';
import { Response } from 'express';
import type { WorkspaceRequest } from '@/middleware/workspace';
import { AppError } from '@/utils/errors';

export class AIController {
  
  static async generateWorkflow(req: WorkspaceRequest, res: Response) {
    try {
      const { prompt, currentWorkflow, openAiKey, sessionId, workflowId, model, executionContext } = req.body;
      const userId = req.user!.id;
      const workspaceId = req.workspace!.workspaceId;

      if (!prompt) {
        return res.status(400).json({ error: 'Prompt is required' });
      }

      const chatService = new AIChatService(userId, workspaceId);
      const target = workflowId || currentWorkflow?.id;
      if (workflowId && currentWorkflow?.id && workflowId !== currentWorkflow.id) {
        return res.status(400).json({ error: 'Workflow IDs do not match' });
      }
      if (target && target !== 'new') await chatService.requireWorkflow(target);
      if (sessionId) {
        const session = await chatService.getSession(sessionId);
        if (!target || session.workflowId !== target) throw new AppError('Session not found', 404);
      }

      // Access the global nodeService
      const nodeService = global.nodeService;
      if (!nodeService) {
        logger.error('NodeService not initialized');
        return res.status(500).json({ error: 'System not ready' });
      }

      // Initialize SSE headers
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        'Connection': 'keep-alive',
        'X-Accel-Buffering': 'no' // For Nginx
      });

      const aiService = new AIService(nodeService);
      // Save User Message if session exists
      let chatHistory: { role: 'user' | 'assistant' | 'system', content: string }[] = [];
      if (sessionId) {
        await chatService.addMessage(sessionId, 'user', prompt, { workflowId });
        
        // Fetch history for context
        const session = await chatService.getSession(sessionId);
        if (session && session.messages) {
            chatHistory = session.messages
                .slice(-10) // Keeping last 10 messages for context
                .map(m => ({ 
                    role: m.role as 'user' | 'assistant' | 'system', 
                    content: m.content 
                }));
        }
      }

      // Stream progress
      const result = await aiService.generateWorkflow({
        prompt,
        currentWorkflow,
        workflowId,
        openAiKey,
        chatHistory,
        userId,
        workspaceId,
        model,
        executionContext
      }, (event, data) => {
        res.write(`data: ${JSON.stringify({ type: event, ...data })}\n\n`);
      });

      // Save Assistant Message if session exists
      if (sessionId) {
        await chatService.addMessage(sessionId, 'assistant', result.message, { 
             workflow: result.workflow,
             missingNodeTypes: result.missingNodeTypes,
             thinkingEvents: result.thinkingEvents,
             thinkingDuration: result.thinkingDuration
        });
      }

      // Send final result
      res.write(`data: ${JSON.stringify({ type: 'result', result })}\n\n`);
      res.write('data: [DONE]\n\n');
      res.end();

    } catch (error) {
      if (!res.headersSent && error instanceof AppError) return res.status(error.statusCode).json({ error: error.message });
      logger.error('Error generating workflow');
      // If headers already sent, we can only send an error event
      const errorMsg = 'Unable to generate a workflow. Check your AI settings and try again.';
      if (!res.headersSent) {
          return res.status(500).json({ error: 'Failed to generate workflow', details: errorMsg });
      } else {
          res.write(`data: ${JSON.stringify({ type: 'error', error: errorMsg })}\n\n`);
          res.end();
      }
    }
  }

  static async getSessions(req: WorkspaceRequest, res: Response) {
    try {
      const { workflowId } = req.query;

      if (!workflowId) return res.status(400).json({ error: "workflowId required" });

      const chatService = new AIChatService(req.user!.id, req.workspace!.workspaceId);
      const sessions = await chatService.getSessions(String(workflowId));
      return res.json(sessions);
    } catch (err) {
        if (err instanceof AppError) return res.status(err.statusCode).json({ error: err.message });
      logger.error('Failed to get sessions', { error: err });
      return res.status(500).json({ error: "Failed to fetch sessions" });
    }
  }

  static async createSession(req: WorkspaceRequest, res: Response) {
    try {
        const { workflowId, title } = req.body;

        const chatService = new AIChatService(req.user!.id, req.workspace!.workspaceId);
        const session = await chatService.createSession(workflowId, title);
        return res.json(session);
    } catch (err) {
        if (err instanceof AppError) return res.status(err.statusCode).json({ error: err.message });
        logger.error('Failed to create session', { error: err });
        return res.status(500).json({ error: "Failed to create session" });
    }
  }

  static async getMessages(req: WorkspaceRequest, res: Response) {
      try {
          const { id } = req.params;
          const chatService = new AIChatService(req.user!.id, req.workspace!.workspaceId);
          const session = await chatService.getSession(id);
          if (!session) return res.status(404).json({ error: "Session not found" });
          
          return res.json(session.messages);
      } catch (err) {
        if (err instanceof AppError) return res.status(err.statusCode).json({ error: err.message });
          logger.error('Failed to get messages', { error: err });
          return res.status(500).json({ error: "Failed to fetch messages" });
      }
  }

  static async deleteSession(req: WorkspaceRequest, res: Response) {
      try {
          const { id } = req.params;

          const chatService = new AIChatService(req.user!.id, req.workspace!.workspaceId);
          await chatService.deleteSession(id);
          return res.json({ success: true });
      } catch (err) {
        if (err instanceof AppError) return res.status(err.statusCode).json({ error: err.message });
          logger.error('Failed to delete session', { error: err });
          return res.status(500).json({ error: "Failed to delete session" });
      }
  }
}
