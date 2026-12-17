import './toolbar-buttons.css'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { AlertCircle, CheckCircle, Loader2, Play, RotateCcw } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { ExecuteToolbarButtonProps } from './types'

export function ExecuteToolbarButton({
  nodeId,
  nodeType,
  isExecuting,
  canExecute,
  hasError = false,
  hasSuccess = false,
  executionError,
  onExecute,
  onRetry,
  className
}: ExecuteToolbarButtonProps) {
  // Local state for success feedback timing
  const [showSuccess, setShowSuccess] = useState(false)
  // Local state for retry countdown
  const [retryCountdown, setRetryCountdown] = useState(0)
  // Ref for live region announcements
  const liveRegionRef = useRef<HTMLDivElement>(null)

  // Handle success state display timing
  useEffect(() => {
    if (hasSuccess && !isExecuting) {
      setShowSuccess(true)
      const timer = setTimeout(() => {
        setShowSuccess(false)
      }, 2000) // Show success for 2 seconds
      return () => clearTimeout(timer)
    } else {
      setShowSuccess(false)
    }
  }, [hasSuccess, isExecuting])

  // Handle retry countdown for retryable errors
  useEffect(() => {
    if (hasError && executionError?.isRetryable && executionError.retryAfter) {
      let timer: ReturnType<typeof setTimeout> | undefined
      const retryAfterMs = executionError.retryAfter
      const startTime = Date.now()
      
      const updateCountdown = () => {
        const elapsed = Date.now() - startTime
        const remaining = Math.max(0, Math.ceil((retryAfterMs - elapsed) / 1000))
        setRetryCountdown(remaining)
        
        if (remaining > 0) {
          timer = setTimeout(updateCountdown, 1000)
        }
      }
      
      updateCountdown()
      return () => clearTimeout(timer)
    } else {
      setRetryCountdown(0)
    }
  }, [hasError, executionError?.isRetryable, executionError?.retryAfter])

  // Announce state changes to screen readers
  useEffect(() => {
    if (liveRegionRef.current) {
      if (isExecuting) {
        liveRegionRef.current.textContent = `Executing ${nodeType}`
      } else if (showSuccess) {
        liveRegionRef.current.textContent = `${nodeType} executed successfully`
      } else if (hasError) {
        liveRegionRef.current.textContent = `${nodeType} execution failed` +
          (executionError ? `: ${executionError.userFriendlyMessage}` : '')
      } else {
        liveRegionRef.current.textContent = ''
      }
    }
  }, [isExecuting, showSuccess, hasError, executionError, nodeType])

  const blocked = !canExecute || isExecuting || (hasError &&
    (executionError?.isRetryable === false || retryCountdown > 0))
  const activate = () => {
    if (blocked) return
    if (hasError && onRetry) onRetry(nodeId)
    else onExecute(nodeId)
  }

  const handleClick = (event: React.MouseEvent) => {
    event.stopPropagation()
    activate()
  }

  const handleKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'Tab') return
    event.stopPropagation()
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      if (!event.repeat) activate()
    }
  }

  const getIcon = () => {
    if (isExecuting) return <Loader2 className="h-3.5 w-3.5 animate-spin" />
    if (showSuccess) {
      return <CheckCircle className="h-3.5 w-3.5 text-green-600" />
    }
    if (hasError) {
      // Show retry icon for retryable errors, alert for non-retryable
      if (executionError?.isRetryable && retryCountdown === 0) {
        return <RotateCcw className="h-3.5 w-3.5" />
      }
      return <AlertCircle className="h-3.5 w-3.5" />
    }
    return <Play className="h-3.5 w-3.5 text-green-600" />
  }

  const getAriaLabel = () => {
    if (isExecuting) return `Executing ${nodeType}...`
    if (showSuccess) {
      return `${nodeType} execution completed successfully`
    }
    if (hasError && !executionError) return `${nodeType} execution failed - press Enter or Space to retry`
    if (hasError && executionError) {
      if (executionError.isRetryable) {
        if (retryCountdown > 0) {
          return `${nodeType} execution failed - retry available in ${retryCountdown} seconds`
        }
        return `${nodeType} execution failed - press Enter or Space to retry`
      }
      return `${nodeType} execution failed - ${executionError.userFriendlyMessage}`
    }
    if (!canExecute) {
      return `Cannot execute ${nodeType} - workflow is running or node is disabled`
    }
    return `Execute ${nodeType} - press Enter or Space to activate`
  }

  const getTooltip = () => {
    if (isExecuting) return 'Executing...'
    if (showSuccess) {
      return 'Execution completed successfully'
    }
    if (hasError && executionError) {
      if (executionError.isRetryable) {
        if (retryCountdown > 0) {
          return `Execution failed - retry available in ${retryCountdown}s`
        }
        return `Execution failed - click to retry\n${executionError.userFriendlyMessage}`
      }
      return `Execution failed\n${executionError.userFriendlyMessage}`
    }
    if (hasError) return 'Execution failed - click to retry'
    if (!canExecute) {
      return 'Cannot execute - workflow is running or node is disabled'
    }
    return `Execute ${nodeType}`
  }

  const getAriaDescription = () => {
    if (isExecuting) {
      return 'Node is currently executing. Please wait for completion.'
    }
    if (hasError && executionError) {
      if (executionError.isRetryable) {
        if (retryCountdown > 0) {
          return `Previous execution failed with a ${executionError.type} error. Retry will be available in ${retryCountdown} seconds.`
        }
        return `Previous execution failed with a ${executionError.type} error. You can retry by activating this button.`
      }
      return `Previous execution failed with a ${executionError.type} error. This error is not retryable.`
    }
    if (hasError) return 'Previous execution failed. You can retry by activating this button.'
    if (!canExecute) {
      return 'Execution is currently disabled. This may be because the workflow is running or the node is disabled.'
    }
    return 'Executes this node individually for testing purposes.'
  }

  return (
    <>
      <Button
        variant="ghost"
        size="icon"
        className={cn(
          'toolbar-button h-6 w-6 relative transition-colors focus-visible:ring-1 focus-visible:ring-ring',
          isExecuting && 'executing',
          showSuccess && 'success',
          !showSuccess && !isExecuting && hasError && (executionError?.isRetryable ? 'error-retryable' : 'error'),
          blocked && 'cursor-not-allowed',
          // Default state - subtle hover
          !showSuccess && !hasError && !isExecuting && 'hover:bg-accent',
          // Success state
          showSuccess && 'hover:bg-accent',
          // Error states
          hasError && !executionError?.isRetryable && 'text-destructive hover:bg-accent',
          hasError && executionError?.isRetryable && retryCountdown === 0 && 'text-amber-600 hover:bg-accent',
          hasError && executionError?.isRetryable && retryCountdown > 0 && 'text-destructive opacity-50',
          className
        )}
        onClick={handleClick}
        onKeyDown={handleKeyDown}
        type="button"
        tabIndex={0}
        disabled={blocked}
        aria-label={getAriaLabel()}
        aria-describedby={`execute-button-desc-${nodeId}`}
        aria-pressed={isExecuting ? 'true' : 'false'}
        title={getTooltip()}
      >
        {getIcon()}
        {/* Show countdown for retryable errors */}
        {hasError && executionError?.isRetryable && retryCountdown > 0 && (
          <span className="absolute -top-1 -right-1 bg-destructive text-destructive-foreground rounded-full w-3.5 h-3.5 text-[9px] flex items-center justify-center font-medium" aria-hidden="true">
            {retryCountdown}
          </span>
        )}
      </Button>
      
      {/* Hidden description for screen readers */}
      <div
        id={`execute-button-desc-${nodeId}`}
        className="sr-only"
        aria-hidden="true"
      >
        {getAriaDescription()}
      </div>
      
      {/* Live region for state announcements */}
      <div
        ref={liveRegionRef}
        aria-live="polite"
        aria-atomic="true"
        className="sr-only"
      />
    </>
  )
}
