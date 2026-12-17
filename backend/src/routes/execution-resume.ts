/**
 * Execution Resume Routes
 * 
 * Handles resuming paused executions when human responds to ask_human tool.
 * Used for human-in-the-loop functionality.
 */

import { Router, Response } from 'express';
import { requireAuth } from '../middleware/auth';
import { requireWorkspace, requireWorkspaceRole, type WorkspaceRequest } from '../middleware/workspace';
import { getExecutionServiceInstance } from '../services/execution/ExecutionService.factory';

const router = Router();

// Import the execution pause manager
// Note: This will be loaded from the custom node at runtime
let executionPauseManager: any = null;

// Lazy load the execution pause manager
function getExecutionPauseManager() {
  if (!executionPauseManager) {
    try {
      executionPauseManager = require('../../official-nodes/ai-agent/utils/executionPauseManager');
    } catch (error) {
      console.error('[Execution Resume] Failed to load executionPauseManager:', error);
      throw new Error('Execution pause manager not available');
    }
  }
  return executionPauseManager;
}

/**
 * POST /api/executions/:executionId/resume
 * Resume a paused execution with user's response
 */
router.post('/:executionId/resume', requireAuth, requireWorkspace, requireWorkspaceRole(['OWNER', 'ADMIN', 'MEMBER']), async (req: WorkspaceRequest, res: Response) => {
  try {
    const { executionId } = req.params;
    if (!await getExecutionServiceInstance().getExecution(executionId, req.user!.id, { workspaceId: req.workspace!.workspaceId })) {
      return res.status(404).json({ success: false, error: 'Execution not found' });
    }
    const { response } = req.body;

    if (!response || typeof response !== 'string') {
      return res.status(400).json({
        success: false,
        error: 'Response is required and must be a string',
      });
    }

    const manager = getExecutionPauseManager();

    // Check if execution is paused
    if (!manager.isPaused(executionId)) {
      return res.status(404).json({
        success: false,
        error: 'Execution not found or not paused',
      });
    }

    // Resume execution with user's response
    const resumed = manager.resumeWithResponse(executionId, response);

    if (!resumed) {
      return res.status(500).json({
        success: false,
        error: 'Failed to resume execution',
      });
    }

    res.json({
      success: true,
      message: 'Execution resumed successfully',
      executionId,
    });
  } catch (error: any) {
    console.error('[Execution Resume] Error:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to resume execution',
    });
  }
});

/**
 * GET /api/executions/:executionId/status
 * Check if execution is paused and waiting for response
 */
router.get('/:executionId/status', requireAuth, requireWorkspace, async (req: WorkspaceRequest, res: Response) => {
  try {
    const { executionId } = req.params;
    if (!await getExecutionServiceInstance().getExecution(executionId, req.user!.id, { workspaceId: req.workspace!.workspaceId })) {
      return res.status(404).json({ success: false, error: 'Execution not found' });
    }
    const manager = getExecutionPauseManager();

    const isPaused = manager.isPaused(executionId);
    const info = manager.getPausedExecution(executionId);

    res.json({
      success: true,
      executionId,
      isPaused,
      info,
    });
  } catch (error: any) {
    console.error('[Execution Resume] Error:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to check execution status',
    });
  }
});

// The main executions router owns the scoped paused list and cancellation.
export default router;
