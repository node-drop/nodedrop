import { action, showNode, toggle } from '@/__tests__/support/node'
import { button } from '@/__tests__/support/editor'
import { describe, it, expect } from 'vitest'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { NodeExecutionStatus } from '@/types'
import userEvent from '@testing-library/user-event'

describe('Accessible node actions', () => {
  it('associates the toolbar with the actual node', () => {
    showNode({ label: 'Fetch products' })
    expect(screen.getByRole('toolbar', { name: 'Controls for Fetch products' })).toBeVisible()
    expect(toggle()).toHaveAccessibleName(/Disable Fetch products/)
  })

  it('announces running, completion and failure', () => {
    const { status } = showNode()
    const live = screen.getByRole('toolbar').querySelector('[aria-live="polite"]')
    expect(live).toHaveAttribute('aria-atomic', 'true')
    status(NodeExecutionStatus.RUNNING)
    expect(live).toHaveTextContent('Executing http-request')
    status(NodeExecutionStatus.COMPLETED)
    expect(live).toHaveTextContent('executed successfully')
    status(NodeExecutionStatus.FAILED, 'timeout')
    expect(live).toHaveTextContent('execution failed')
  })

  it('announces both switch transitions', () => {
    showNode()
    const bar = screen.getByRole('toolbar')
    fireEvent.click(toggle())
    expect(within(bar).getByText('Test Node is now disabled')).toHaveAttribute('aria-live', 'polite')
    fireEvent.click(toggle())
    expect(within(bar).getByText('Test Node is now enabled')).toHaveAttribute('aria-live', 'polite')
  })

  it('describes the consequences of the switch', () => {
    showNode()
    expect(toggle()).toHaveAccessibleDescription(/currently enabled/)
    fireEvent.click(toggle())
    expect(toggle()).toHaveAccessibleDescription(/currently disabled/)
  })

  it('describes execution and why it is unavailable', () => {
    showNode()
    expect(action()).toHaveAccessibleDescription(/Executes this node/)
    fireEvent.click(toggle())
    expect(action()).toHaveAccessibleDescription(/disabled/)
  })

  it.each(['Enter', ' '])('activates execution with %j', async key => {
    const { execute } = showNode()
    action().focus()
    fireEvent.keyDown(action(), { key })
    await waitFor(() => expect(execute).toHaveBeenCalledOnce())
  })

  it.each(['Enter', ' '])('toggles with %j and preserves focus', key => {
    showNode()
    const control = toggle()
    control.focus()
    fireEvent.keyDown(control, { key })
    expect(toggle()).toHaveFocus()
    expect(toggle()).toHaveAttribute('aria-checked', 'false')
  })

  it.each([true, false])('allows Tab to leave the toolbar with shift=%s', shiftKey => {
    showNode()
    expect(fireEvent.keyDown(toggle(), { key: 'Tab', shiftKey })).toBe(true)
    expect(fireEvent.keyDown(action(), { key: 'Tab', shiftKey })).toBe(true)
  })

  it('does not repeat activation when a key is held', () => {
    const { execute } = showNode()
    fireEvent.keyDown(action(), { key: 'Enter', repeat: true })
    fireEvent.keyDown(toggle(), { key: ' ', repeat: true })
    expect(execute).not.toHaveBeenCalled()
    expect(toggle()).toHaveAttribute('aria-checked', 'true')
  })

  it('keeps focusable controls in document order', async () => {
    showNode({ selected: true })
    const user = userEvent.setup()
    action().focus()
    await user.tab()
    expect(toggle()).toHaveFocus()
    await user.tab()
    expect(button('Quick Settings')).toHaveFocus()
    await user.tab({ shift: true })
    expect(toggle()).toHaveFocus()
  })
})
