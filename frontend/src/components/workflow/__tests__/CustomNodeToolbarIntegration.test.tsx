import { action, showNode, toggle } from '@/__tests__/support/node'
import { canvas, button } from '@/__tests__/support/editor'
import { describe, it, expect } from 'vitest'
import { fireEvent, screen } from '@testing-library/react'

describe('Node toolbar and catalog', () => {
  it.each(['trigger', 'action', 'condition', 'transform'])('shows execution and disable for eligible %s nodes', category => {
    showNode({ category })
    expect(action()).toBeEnabled()
    expect(toggle()).toHaveAccessibleName(/Disable Test Node/)
  })

  it.each(['service', 'tool'])('suppresses execution for %s nodes', category => {
    showNode({ category })
    expect(screen.queryByRole('button', { name: /Execute/ })).toBeNull()
    expect(toggle()).toBeVisible()
  })

  it('hides both actions when the catalog disallows them', () => {
    showNode({ executable: false, canBeDisabled: false })
    expect(screen.queryByRole('toolbar')).toBeNull()
  })

  it('excludes quick settings until selection', () => {
    showNode()
    expect(screen.queryByRole('button', { name: 'Quick Settings' })).toBeNull()
  })

  it('opens the settings sidebar for a selected node', () => {
    showNode({ selected: true })
    fireEvent.click(button('Quick Settings'))
    expect(canvas.getState()).toMatchObject({ showRightSidebar: true, rightSidebarTab: 'settings' })
    expect(screen.queryByRole('button', { name: 'Quick Settings' })).toBeNull()
  })

  it('excludes all editing controls for a selected read-only node', () => {
    showNode({ selected: true, readOnly: true })
    expect(screen.queryByRole('toolbar')).toBeNull()
  })

  it('configures a horizontal toolbar in the React Flow portal', () => {
    showNode()
    const bar = screen.getByRole('toolbar')
    expect(bar).toHaveAttribute('aria-orientation', 'horizontal')
    expect(bar.closest('.react-flow__node-toolbar')).toBeTruthy()
  })

  it('orders execute, enable switch and settings consistently', () => {
    showNode({ selected: true })
    expect([...screen.getByRole('toolbar').querySelectorAll('button')]).toEqual([action(), toggle(), button('Quick Settings')])
  })

  it('locks quick settings when disabled', () => {
    showNode({ selected: true, disabled: true })
    expect(button('Quick Settings')).toBeDisabled()
  })
})
