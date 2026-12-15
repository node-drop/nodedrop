import { useMemo } from 'react'
import { NodeTypes } from '@xyflow/react'
import { useNodeTypes } from '@/stores/nodeTypes'
import { CustomNode } from './CustomNode'
import {
  ChatInterfaceNode,
  ImagePreviewNode,
  DataPreviewNode,
  FormGeneratorNode,
  GroupNode,
  AnnotationNode,
  NodeSelectorNode,
} from './nodes'

interface UseWorkflowNodeTypesOptions {
  /** Include NodeSelectorNode (only needed in editor, not preview) */
  includeNodeSelector?: boolean
}

/**
 * Hook to create ReactFlow nodeTypes object with all registered node types.
 * Shared between WorkflowEditor and WorkflowPreview to ensure consistent rendering.
 */
export function useWorkflowNodeTypes(options: UseWorkflowNodeTypesOptions = {}) {
  const { includeNodeSelector = false } = options
  const { activeNodeTypes } = useNodeTypes()

  const nodeTypes: NodeTypes = useMemo(() => {
    const baseNodeTypes: NodeTypes = {
      custom: CustomNode as any,
      chat: ChatInterfaceNode as any,
      'image-preview': ImagePreviewNode as any,
      'data-preview': DataPreviewNode as any,
      'forms': FormGeneratorNode as any,
      group: GroupNode as any,
      annotation: AnnotationNode as any,
    }

    if (includeNodeSelector) {
      baseNodeTypes['node-selector'] = NodeSelectorNode as any
    }

    // Add all dynamic node types from store (they use CustomNode)
    activeNodeTypes.forEach(nodeType => {
      if (!baseNodeTypes[nodeType.name]) {
        baseNodeTypes[nodeType.name] = CustomNode as any
      }
    })

    return baseNodeTypes
  }, [activeNodeTypes, includeNodeSelector])

  return nodeTypes
}
