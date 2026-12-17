import { workflowService } from '@/services'
import { useWorkflowStore, useAuthStore, useNodeTypesStore } from '@/stores'
import { useEnvironmentStore } from '@/stores/environment'
import { extractTriggersFromNodes } from '@nodedrop/utils'

const pending = new Map<string, Promise<boolean>>()

// Manual saves, keyboard shortcuts and autosave share a single editor store.
// Serialize writes per workflow and always take a fresh snapshot after waiting.
export async function persistWorkflow(preserveUI = false): Promise<boolean> {
  const initial = useWorkflowStore.getState().workflow
  const user = useAuthStore.getState().user
  if (!initial || !user) return false
  const key = JSON.stringify([user.id, initial.id])
  while (pending.has(key)) {
    await pending.get(key)
    const current = useWorkflowStore.getState()
    if (useAuthStore.getState().user?.id !== user.id || current.workflow?.id !== initial.id) return false
    if (!current.isDirty && !current.isTitleDirty) return true
  }
  const saving = writeSnapshot(preserveUI)
  pending.set(key, saving)
  try {
    return await saving
  } finally {
    pending.delete(key)
  }
}

async function writeSnapshot(preserveUI: boolean) {
  const state = useWorkflowStore.getState()
  if (useEnvironmentStore.getState().selectedEnvironment !== null) {
    throw new Error('Use Update Environment to save changes to this environment.')
  }
  if (state.titleValidationError) throw new Error(state.titleValidationError)
  if (state.isTitleDirty) state.saveTitle()
  const { workflow, workflowTitle } = useWorkflowStore.getState()
  if (!workflow) return false

  const data = {
    name: workflowTitle || workflow.name,
    description: workflow.description,
    nodes: workflow.nodes,
    connections: workflow.connections,
    triggers: extractTriggersFromNodes(workflow.nodes, useNodeTypesStore.getState().getActiveNodeTypes()),
    settings: workflow.settings,
    active: workflow.active,
    category: workflow.category || undefined,
    tags: workflow.tags,
    teamId: workflow.teamId ?? undefined,
  }
  const creating = workflow.id === 'new' || !workflow.id
  const saved = creating
    ? await workflowService.createWorkflow(data)
    : await workflowService.updateWorkflow(workflow.id, data)

  const current = useWorkflowStore.getState()
  if (!current.workflow || current.workflow.id !== workflow.id ||
      useEnvironmentStore.getState().selectedEnvironment !== null) return false

  const unchanged = current.workflow === workflow && current.workflowTitle === workflowTitle
  if (unchanged) {
    current.setWorkflow(saved, preserveUI)
  } else if (creating) {
    // Bind later edits to the newly allocated ID without replacing the draft.
    useWorkflowStore.setState({ workflow: { ...current.workflow, id: saved.id }, isDirty: true })
  }
  if (creating) window.history.replaceState(null, '', '/workflows/' + saved.id + '/edit')
  return unchanged
}
