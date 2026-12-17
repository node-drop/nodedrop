import { editor, exampleWorkflow, canvas } from './editor'
import { useNodeTypesStore } from '@/stores'
import { CustomNode } from '@/components/workflow/CustomNode'
import { TooltipProvider } from '@/components/ui/tooltip'
import { ReactFlow, type Node } from '@xyflow/react'
import { render, screen, fireEvent, act } from '@testing-library/react'
import { vi } from 'vitest'
import { NodeExecutionStatus } from '@/types'

const nodeTypes = { custom: CustomNode }

export function showNode({ type = 'http-request', category = 'action', disabled = false, selected = false,
  readOnly = false, executable = true, canBeDisabled = true, label = 'Test Node', compact = false } = {}) {
  vi.stubGlobal('ResizeObserver', class {
    observe() {}
    unobserve() {}
    disconnect() {}
  })
  const definition = {
    name: type, displayName: 'Request', identifier: type, category, group: [category],
    inputs: ['main'], outputs: ['main'], properties: [], canExecuteIndividually: executable, canBeDisabled
  }
  useNodeTypesStore.getState().setNodeTypes([definition])
  const workflow = exampleWorkflow()
  const node = { ...workflow.nodes[0], type, disabled, name: label }
  editor.getState().setWorkflow({ ...workflow, nodes: [node] })
  const execute = vi.fn().mockResolvedValue(undefined)
  editor.setState({ readOnly, executeNode: execute })
  canvas.setState({ compactMode: compact })

  function Graph() {
    const current = editor(state => state.workflow!.nodes[0])
    const nodes: Node[] = [{ id: current.id, type: 'custom', position: current.position, selected, width: 220, height: 90,
      data: { nodeType: type, label: current.name, parameters: {}, disabled: current.disabled,
        inputs: definition.inputs, outputs: definition.outputs, nodeTypeDefinition: definition } }]
    return <ReactFlow nodes={nodes} nodeTypes={nodeTypes} width={800} height={600} />
  }

  const view = render(<TooltipProvider><Graph /></TooltipProvider>)
  const element = () => screen.getByText(label)
  const menu = async () => {
    fireEvent.contextMenu(element())
    return screen.findByRole('menu')
  }
  const status = (value: NodeExecutionStatus, error?: string) => {
    act(() => {
      const state = editor.getState()
      if (!state.executionState.executionId) {
        const id = 'node-' + crypto.randomUUID()
        state.executionManager.startExecution(id, node.id, [node.id])
        state.executionManager.setCurrentExecution(id)
        state.setExecutionState({ executionId: id })
        state.initializeFlowExecution(id, [node.id])
      }
      state.updateNodeExecutionState(node.id, value, { error, startTime: Date.now() })
    })
  }
  return { ...view, execute, element, menu, status, node }
}

export const action = () => screen.getByRole('button', { name: /execute|executing|execution/i })
export const command = (name: string | RegExp) => screen.getByRole('menuitem', { name })

export const toggle = () => screen.getByRole('switch')
