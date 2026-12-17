import { useNodeTypes } from '@/stores'
import {
  Background,
  BackgroundVariant,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
} from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import { useMemo } from 'react'
import { useWorkflowNodeTypes } from '@/components/workflow/useWorkflowNodeTypes'
import { transformWorkflowNodesToReactFlow, transformWorkflowEdgesToReactFlow } from '@/components/workflow/workflowTransformers'
import type { Template } from './sampleTemplates'
import '../workflow/reactflow-theme.css'
import { Maximize2, ZoomIn, ZoomOut } from 'lucide-react'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'

interface WorkflowPreviewProps {
  template: Template
  height?: number | string
  showZoomControls?: boolean
}

function WorkflowPreviewInner({ template, height = 180, showZoomControls = false }: WorkflowPreviewProps) {
  const { activeNodeTypes } = useNodeTypes()
  const { zoomIn, zoomOut, fitView } = useReactFlow()

  // Use shared nodeTypes hook for consistent rendering with WorkflowEditor
  const nodeTypes = useWorkflowNodeTypes()

  // Transform workflow nodes to ReactFlow format
  const nodes = useMemo(() => {
    if (!template.workflow?.nodes) return []

    // Mock execution state for preview (all idle)
    const executionState = { status: 'idle' as const }
    const getNodeResult = () => undefined

    return transformWorkflowNodesToReactFlow(
      template.workflow.nodes as any,
      activeNodeTypes,
      executionState,
      getNodeResult,
      null
    )
  }, [template.workflow?.nodes, activeNodeTypes])

  // Transform workflow connections to ReactFlow edges
  const edges = useMemo(() => {
    if (!template.workflow?.connections) return []

    return transformWorkflowEdgesToReactFlow(
      template.workflow.connections as any,
      undefined,
      template.workflow.nodes as any,
      activeNodeTypes
    )
  }, [template.workflow?.connections, template.workflow?.nodes, activeNodeTypes])

  if (!template.workflow?.nodes || template.workflow.nodes.length === 0) {
    return (
      <div
        className="flex items-center justify-center text-muted-foreground text-sm bg-muted/30 rounded-lg"
        style={{ height }}
      >
        No preview available
      </div>
    )
  }

  return (
    <div style={{ height }} className="rounded-lg overflow-hidden bg-background workflow-preview-container p-2 relative">
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        fitView
        fitViewOptions={{ padding: 0, maxZoom: 1, minZoom: 0.1 }}
        nodesDraggable={false}
        nodesConnectable={false}
        elementsSelectable={false}
        panOnDrag={showZoomControls}
        zoomOnScroll={showZoomControls}
        zoomOnDoubleClick={false}
        preventScrolling={!showZoomControls}
        proOptions={{ hideAttribution: true }}
        minZoom={0.1}
        maxZoom={2}
      >
        <Background
          variant={BackgroundVariant.Dots}
          gap={12}
          size={1}
          color="hsl(var(--muted-foreground) / 0.15)"
        />
      </ReactFlow>
      {/* Overlay to allow scroll pass-through on card previews */}
      {!showZoomControls && (
        <div className="absolute inset-0 z-10" />
      )}
      {showZoomControls && (
        <div className="absolute bottom-3 right-3 flex items-center gap-0.5 rounded-md border bg-card px-1 py-1 shadow-md">
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                onClick={() => zoomOut()}
                className="flex h-6 w-6 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                aria-label="Zoom Out"
              >
                <ZoomOut className="h-3.5 w-3.5" />
              </button>
            </TooltipTrigger>
            <TooltipContent side="top">
              <p>Zoom Out</p>
            </TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                onClick={() => zoomIn()}
                className="flex h-6 w-6 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                aria-label="Zoom In"
              >
                <ZoomIn className="h-3.5 w-3.5" />
              </button>
            </TooltipTrigger>
            <TooltipContent side="top">
              <p>Zoom In</p>
            </TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                onClick={() => fitView({ padding: 0.1 })}
                className="flex h-6 w-6 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                aria-label="Fit View"
              >
                <Maximize2 className="h-3.5 w-3.5" />
              </button>
            </TooltipTrigger>
            <TooltipContent side="top">
              <p>Fit View</p>
            </TooltipContent>
          </Tooltip>
        </div>
      )}
      <style>{`
        .workflow-preview-container .node-toolbar-container,
        .workflow-preview-container .react-flow__node-toolbar {
          display: none !important;
        }
      `}</style>
    </div>
  )
}

// Wrapper with ReactFlowProvider
export function WorkflowPreview(props: WorkflowPreviewProps) {
  return (
    <ReactFlowProvider>
      <WorkflowPreviewInner {...props} />
    </ReactFlowProvider>
  )
}
