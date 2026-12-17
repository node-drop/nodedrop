/**
 * GitPanel Integration Test
 * 
 * Simple integration test to verify GitPanel component structure.
 * This test verifies the component can be imported and basic rendering works.
 */

import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { GitPanel } from '../GitPanel'

describe('GitPanel Integration', () => {
  it('should export GitPanel component', () => {
    expect(GitPanel).toBeDefined()
    render(<GitPanel />)
    expect(screen.getByText('No workflow loaded')).toBeVisible()
  })

  it('should have correct display name', () => {
    expect(GitPanel.displayName).toBe('GitPanel')
  })
})
