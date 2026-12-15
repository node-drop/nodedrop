import { describe, expect, it, vi } from 'vitest'
import { act, fireEvent, renderHook, screen, waitFor } from '@testing-library/react'
import { browserDownload, button, download, editor, editTitle, environment, exampleWorkflow, mountToolbar, selectFile, toast, workflowFile } from '../support/editor'
import { useWorkflowOperations } from '@/hooks/workflow/useWorkflowOperations'
import { useWorkflowAutoSave } from '@/hooks/workflow/useWorkflowAutoSave'
import { workflowService } from '@/services'
import { userService } from '@/services/user'
import { useAuthStore } from '@/stores'
import { persistWorkflow } from '@/hooks/workflow/persistWorkflow'

function signedIn() {
  useAuthStore.setState({ user: { id: 'owner' } as NonNullable<ReturnType<typeof useAuthStore.getState>['user']> })
}

describe('Editor data lifecycle', () => {
  it('saves the edited title through the editor operation', async () => {
    signedIn()
    const update = vi.spyOn(workflowService, 'updateWorkflow').mockResolvedValue({ ...exampleWorkflow(), name: 'Edited' })
    const { result } = renderHook(useWorkflowOperations)
    mountToolbar(vi.fn(() => result.current.saveWorkflow()))
    editTitle('Edited')
    fireEvent.click(button('Save'))
    await waitFor(() => expect(button('Save')).toBeDisabled())
    expect(update).toHaveBeenCalledWith('editor-test', expect.objectContaining({ name: 'Edited' }))
    expect(editor.getState()).toMatchObject({ isDirty: false, isTitleDirty: false, workflowTitle: 'Edited' })
  })

  it('retains the draft and allows retry when the API fails', async () => {
    signedIn()
    const update = vi.spyOn(workflowService, 'updateWorkflow').mockRejectedValueOnce(new Error('Offline'))
      .mockResolvedValueOnce({ ...exampleWorkflow(), name: 'Draft' })
    editor.getState().updateTitle('Draft')
    const { result } = renderHook(useWorkflowOperations)
    await act(async () => { expect(await result.current.saveWorkflow()).toBe(false) })
    expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('Offline'))
    expect(editor.getState()).toMatchObject({ isDirty: true, workflowTitle: 'Draft' })
    await act(async () => { expect(await result.current.saveWorkflow()).toBe(true) })
    expect(update).toHaveBeenCalledTimes(2)
    expect(editor.getState().isDirty).toBe(false)
  })

  it.each([false, true])('preserves newer title edits while saving with preserveUI=%s', async preserveUI => {
    signedIn()
    vi.spyOn(workflowService, 'updateWorkflow').mockResolvedValue(exampleWorkflow())
    const saving = persistWorkflow(preserveUI)
    editor.getState().updateTitle('Newer')
    expect(await saving).toBe(false)
    expect(editor.getState()).toMatchObject({ workflowTitle: 'Newer', isTitleDirty: true })
  })

  it('serializes overlapping writes and saves the latest graph', async () => {
    signedIn()
    const update = vi.spyOn(workflowService, 'updateWorkflow').mockResolvedValueOnce(exampleWorkflow())
      .mockResolvedValueOnce({ ...exampleWorkflow(), active: true })
    const first = persistWorkflow(true)
    editor.getState().updateWorkflow({ active: true })
    const second = persistWorkflow()
    expect(update).toHaveBeenCalledOnce()
    expect(await first).toBe(false)
    expect(await second).toBe(true)
    expect(update).toHaveBeenLastCalledWith('editor-test', expect.objectContaining({ active: true }))
    expect(editor.getState().workflow?.active).toBe(true)
  })

  it('does not replace another workflow opened before a response', async () => {
    signedIn()
    vi.spyOn(workflowService, 'updateWorkflow').mockResolvedValue(exampleWorkflow())
    const first = persistWorkflow()
    editor.getState().setWorkflow({ ...exampleWorkflow(), id: 'other', name: 'Another' })
    expect(await first).toBe(false)
    expect(editor.getState().workflow?.id).toBe('other')
  })

  it('blocks autosave in a deployed environment', async () => {
    signedIn()
    const update = vi.spyOn(workflowService, 'updateWorkflow')
    environment.setState({ selectedEnvironment: 'production' })
    await expect(persistWorkflow(true)).rejects.toThrow('Update Environment')
    expect(update).not.toHaveBeenCalled()
  })

  it('autosaves subsequent activation and title changes', async () => {
    signedIn()
    vi.spyOn(userService, 'getPreferences').mockResolvedValue({ autoSave: { enabled: true, debounceMs: 10, saveOnExecute: true } })
    const update = vi.spyOn(workflowService, 'updateWorkflow').mockResolvedValueOnce({ ...exampleWorkflow(), active: true })
      .mockResolvedValueOnce({ ...exampleWorkflow(), active: true, name: 'Next' })
    renderHook(() => useWorkflowAutoSave({ debounceMs: 10 }))
    act(() => editor.getState().updateWorkflow({ active: true }))
    await waitFor(() => expect(update).toHaveBeenCalledTimes(1))
    act(() => editor.getState().updateTitle('Next'))
    await waitFor(() => expect(update).toHaveBeenCalledTimes(2))
    expect(update).toHaveBeenLastCalledWith('editor-test', expect.objectContaining({ name: 'Next', active: true }))
    expect(editor.getState().isTitleDirty).toBe(false)
  })

  it('imports into the current workflow without adopting file ownership or activation', async () => {
    mountToolbar()
    await selectFile(workflowFile({ id: 'other', userId: 'other', active: true }))
    await screen.findByText('Imported')
    expect(editor.getState().workflow).toMatchObject({ id: 'editor-test', userId: 'owner', active: false })
    expect(button('Save')).toBeEnabled()
    expect(toast.success).toHaveBeenCalledWith('Workflow imported successfully')
  })

  it.each(['isTitleDirty', 'isDirty'])('allows cancelling replacement when %s', async key => {
    editor.setState({ [key]: true })
    mountToolbar()
    await selectFile(workflowFile())
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }))
    expect(editor.getState().workflowTitle).toBe('Test Workflow')
    expect(editor.getState().isDirty || editor.getState().isTitleDirty).toBe(true)
    expect(toast.success).not.toHaveBeenCalled()
  })

  it('replaces an unsaved draft only after confirmation', async () => {
    mountToolbar()
    editTitle('Draft')
    await selectFile(workflowFile())
    expect(editor.getState().workflowTitle).toBe('Draft')
    fireEvent.click(await screen.findByRole('button', { name: 'Import Anyway' }))
    await screen.findByText('Imported')
    expect(editor.getState().isDirty).toBe(true)
  })

  it('round-trips an exported graph through the browser file picker', async () => {
    const { create } = browserDownload()
    mountToolbar()
    await download()
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Workflow exported successfully'))
    const [blob] = create.mock.calls[0]
    act(() => editor.getState().setWorkflow({ ...exampleWorkflow(), name: 'Empty', nodes: [] }))
    await selectFile(new File([blob], 'roundtrip.json'))
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Workflow imported successfully'))
    expect(editor.getState().workflow?.nodes).toEqual(exampleWorkflow().nodes)
    expect(editor.getState().workflowTitle).toBe('Test Workflow')
  })
})
