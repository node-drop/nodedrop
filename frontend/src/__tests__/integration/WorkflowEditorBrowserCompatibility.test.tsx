import { describe, it, expect, vi } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { browserDownload, button, canvas, download, editor, editTitle, exampleWorkflow, mountToolbar, selectFile, toast, workflowFile } from '../support/editor'

describe('Workflow browser boundaries', () => {
  it.each(['file.JSON', 'file.workflow', 'file.json'])('reads %s with FileReader and an empty MIME type', async name => {
    mountToolbar()
    const reader = vi.spyOn(FileReader.prototype, 'readAsText')
    const file = workflowFile({}, name)
    const input = await selectFile(file)
    expect(input.accept).toBe('.json,.workflow')
    await screen.findByText('Imported')
    expect(reader.mock.calls[0][0]).toBe(file)
  })

  it('leaves the graph intact when the picker is cancelled', async () => {
    mountToolbar()
    const original = editor.getState().workflow
    await selectFile()
    expect(editor.getState().workflow).toBe(original)
    expect(toast.error).not.toHaveBeenCalled()
  })

  it('downloads a JSON blob using a connected anchor and releases its URL', async () => {
    const { click, create, revoke } = browserDownload()
    let filename = ''
    click.mockImplementation(function (this: HTMLAnchorElement) {
      expect(this.isConnected).toBe(true)
      filename = this.download
    })
    mountToolbar()
    await download()
    await waitFor(() => expect(click).toHaveBeenCalledOnce())
    expect(filename).toMatch(/^test_workflow_.*\.json$/)
    expect(create.mock.calls[0][0]).toBeInstanceOf(Blob)
    expect(create.mock.calls[0][0].type).toBe('application/json')
    expect(revoke).toHaveBeenCalledWith(create.mock.results[0].value)
    expect(document.querySelector('a[download]')).toBeNull()
  })

  it('cleans up even when a browser blocks a download', async () => {
    const { click, revoke } = browserDownload()
    click.mockImplementation(() => { throw new Error('Blocked download') })
    mountToolbar()
    await download()
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('Blocked download')))
    expect(revoke).toHaveBeenCalledOnce()
    expect(document.querySelector('a[download]')).toBeNull()
    expect(toast.success).not.toHaveBeenCalled()
  })

  it('reports an unavailable URL API', async () => {
    vi.stubGlobal('URL', class extends URL { static createObjectURL = undefined })
    mountToolbar()
    await download()
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('createObjectURL')))
    expect(toast.success).not.toHaveBeenCalled()
  })

  it('handles a read error without replacing the workflow', async () => {
    vi.spyOn(FileReader.prototype, 'readAsText').mockImplementation(function (this: FileReader) {
      this.dispatchEvent(new ProgressEvent('error'))
    })
    mountToolbar()
    await selectFile(workflowFile())
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(/read/i)))
    expect(editor.getState().workflowTitle).toBe('Test Workflow')
  })

  it('accepts a graph with many nodes below the size limit', async () => {
    const nodes = Array.from({ length: 500 }, (_, i) => ({ ...exampleWorkflow().nodes[0], id: String(i) }))
    mountToolbar()
    await selectFile(workflowFile({ nodes }))
    await screen.findByText('Imported')
    expect(editor.getState().workflow?.nodes).toHaveLength(500)
  })

  it.each(['ctrlKey', 'metaKey'])('opens a node picker at the viewport center with %s + K', modifier => {
    const screenToFlowPosition = vi.fn(() => ({ x: 30, y: 80 }))
    const setNodes = vi.fn()
    canvas.setState({ reactFlowInstance: { screenToFlowPosition, setNodes } })
    const { unmount } = mountToolbar()
    const event = { key: 'k', [modifier]: true }
    fireEvent.keyDown(document, { ...event, shiftKey: true })
    expect(setNodes).not.toHaveBeenCalled()
    fireEvent.keyDown(document, event)
    expect(screenToFlowPosition).toHaveBeenCalledWith({ x: window.innerWidth / 2, y: window.innerHeight / 2 })
    expect(setNodes.mock.calls[0][0]([])[0]).toMatchObject({ type: 'node-selector', position: { x: 30, y: 80 } })
    unmount()
    fireEvent.keyDown(document, event)
    expect(setNodes).toHaveBeenCalledOnce()
  })

  it('keeps title editing usable without local storage writes', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('Quota', 'QuotaExceededError') })
    mountToolbar()
    editTitle('Working draft')
    expect(button('Working draft')).toBeVisible()
  })

  it('supports a touch followed by a click on the title', () => {
    mountToolbar()
    const title = button('Test Workflow')
    fireEvent.touchStart(title)
    fireEvent.touchEnd(title)
    fireEvent.click(title)
    expect(screen.getByRole('textbox', { name: 'Workflow title' })).toHaveFocus()
  })

  it('exposes keyboard-focusable title and activation buttons', () => {
    mountToolbar()
    for (const name of ['Test Workflow', 'Inactive', 'Workflow actions', 'Save options']) {
      const control = button(name)
      expect(control.tabIndex).toBe(0)
      expect(control).toHaveAccessibleName(name)
    }
  })

  it('shows a single named confirmation for an unsaved draft', async () => {
    editor.setState({ isDirty: true })
    mountToolbar()
    await selectFile(workflowFile())
    const dialog = await screen.findByRole('dialog', { name: 'Import Workflow' })
    expect(dialog).toHaveAccessibleDescription(/unsaved changes/)
    fireEvent.keyDown(document, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(editor.getState().isDirty).toBe(true)
  })
})
