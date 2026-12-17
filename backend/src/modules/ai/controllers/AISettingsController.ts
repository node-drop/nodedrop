
import { db } from '@/db/client';
import { userAiSettings } from '@/db/schema/ai_settings';
import { getCredentialService } from '@/services/CredentialService.factory';
import { logger } from '@/utils/logger';
import { eq } from 'drizzle-orm';
import { Response } from 'express';
import type { WorkspaceRequest } from '@/middleware/workspace';

export class AISettingsController {

  /**
   * GET /api/ai/settings
   * Retrieve current user's AI settings
   */
  static async getSettings(req: WorkspaceRequest, res: Response) {
    try {
      const userId = req.user!.id;
      const workspaceId = req.workspace!.workspaceId;
      
      const settings = await db.query.userAiSettings.findFirst({
        where: eq(userAiSettings.userId, userId),
        with: { credential: { columns: { workspaceId: true, userId: true } } }
      });

      if (!settings) {
        return res.json({
          provider: 'openai',
          model: 'gpt-4o',
          hasKey: false
        });
      }

      const linked = settings.credential?.workspaceId === workspaceId && settings.credential.userId === userId;
      return res.json({
        provider: settings.provider,
        model: settings.model,
        credentialId: linked ? settings.credentialId : null,
        hasKey: linked
      });
    } catch (error) {
      logger.error('Failed to get AI settings', error as any);
      return res.status(500).json({ error: 'Failed to retrieve settings' });
    }
  }

  /**
   * PUT /api/ai/settings
   * Update settings and optional API key
   */
  static async updateSettings(req: WorkspaceRequest, res: Response) {
    try {
      const userId = req.user!.id;
      const workspaceId = req.workspace!.workspaceId;
      const { provider, model, apiKey } = req.body;

      const { credentialId } = req.body;
      const credentialService = getCredentialService();
      if (provider && !['openai', 'anthropic'].includes(provider)) {
        return res.status(400).json({ error: 'Invalid AI provider' });
      }
      if (credentialId) {
        const linked = await credentialService.getCredential(credentialId, userId, { workspaceId });
        if (!linked || linked.userId !== userId) return res.status(404).json({ error: 'Credential not found' });
        if (!['apiKey', 'anthropicApi'].includes(linked.type)) {
          return res.status(400).json({ error: 'Select an AI credential' });
        }
      }

      // 1. Get or Create Settings Record
      let settings = await db.query.userAiSettings.findFirst({
        where: eq(userAiSettings.userId, userId)
      });

      if (!settings) {
        // Create initial record
        const [newSettings] = await db.insert(userAiSettings).values({
          userId,
          provider: provider || 'openai',
          model: model || 'gpt-4o'
        }).returning();
        settings = newSettings;
      } else {
        // Update basic fields
        if (provider || model) {
           const [updated] = await db.update(userAiSettings)
            .set({ 
              provider: provider ?? settings.provider,
              model: model ?? settings.model,
              updatedAt: new Date()
            })
            .where(eq(userAiSettings.id, settings.id))
            .returning();
           settings = updated;
        }
      }

      if (credentialId) {
         await db.update(userAiSettings)
            .set({ credentialId: credentialId })
            .where(eq(userAiSettings.id, settings.id));
      } else if (apiKey) {
        // Legacy/Direct mode: Create or Update specific API Key credential
        const current = settings.credentialId
          ? await credentialService.getCredential(settings.credentialId, userId, { workspaceId })
          : null;
        if (settings.credentialId && current?.userId === userId && current.type === 'apiKey') {
          // Update existing credential
          await credentialService.updateCredential(settings.credentialId, userId, {
             data: { apiKey }
          }, workspaceId);
        } else {
          // Create new credential
          const newCred = await credentialService.createCredential(
            userId, 
            `AI Key (${userId.substring(0, 5)})`, // Name
            'apiKey',                              // Type (must match registered type)
            { apiKey }, undefined, { workspaceId }
          );
          
          // Link to settings
          await db.update(userAiSettings)
            .set({ credentialId: newCred.id })
            .where(eq(userAiSettings.id, settings.id));
        }
      } else if (req.body.credentialId === null) {
          // Explicit unlink
          await db.update(userAiSettings)
            .set({ credentialId: null })
            .where(eq(userAiSettings.id, settings.id));
      }

      return res.json({ success: true });
    } catch (error) {
      logger.error('Failed to save AI settings', error as any);
      return res.status(500).json({ error: 'Failed to save settings' });
    }
  }
}
