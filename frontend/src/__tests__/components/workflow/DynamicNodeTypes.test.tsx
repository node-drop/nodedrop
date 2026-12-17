import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import { useWorkflowNodeTypes } from '@/components/workflow/useWorkflowNodeTypes'
import { useNodeTypesStore } from '@/stores/nodeTypes'
import { nodeService } from '@/services/node'
import { CustomNode } from '@/components/workflow/CustomNode'

describe('Workflow node renderer catalog', () => {
  const definition = { name: 'external-node', category: 'action', displayName: 'External', group: ['action'] }
  beforeEach(() => {
    vi.restoreAllMocks()
    useNodeTypesStore.setState(useNodeTypesStore.getInitialState())
  })

  it('includes built-in node renderers without fetching until a selector requests them', () => {
    const fetch = vi.spyOn(nodeService, 'getNodeTypes')
    const { result } = renderHook(() => useWorkflowNodeTypes({ includeNodeSelector: true }))
    expect(Object.keys(result.current)).toEqual(expect.arrayContaining(['group', 'annotation', 'custom', 'node-selector', 'forms', 'chat']))
    expect(fetch).not.toHaveBeenCalled()
  })

  it('updates the live map on catalog load and ignores inactive types', () => {
    const { result } = renderHook(useWorkflowNodeTypes)
    expect(result.current['external-node']).toBeUndefined()
    act(() => useNodeTypesStore.getState().setNodeTypes([definition, { ...definition, name: 'retired', active: false, isActive: false }]))
    expect(result.current['external-node']).toBe(CustomNode)
    expect(result.current.retired).toBeUndefined()
    expect(result.current['node-selector']).toBeUndefined()
  })

  it('coalesces overlapping catalog requests and updates the editor', async () => {
    const fetch = vi.spyOn(nodeService, 'getNodeTypes').mockResolvedValue([definition])
    const { result } = renderHook(useWorkflowNodeTypes)
    const { fetchNodeTypes } = useNodeTypesStore.getState()
    await act(async () => { await Promise.all([fetchNodeTypes(), fetchNodeTypes()]) })
    expect(fetch).toHaveBeenCalledOnce()
    expect(result.current['external-node']).toBe(CustomNode)
  })

  it('retains the specialized renderer on name collision and reuses loaded data', () => {
    useNodeTypesStore.getState().setNodeTypes([definition, { ...definition, name: 'forms' }])
    const fetch = vi.spyOn(nodeService, 'getNodeTypes')
    const { result } = renderHook(useWorkflowNodeTypes)
    expect(result.current.forms).toBeDefined()
    expect(result.current.forms).not.toBe(CustomNode)
    expect(result.current['external-node']).toBe(CustomNode)
    expect(fetch).not.toHaveBeenCalled()
  })
})
