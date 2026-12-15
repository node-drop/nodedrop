import { showNode, toggle } from '@/__tests__/support/node'
import { editor } from '@/__tests__/support/editor'
import { describe, it, expect } from 'vitest'
import { fireEvent } from '@testing-library/react'

describe('Disable switch', () => {
  it.each([false, true])('updates the workflow from disabled=%s', disabled => {
    showNode({ disabled })
    fireEvent.click(toggle())
    expect(editor.getState().workflow?.nodes[0].disabled).toBe(!disabled)
    expect(editor.getState().isDirty).toBe(true)
    expect(toggle()).toHaveAttribute('aria-checked', String(disabled))
  })

  it.each([false, true])('reflects disabled=%s on the node surface', disabled => {
    const { container } = showNode({ disabled })
    expect(Boolean(container.querySelector('.bg-card.opacity-60'))).toBe(disabled)
  })
})
