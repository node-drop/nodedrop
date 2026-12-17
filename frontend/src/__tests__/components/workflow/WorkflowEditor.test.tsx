import { editor, mountToolbar, button, editTitle, canvas } from '../../support/editor'
import { describe, it, expect, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { WorkflowEditorWrapper } from '@/components/workflow/WorkflowEditor'

vi.mock('@/components/workflow/WorkflowCanvas', () => ({
  WorkflowCanvas: ({ nodes, nodeTypes, readOnly, executionMode }) => (
    <section aria-label="Canvas" data-readonly={readOnly} data-execution={executionMode}>
      {nodes.map(node => <span key={node.id}>{node.data.label}</span>)}
      {nodeTypes['node-selector'] && <span>Node selector available</span>}
    </section>
  )
}))
vi.mock('@/components/workflow/ExecutionPanel', () => ({
  ExecutionPanel: ({ executionState }) => <output aria-label="Execution">{executionState.status}</output>
}))
vi.mock('@/components/workflow/RightSidebar', () => ({ RightSidebar: () => <aside>Settings</aside> }))

function mount(readOnly = false) {
  editor.setState({ initializeRealTimeUpdates: vi.fn() })
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
  return render(<MemoryRouter><WorkflowEditorWrapper nodeTypes={[]} readOnly={readOnly} executionMode={readOnly} /></MemoryRouter>)
}

describe('Workflow editor composition', () => {
  it('maps workflow nodes into the canvas and supplies the selector', async () => {
    mount()
    expect(await screen.findByText('Start')).toBeVisible()
    expect(screen.getByText('Node selector available')).toBeVisible()
    expect(screen.getByLabelText('Execution')).toHaveTextContent('idle')
  })

  it('shares edit state with its sibling toolbar', async () => {
    mount()
    const { onSave } = mountToolbar()
    editTitle('Renamed')
    expect(editor.getState().workflowTitle).toBe('Renamed')
    fireEvent.click(button('Save'))
    await screen.findByRole('button', { name: 'Save' })
    expect(onSave).toHaveBeenCalledOnce()
  })

  it('passes execution history mode through as read-only', () => {
    mount(true)
    const canvasElement = screen.getByRole('region', { name: 'Canvas' })
    expect(canvasElement).toHaveAttribute('data-readonly', 'true')
    expect(canvasElement).toHaveAttribute('data-execution', 'true')
  })

  it('opens the configured right sidebar', () => {
    canvas.getState().openRightSidebar('settings')
    mount()
    expect(screen.getByRole('complementary')).toHaveTextContent('Settings')
  })
})
