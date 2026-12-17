import { action, command, showNode, toggle } from '@/__tests__/support/node'
import { editor } from '@/__tests__/support/editor'
import { describe, it, expect } from 'vitest'
import { act, fireEvent, screen, waitFor } from '@testing-library/react'

describe('Node disabled state across controls', () => {
  it.each([true, false])('keeps the context menu and switch in sync from disabled=%s', async disabled => {
    const { menu } = showNode({ disabled })
    await menu()
    fireEvent.click(command(disabled ? 'Enable Node' : 'Disable Node'))
    await waitFor(() => expect(toggle()).toHaveAttribute('aria-checked', String(disabled)))
    expect(editor.getState().workflow?.nodes[0].disabled).toBe(!disabled)
  })

  it('persists disabled state through a serialized workflow reload', () => {
    showNode()
    fireEvent.click(toggle())
    const restored = JSON.parse(JSON.stringify(editor.getState().workflow))
    act(() => editor.getState().setWorkflow(restored))
    expect(action()).toBeDisabled()
    expect(toggle()).toHaveAccessibleName(/Enable Test Node/)
  })

  it('undoes and redoes disabled state without losing the label', () => {
    showNode()
    fireEvent.click(toggle())
    act(() => editor.getState().undo())
    expect(action()).toBeEnabled()
    act(() => editor.getState().redo())
    expect(action()).toBeDisabled()
    expect(screen.getByText('Test Node')).toBeVisible()
  })

  it('locks the context execution command when disabled', async () => {
    const { menu, execute } = showNode({ disabled: true })
    await menu()
    expect(command('Execute Node')).toHaveAttribute('aria-disabled', 'true')
    fireEvent.click(command('Execute Node'))
    expect(execute).not.toHaveBeenCalled()
  })

  it('restores execution when re-enabled', async () => {
    const { execute } = showNode({ disabled: true })
    fireEvent.click(toggle())
    expect(action()).toBeEnabled()
    fireEvent.click(action())
    await waitFor(() => expect(execute).toHaveBeenCalledWith('start', undefined, 'single'))
  })
})
