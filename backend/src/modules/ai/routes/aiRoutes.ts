import { requireWorkspace, requireWorkspaceRole } from '@/middleware/workspace';

import { requireAuth } from '@/middleware/auth';
import { AIController } from '@/modules/ai/controllers/AIController';
import { AISettingsController } from '@/modules/ai/controllers/AISettingsController';
import { Router } from 'express';

const router = Router();

const edit = requireWorkspaceRole(['OWNER', 'ADMIN', 'MEMBER']);
const access = [requireAuth, requireWorkspace];

// Protect AI endpoints
router.post('/generate-workflow', ...access, edit, AIController.generateWorkflow);

// Chat Session Management
router.get('/sessions', ...access, AIController.getSessions);
router.post('/sessions', ...access, edit, AIController.createSession);
router.get('/sessions/:id/messages', ...access, AIController.getMessages);
router.delete('/sessions/:id', ...access, edit, AIController.deleteSession);

// AI Settings
router.get('/settings', ...access, AISettingsController.getSettings);
router.put('/settings', ...access, edit, AISettingsController.updateSettings);

export const aiRoutes = router;
