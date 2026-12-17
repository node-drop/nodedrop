import { action, command, showNode, toggle } from '../support/node'
import { editor } from '../support/editor'
import { describe, it, expect } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'

describe('Canvas pointer and keyboard controls', () => {
  it('keeps controls available when the pointer leaves the node for the toolbar', () => {
    const { element } = showNode()
    fireEvent.mouseEnter(element())
    const bar = screen.getByRole('toolbar')
    fireEvent.mouseLeave(element(), { relatedTarget: bar })
    fireEvent.mouseEnter(bar)
    expect(action()).toBeVisible()
    expect(toggle()).toBeVisible()
  })

  it('keeps focused controls reachable after pointer exit', () => {
    const { element } = showNode()
    action().focus()
    fireEvent.mouseLeave(element())
    expect(action()).toHaveFocus()
    expect(action()).toBeVisible()
  })

  it('offers just the switch on an unselected non-executable node', () => {
    showNode({ executable: false })
    expect(screen.getByRole('toolbar').querySelectorAll('button')).toHaveLength(1)
    expect(toggle()).toBeVisible()
  })

  it.each(['Enter', ' ', 'click'])('starts a trigger using %j', async kind => {
    const { execute } = showNode({ category: 'trigger', type: 'manual-trigger' })
    if (kind === 'click') fireEvent.click(action())
    else fireEvent.keyDown(action(), { key: kind })
    await waitFor(() => expect(execute).toHaveBeenCalledWith('start', undefined, 'workflow'))
    expect(execute).toHaveBeenCalledOnce()
  })

  it.each(['Enter', ' ', 'click'])('changes disabled state using %j', kind => {
    showNode()
    if (kind === 'click') fireEvent.click(toggle())
    else fireEvent.keyDown(toggle(), { key: kind })
    expect(toggle()).toHaveAccessibleName(/Enable Test Node/)
    expect(action()).toBeDisabled()
  })

  it('ignores execution while disabled', () => {
    const { execute } = showNode({ disabled: true })
    fireEvent.click(action())
    fireEvent.keyDown(action(), { key: 'Enter' })
    expect(execute).not.toHaveBeenCalled()
  })

  it('does not execute on navigation keys', () => {
    const { execute } = showNode()
    for (const key of ['ArrowLeft', 'ArrowRight', 'Escape', 'Tab']) fireEvent.keyDown(action(), { key })
    expect(execute).not.toHaveBeenCalled()
  })

  it('allows a keyboard retry after an interrupted request', async () => {
    const { execute } = showNode()
    execute.mockRejectedValueOnce(new Error('Network unavailable'))
    fireEvent.click(action())
    await waitFor(() => expect(action()).toHaveAccessibleName(/failed.*retry/))
    fireEvent.keyDown(action(), { key: 'Enter' })
    await waitFor(() => expect(execute).toHaveBeenCalledTimes(2))
  })

  it('prevents changes using a read-only context menu', async () => {
    const { menu, execute } = showNode({ readOnly: true })
    await menu()
    for (const label of ['Disable Node', 'Execute Node', 'Delete']) {
      expect(command(label)).toHaveAttribute('aria-disabled', 'true')
    }
    fireEvent.click(command('Disable Node'))
    expect(editor.getState().isDirty).toBe(false)
    expect(execute).not.toHaveBeenCalled()
  })
})
