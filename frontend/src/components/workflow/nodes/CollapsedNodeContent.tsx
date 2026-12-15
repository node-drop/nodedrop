import React, { ReactNode } from 'react'
import { ChevronDown } from 'lucide-react'
import { NodeHandles } from '../components/NodeHandles'
import { NodeToolbarContent } from '../components/NodeToolbarContent'
import { NodeIcon } from '../components/NodeIcon'
import { NodeHeader } from '../components/NodeHeader'
import { NodeLabel } from './NodeLabel'
import { getNodeStatusClasses } from '../utils/nodeStyleUtils'
import { LoadingBorder } from './LoadingBorder'
import { NodeStatusIcons } from './NodeStatusIcons'
import { useNodeValidation } from '@/hooks/workflow'

/**
 * Convert camelCase or snake_case strings to readable text with spaces
 * Examples: "emailFinder" -> "Email Finder", "batch_create" -> "Batch Create"
 */
function formatOperationName(value: string): string {
  if (!value) return ''
  
  // Handle snake_case
  if (value.includes('_')) {
    return value
      .split('_')
      .map(word => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
      .join(' ')
  }
  
  // Handle camelCase
  return value
    .replace(/([A-Z])/g, ' $1')
    .replace(/^./, str => str.toUpperCase())
    .trim()
}

interface CollapsedNodeContentProps {
  // Node identification
  id: string
  
  // Node data
  data: {
    label: string
    nodeType: string
    disabled: boolean
    status?: 'idle' | 'running' | 'success' | 'error' | 'skipped'
    mockDataPinned?: boolean
    mockData?: any
  }
  
  // Visual state
  selected: boolean
  effectiveStatus?: string
  effectiveCollapsedWidth: string
  minHeight: string
  containerClasses: string
  className?: string
  
  // Node configuration
  nodeConfig?: any
  small?: boolean
  compactMode?: boolean
  isServiceNode?: boolean
  iconSize: 'sm' | 'md'
  labelClass: string
  
  // Handles
  nodeInputs: string[]
  nodeOutputs: string[]
  nodeInputNames?: string[]
  nodeOutputNames?: string[]
  isTrigger: boolean
  showInputLabels: boolean
  showOutputLabels: boolean
  hoveredOutput: string | null
  hoveredInput?: string | null
  onOutputMouseEnter: (output: string) => void
  onOutputMouseLeave: () => void
  onInputMouseEnter?: (input: string) => void
  onInputMouseLeave?: () => void
  
  // Actions
  handleOutputClick: (event: React.MouseEvent<HTMLDivElement>, outputHandle: string) => void
  handleInputClick: (event: React.MouseEvent<HTMLDivElement>, input: string) => void
  handleServiceInputClick: (event: React.MouseEvent<HTMLDivElement>, input: string) => void
  handleDoubleClick: (e: React.MouseEvent) => void
  handleToggleExpandClick: () => void
  handleExecuteNode: (nodeId: string, nodeType: string) => void
  handleRetryNode: (nodeId: string, nodeType: string) => void
  handleToggleDisabled: (nodeId: string, disabled: boolean) => void
  
  // Execution state
  nodeExecutionState: {
    isExecuting: boolean
    hasError: boolean
    hasSuccess: boolean
    executionError?: any
  }
  executionStatus: string
  
  // Content
  customContent?: ReactNode
  collapsedContent?: ReactNode
  Icon?: any
  iconColor?: string
  headerInfo?: string
  nodeEnhancements?: ReactNode[]
  
  // Flags
  isReadOnly?: boolean
  canExpand: boolean
  expandedContent?: ReactNode
}

/**
 * CollapsedNodeContent - Renders the collapsed view of a node
 * Extracted to reduce duplication between tooltip and non-tooltip versions
 */
export function CollapsedNodeContent({
  id,
  data,
  selected,
  effectiveStatus,
  effectiveCollapsedWidth,
  minHeight,
  containerClasses,
  className,
  nodeConfig,
  small,
  compactMode,
  isServiceNode,
  iconSize,
  labelClass,
  nodeInputs,
  nodeOutputs,
  nodeInputNames,
  nodeOutputNames,
  isTrigger,
  showInputLabels,
  showOutputLabels,
  hoveredOutput,
  hoveredInput,
  onOutputMouseEnter,
  onOutputMouseLeave,
  onInputMouseEnter,
  onInputMouseLeave,
  handleOutputClick,
  handleInputClick,
  handleServiceInputClick,
  handleDoubleClick,
  handleToggleExpandClick,
  handleExecuteNode,
  handleRetryNode,
  handleToggleDisabled,
  nodeExecutionState,
  executionStatus,
  customContent,
  collapsedContent,
  Icon,
  iconColor,
  headerInfo,
  nodeEnhancements,
  isReadOnly,
  canExpand,
  expandedContent
}: CollapsedNodeContentProps) {
  // Get validation errors for this node
  const { errors } = useNodeValidation(id)
  const hasValidationErrors = errors.length > 0
  
  const isRunning = effectiveStatus === 'running'
  
  return (
    <div className="relative">
      <LoadingBorder isLoading={isRunning}>
        <div
          onDoubleClick={handleDoubleClick}
          className={`relative bg-card rounded-lg border shadow-sm transition-all duration-200 hover:shadow-md ${getNodeStatusClasses(
            effectiveStatus,
            selected,
            data.disabled,
            hasValidationErrors
          )} ${className}`}
          style={{
            width: effectiveCollapsedWidth,
            minHeight
          }}
        >
      {/* Dynamic Handles */}
      <NodeHandles
        inputs={nodeInputs}
        outputs={nodeOutputs}
        inputNames={nodeInputNames}
        outputNames={nodeOutputNames}
        inputsConfig={nodeConfig?.inputsConfig}
        disabled={data.disabled}
        isTrigger={isTrigger}
        hoveredOutput={hoveredOutput}
        hoveredInput={hoveredInput}
        onOutputMouseEnter={onOutputMouseEnter}
        onOutputMouseLeave={onOutputMouseLeave}
        onInputMouseEnter={onInputMouseEnter}
        onInputMouseLeave={onInputMouseLeave}
        onOutputClick={handleOutputClick}
        onInputClick={handleInputClick}
        onServiceInputClick={handleServiceInputClick}
        readOnly={isReadOnly}
        showInputLabels={showInputLabels}
        showOutputLabels={showOutputLabels}
        compactMode={compactMode}
      />

      {/* Node Toolbar */}
      <NodeToolbarContent
        nodeId={id}
        nodeType={data.nodeType}
        nodeLabel={data.label}
        disabled={data.disabled}
        isExecuting={nodeExecutionState.isExecuting}
        hasError={nodeExecutionState.hasError}
        hasSuccess={nodeExecutionState.hasSuccess}
        executionError={nodeExecutionState.executionError}
        workflowExecutionStatus={executionStatus}
        onExecute={handleExecuteNode}
        onRetry={handleRetryNode}
        onToggleDisabled={handleToggleDisabled}
        isReadOnly={isReadOnly}
      />

      {/* Render custom content or NodeContent with icon, or default header */}
      {customContent ? (
        customContent
      ) : nodeConfig ? (
        <div className="relative h-full flex items-center">
          <div className={`flex items-center w-full ${containerClasses}`}>
            <NodeIcon
              config={nodeConfig}
              isExecuting={nodeExecutionState.isExecuting}
              size={iconSize}
            />
            <div className="flex flex-col min-w-0 flex-1">
              <NodeLabel
                label={data.label}
                small={small}
                compactMode={compactMode}
                labelClass={labelClass}
              />
              {isTrigger && !compactMode && (
                <span className="text-[8px] text-muted-foreground tracking-wide capitalize">
                  trigger
                </span>
              )}
              {!isTrigger && !compactMode && (nodeConfig as any)?.operation && (
                <span className="text-[8px] text-muted-foreground tracking-wide truncate">
                  {(nodeConfig as any).resource && (nodeConfig as any).resource !== (nodeConfig as any).operation
                    ? `${formatOperationName((nodeConfig as any).resource)} • ${formatOperationName((nodeConfig as any).operation)}`
                    : formatOperationName((nodeConfig as any).operation)}
                </span>
              )}
            </div>
          </div>
          {/* Render node enhancements (badges, overlays, etc.) */}
          {nodeEnhancements}
        </div>
      ) : (
        <>
          {/* Compact Header */}
          <NodeHeader
            label={data.label}
            headerInfo={headerInfo}
            icon={Icon ? { Icon, iconColor, config: { isTrigger } } : undefined}
            isExpanded={false}
            canExpand={canExpand && !!expandedContent}
            onToggleExpand={handleToggleExpandClick}
            isExecuting={nodeExecutionState.isExecuting}
            hideLabel={compactMode && isServiceNode}
          />

          {/* Optional collapsed content */}
          {collapsedContent && <div>{collapsedContent}</div>}
        </>
      )}

        </div>
      </LoadingBorder>
      
      {/* Bottom Expand Button - Outside LoadingBorder to avoid clipping */}
      {canExpand && !!expandedContent && (
        <button
          onClick={handleToggleExpandClick}
          className="absolute -bottom-2.5 left-1/2 -translate-x-1/2 flex h-5 w-5 items-center justify-center rounded-full bg-card border border-border shadow-sm hover:shadow-md text-muted-foreground hover:bg-accent hover:text-accent-foreground transition-all z-10 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
          aria-label="Expand node"
        >
          <ChevronDown className="h-3 h-3" />
        </button>
      )}
      
      {/* Status Icons - Outside LoadingBorder to avoid clipping */}
      <NodeStatusIcons
        errors={errors}
        nodeExecutionState={nodeExecutionState}
        hasNodeConfig={!!nodeConfig}
        hasPinnedData={!!(data.mockDataPinned && data.mockData)}
      />
    </div>
  )
}

CollapsedNodeContent.displayName = 'CollapsedNodeContent'
