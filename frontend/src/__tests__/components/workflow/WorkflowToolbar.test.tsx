import { describe, expect, it, vi } from 'vitest'
import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { button, canvas, editor, environment, item, mountToolbar, openMenu, toolbar, toast } from '../../support/editor'

describe('Workflow toolbar', () => {
  it('names the workflow and both action menus', () => {
    mountToolbar()
    expect(button('Test Workflow')).toBeVisible()
    expect(button('Save options')).toHaveAttribute('aria-haspopup', 'menu')
    expect(button('Workflow actions')).toHaveAttribute('aria-haspopup', 'menu')
  })

  it('prevents a redundant save', () => {
    const { onSave } = mountToolbar()
    expect(button('Save')).toBeDisabled()
    fireEvent.click(button('Save'))
    expect(onSave).not.toHaveBeenCalled()
  })

  it.each(['isTitleDirty', 'isDirty'])('allows saving when %s is set', async field => {
    editor.setState({ [field]: true })
    const { onSave } = mountToolbar()
    expect(button('Save')).toBeEnabled()
    fireEvent.click(button('Save'))
    await waitFor(() => expect(button('Save')).toBeEnabled())
    expect(onSave).toHaveBeenCalledOnce()
  })

  it('disables both save actions until the request settles', async () => {
    editor.setState({ isDirty: true })
    let finish!: () => void
    const pending = new Promise<void>(resolve => { finish = resolve })
    const { onSave } = mountToolbar(vi.fn(() => pending))
    fireEvent.click(button('Save'))
    expect(button('Saving...')).toBeDisabled()
    expect(button('Save options')).toBeDisabled()
    fireEvent.click(button('Saving...'))
    expect(onSave).toHaveBeenCalledOnce()
    await act(async () => { finish(); await pending })
    expect(button('Save options')).toBeEnabled()
    expect(button('Save')).toBeEnabled()
  })

  it('offers a retry after a save failure', async () => {
    editor.setState({ isDirty: true })
    const { onSave } = mountToolbar(vi.fn().mockRejectedValueOnce(new Error('Offline')))
    fireEvent.click(button('Save'))
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Offline'))
    expect(editor.getState().isDirty).toBe(true)
    fireEvent.click(button('Save'))
    await waitFor(() => expect(button('Save')).toBeEnabled())
    expect(onSave).toHaveBeenCalledTimes(2)
  })

  it('offers a manual save when auto-save fails', () => {
    editor.setState({ isDirty: true })
    mountToolbar(vi.fn(), { autoSaveStatus: 'error', autoSaveError: 'Offline' })
    expect(button('Save')).toBeEnabled()
    expect(button('Save').querySelector('.text-red-500')).toBeInTheDocument()
  })

  it('saves from the secondary menu', async () => {
    editor.setState({ isDirty: true })
    const { onSave } = mountToolbar()
    await openMenu('Save options')
    fireEvent.click(item(/Save Workflow/))
    await waitFor(() => expect(onSave).toHaveBeenCalledOnce())
  })

  it('disables the secondary save action for a clean workflow', async () => {
    mountToolbar()
    await openMenu('Save options')
    expect(item(/Save Workflow/)).toHaveAttribute('aria-disabled', 'true')
  })

  it.each(['staging', 'production'] as const)('protects the %s view from manual saves', async selectedEnvironment => {
    environment.setState({ selectedEnvironment })
    editor.setState({ isDirty: true })
    mountToolbar()
    expect(button('Save')).toBeDisabled()
    await openMenu('Save options')
    expect(item(/Save Workflow/)).toHaveAttribute('aria-disabled', 'true')
  })

  it.each([true, false])('toggles workflow activation from %s and enables save', active => {
    editor.getState().updateWorkflow({ active })
    editor.setState({ isDirty: false })
    mountToolbar()
    fireEvent.click(button(active ? 'Active' : 'Inactive'))
    expect(editor.getState().workflow?.active).toBe(!active)
    expect(button(active ? 'Inactive' : 'Active')).toBeVisible()
    expect(button('Save')).toBeEnabled()
  })

  it('opens the workflow settings panel', async () => {
    mountToolbar()
    await openMenu()
    fireEvent.click(item('Workflow Settings'))
    expect(canvas.getState()).toMatchObject({ showRightSidebar: true, rightSidebarTab: 'workflow' })
  })

  it.each([true, false])('toggles the sidebar from %s', async showRightSidebar => {
    canvas.setState({ showRightSidebar })
    mountToolbar()
    await openMenu()
    fireEvent.click(item(showRightSidebar ? 'Hide Sidebar' : 'Show Sidebar'))
    expect(canvas.getState().showRightSidebar).toBe(!showRightSidebar)
  })

  it.each(['Import', 'Export'])('exposes an enabled %s menu item', async action => {
    mountToolbar()
    await openMenu()
    expect(item(action + ' Workflow')).not.toHaveAttribute('aria-disabled', 'true')
  })

  it.each(['Import', 'Export'])('locks both file actions during %s and displays progress', async action => {
    toolbar.setState(action === 'Import' ? { isImporting: true, importProgress: 42 } : { isExporting: true, exportProgress: 42 })
    mountToolbar()
    await openMenu()
    expect(item(/^Import/)).toHaveAttribute('aria-disabled', 'true')
    expect(item(/^Export/)).toHaveAttribute('aria-disabled', 'true')
    expect(item(/42%/)).toHaveTextContent(action + 'ing...')
    expect(item(/42%/).querySelector('.animate-spin')).toBeInTheDocument()
  })

  it('closes the action menu on Escape', async () => {
    mountToolbar()
    fireEvent.keyDown(await openMenu(), { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull())
  })
})
