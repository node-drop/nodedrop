import { describe, it, expect, vi } from 'vitest'
import { waitFor } from '@testing-library/react'
import { browserDownload, download, editor, exampleWorkflow, mountToolbar, selectFile, toast, toolbar, workflowFile } from '../support/editor'
import { executionTransport } from '../support/execution'
import { workflowFileService } from '@/services/workflowFile'
import { executionWebSocket } from '@/services/ExecutionWebSocket'

describe('Workflow editor recovery', () => {
  it.each([
    [new File(['broken'], 'bad.json'), /invalid JSON/i],
    [new File(['{}'], 'bad.json'), /version field/i],
    [new File(['{}'], 'bad.txt'), /JSON file/i],
    [workflowFile({ name: '' }), /missing workflow name/i],
    [workflowFile({ nodes: {} }), /nodes array/i],
    [workflowFile({ connections: {} }), /connections array/i],
    [workflowFile({ nodes: [{ id: 'a', type: 'b' }] }), /invalid position/i],
  ] as const)('reports invalid input and keeps the previous draft (%#)', async (file, message) => {
    mountToolbar()
    const previous = editor.getState().workflow
    await selectFile(file)
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(message)))
    expect(toast.success).not.toHaveBeenCalled()
    expect(editor.getState().workflow).toBe(previous)
    expect(toolbar.getState().isImporting).toBe(false)
    expect(editor.getState().isImporting).toBe(false)
  })

  it('rejects oversized files before reading', async () => {
    const file = workflowFile()
    Object.defineProperty(file, 'size', { value: 50 * 1024 * 1024 + 1 })
    const read = vi.spyOn(FileReader.prototype, 'readAsText')
    mountToolbar()
    await selectFile(file)
    expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('50MB'))
    expect(read).not.toHaveBeenCalled()
  })

  it('retries the same import after a service error', async () => {
    vi.spyOn(workflowFileService, 'importWorkflow').mockRejectedValueOnce(new Error('Read interrupted'))
    mountToolbar()
    const file = workflowFile()
    await selectFile(file)
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Read interrupted'))
    expect(editor.getState().importError).toBe('Read interrupted')
    expect(toast.success).not.toHaveBeenCalled()
    await selectFile(file)
    await waitFor(() => expect(toast.success).toHaveBeenCalledOnce())
    expect(editor.getState().importError).toBeNull()
    expect(editor.getState().workflowTitle).toBe('Imported')
  })

  it('releases the export lock on failure and allows a second attempt', async () => {
    const { create } = browserDownload()
    create.mockImplementationOnce(() => { throw new Error('Memory pressure') })
    mountToolbar()
    await download()
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('Memory pressure')))
    expect(toolbar.getState()).toMatchObject({ isExporting: false, exportProgress: 0 })
    expect(toast.success).not.toHaveBeenCalled()
    await download()
    await waitFor(() => expect(toast.success).toHaveBeenCalledOnce())
    expect(toolbar.getState()).toMatchObject({ exportProgress: 100, exportError: null })
  })

  it('recovers after loading a workflow into an empty editor', async () => {
    editor.getState().setWorkflow(null)
    await expect(editor.getState().exportWorkflow()).rejects.toThrow('No workflow')
    browserDownload()
    editor.getState().setWorkflow(exampleWorkflow())
    await editor.getState().exportWorkflow()
    expect(editor.getState().exportError).toBeNull()
  })

  it('keeps unsaved changes when exporting an invalid graph', async () => {
    editor.getState().updateWorkflow({ nodes: [] })
    mountToolbar()
    await download()
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('at least one node')))
    expect(editor.getState().isDirty).toBe(true)
    expect(toast.success).not.toHaveBeenCalled()
  })

  const run = () => editor.getState().executeNode('start', undefined, 'workflow')

  it('can retry a disconnected execution after reconnecting', async () => {
    const { send, subscribe } = executionTransport()
    vi.mocked(executionWebSocket.getSocket).mockReturnValueOnce(null)
    await run()
    expect(editor.getState().executionState).toMatchObject({ status: 'error', error: 'Execution socket disconnected' })
    subscribe.mockImplementationOnce(async () => { send('completed') })
    await run()
    expect(editor.getState().lastExecutionResult?.status).toBe('success')
  })

  it('times out a missing acknowledgement and unlocks execution', async () => {
    const { emit } = executionTransport()
    emit.mockImplementationOnce(() => undefined)
    vi.useFakeTimers()
    try {
      const pending = run()
      await vi.waitFor(() => expect(emit).toHaveBeenCalledOnce())
      await vi.advanceTimersByTimeAsync(10000)
      await pending
      expect(editor.getState().executionState).toMatchObject({ status: 'error', error: 'Execution start timeout' })
    } finally { vi.useRealTimers() }
  })

  it('retains partial results on failure', async () => {
    const { send, subscribe } = executionTransport()
    const pending = run()
    await vi.waitFor(() => expect(subscribe).toHaveBeenCalled())
    send('node-started', { nodeId: 'start' })
    send('node-completed', { nodeId: 'start' })
    send('failed', { error: { message: 'Interrupted' } })
    await pending
    expect(editor.getState().lastExecutionResult).toMatchObject({
      status: 'error', error: 'Interrupted', nodeResults: [expect.objectContaining({ nodeId: 'start', status: 'success' })]
    })
  })

  it('does not report a paused workflow as failed', async () => {
    const { send, subscribe } = executionTransport()
    const pending = run()
    await vi.waitFor(() => expect(subscribe).toHaveBeenCalled())
    send('paused')
    await pending
    expect(editor.getState().executionState.status).toBe('paused')
    expect(editor.getState().lastExecutionResult).toBeNull()
  })
})
