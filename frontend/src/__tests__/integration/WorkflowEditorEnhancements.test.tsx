import { button, editor, editTitle, exampleWorkflow, mountToolbar, toast } from '../support/editor'
import { describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react'
import { ReactFlowProvider } from '@xyflow/react'
import { TooltipProvider } from '@/components/ui/tooltip'
import { WorkflowControls } from '@/components/workflow/WorkflowControls'
import { useNodeTypesStore } from '@/stores'
import { userService } from '@/services/user'
import { useWorkflowOperations } from '@/hooks/workflow/useWorkflowOperations'
import { useExecutionControls } from '@/hooks/workflow/useExecutionControls'

function controls() {
  render(<ReactFlowProvider><TooltipProvider>
    <WorkflowControls showAddNode={false} />
  </TooltipProvider></ReactFlowProvider>)
}

function installTrigger() {
  useNodeTypesStore.getState().setNodeTypes([{ name: 'manual-trigger', displayName: 'Manual', category: 'trigger', identifier: 'manual-trigger' }])
}

describe('Editor title and canvas controls', () => {
  it.each([
    ['   New    Name  ', 'New Name'],
    ['', 'Untitled Workflow'],
    ['  ', 'Untitled Workflow'],
    ['Report?*', 'Report'],
    ['a'.repeat(140), 'a'.repeat(100)]
  ])('normalizes the title on Enter (%#)', (value, expected) => {
    mountToolbar()
    editTitle(value)
    expect(button(expected)).toBeVisible()
    expect(editor.getState()).toMatchObject({ workflowTitle: expected, isTitleDirty: true })
  })

  it('cancels title editing on Escape', () => {
    mountToolbar()
    editTitle('Ignore', 'Escape')
    expect(button('Test Workflow')).toBeVisible()
    expect(button('Save')).toBeDisabled()
  })

  it('does not dirty the workflow after an unchanged edit', () => {
    mountToolbar()
    editTitle(' Test Workflow ')
    expect(button('Save')).toBeDisabled()
  })

  it('commits title changes on blur', () => {
    mountToolbar()
    fireEvent.click(button('Test Workflow'))
    const input = screen.getByRole('textbox', { name: 'Workflow title' })
    fireEvent.change(input, { target: { value: 'New' } })
    fireEvent.blur(input)
    expect(button('New')).toBeVisible()
  })

  it('rejects a name made entirely of disallowed characters and allows retry', () => {
    mountToolbar()
    editTitle('<>*?')
    expect(toast.error).toHaveBeenCalledWith('Title is required')
    expect(button('Save')).toBeDisabled()
    editTitle('Fixed')
    expect(button('Fixed')).toBeVisible()
  })

  it('renders the new title when another workflow loads', () => {
    mountToolbar()
    act(() => editor.getState().setWorkflow({ ...exampleWorkflow(), name: 'Second', id: 'two' }))
    expect(button('Second')).toBeVisible()
    expect(button('Save')).toBeDisabled()
  })

  it('provides a placeholder for an unnamed draft', () => {
    editor.setState({ workflowTitle: '' })
    mountToolbar()
    expect(button('Untitled Workflow')).toBeVisible()
  })

  it('starts with undo and redo disabled', () => {
    controls()
    expect(button('Undo')).toBeDisabled()
    expect(button('Redo')).toBeDisabled()
  })

  it('undoes and redoes actual graph changes', () => {
    editor.getState().updateWorkflow({ active: true })
    controls()
    fireEvent.click(button('Undo'))
    expect(editor.getState().workflow?.active).toBe(false)
    expect(button('Undo')).toBeDisabled()
    fireEvent.click(button('Redo'))
    expect(editor.getState().workflow?.active).toBe(true)
    expect(button('Redo')).toBeDisabled()
  })

  it('discards the redo branch after a new edit', () => {
    editor.getState().updateWorkflow({ active: true })
    editor.getState().undo()
    controls()
    expect(button('Redo')).toBeEnabled()
    act(() => editor.getState().updateWorkflow({ description: 'Replacement' }))
    expect(button('Redo')).toBeDisabled()
  })

  it('gives feedback for a valid workflow', () => {
    const { result } = renderHook(useWorkflowOperations)
    expect(result.current.validateAndShowResult().isValid).toBe(true)
    expect(toast.success).toHaveBeenCalledWith('Workflow is valid!')
  })

  it('reports orphaned nodes during validation', () => {
    const node = exampleWorkflow().nodes[0]
    editor.getState().updateWorkflow({ nodes: [node, { ...node, id: 'other', name: 'Other' }] })
    const { result } = renderHook(useWorkflowOperations)
    expect(result.current.validateAndShowResult().isValid).toBe(false)
    expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('Orphaned nodes'))
  })

  it('disables execution without a trigger', () => {
    useNodeTypesStore.setState({ nodeTypes: [] })
    controls()
    expect(button('Execute workflow')).toBeDisabled()
  })

  it('excludes disabled triggers', () => {
    installTrigger()
    editor.getState().updateWorkflow({ nodes: [{ ...exampleWorkflow().nodes[0], disabled: true }] })
    controls()
    expect(button('Execute workflow')).toBeDisabled()
  })

  it('executes from the chosen trigger in workflow mode', async () => {
    installTrigger()
    vi.spyOn(userService, 'getPreferences').mockResolvedValue({})
    const executeNode = vi.fn()
    editor.setState({ executeNode })
    controls()
    fireEvent.click(button('Execute workflow'))
    await waitFor(() => expect(executeNode).toHaveBeenCalledWith('start', undefined, 'workflow'))
  })

  it('blocks repeated execution while running', () => {
    installTrigger()
    editor.getState().setExecutionState({ status: 'running' })
    controls()
    expect(button('Execute workflow')).toBeDisabled()
    expect(button('Execute workflow').querySelector('.animate-spin')).toBeInTheDocument()
  })

  it('exposes progress and cancellation through execution controls', async () => {
    const stopExecution = vi.fn()
    editor.setState({ initializeRealTimeUpdates: vi.fn(), stopExecution })
    const { result } = renderHook(useExecutionControls)
    act(() => editor.getState().setExecutionState({ status: 'running', progress: 51 }))
    expect(result.current.isExecuting).toBe(true)
    expect(result.current.executionState.progress).toBe(51)
    await result.current.stopExecution()
    expect(stopExecution).toHaveBeenCalledOnce()
  })

  it.each(['success', 'error'] as const)('leaves the running state after %s', status => {
    editor.setState({ initializeRealTimeUpdates: vi.fn() })
    const { result } = renderHook(useExecutionControls)
    act(() => editor.getState().setExecutionState({ status: 'running' }))
    expect(result.current.isExecuting).toBe(true)
    act(() => editor.getState().setExecutionState({ status, progress: 100 }))
    expect(result.current.isExecuting).toBe(false)
    expect(result.current.executionState.status).toBe(status)
  })
})
