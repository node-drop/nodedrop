import { apiClient } from '@/services/api'
import { useWorkspaceStore } from '@/stores/workspace'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { MonitoringLayout } from '@/components/layouts/MonitoringLayout'
import { executionService } from '@/services/execution'
import type { ExecutionDetails } from '@/services/execution'
import { Activity, AlertCircle, CheckCircle, Clock, Filter, Loader2, Monitor, Search, TrendingUp, Database, Zap, ChevronDown, ChevronUp } from 'lucide-react'
import React, { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'
import { ExecutionMonitor } from '../components/execution/ExecutionMonitor'
import { ExecutionStatusIndicator } from '../components/execution/ExecutionStatusIndicator'
import { useExecutionMonitoring } from '../hooks/useExecutionMonitoring'

interface PerformanceSummary {
  totalExecutions: number
  avgDuration: number
  successRate: number
  avgMemory: number
}

function FailureAlerts() {
  const [settings, setSettings] = useState<{ enabled: boolean, configured: boolean }>()
  const [busy, setBusy] = useState(false)
  const path = '/executions/notifications/failures'
  useEffect(() => {
    let current = true
    apiClient.get<{ enabled: boolean, configured: boolean }>(path)
      .then(result => { if (current) setSettings(result.data) })
      .catch(() => { if (current) toast.error('Could not load email preferences') })
    return () => { current = false }
  }, [])

  if (!settings || (!settings.configured && !settings.enabled)) return null
  const toggle = async () => {
    setBusy(true)
    try {
      const result = await apiClient.put<{ enabled: boolean }>(path, { enabled: !settings.enabled })
      if (!result.data) throw new Error('Could not save your preference')
      setSettings({ ...settings, enabled: result.data.enabled })
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not save your preference')
    } finally { setBusy(false) }
  }
  return <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
    <div>
      <h3 className="text-sm font-medium">Workflow failure emails</h3>
      <p className="text-xs text-muted-foreground">For workflows you own in this workspace. At most one email every 15 minutes.</p>
    </div>
    <Button size="sm" variant="outline" aria-pressed={settings.enabled} disabled={busy} onClick={toggle}>
      {settings.enabled ? 'Disable failure emails' : 'Enable failure emails'}
    </Button>
  </div>
}

export const ExecutionsPage: React.FC = () => {
  const navigate = useNavigate()
  const workspaceId = useWorkspaceStore(state => state.currentWorkspaceId)
  const [selectedExecutionId, setSelectedExecutionId] = useState<string | null>(null)
  const [showMonitor, setShowMonitor] = useState(false)
  const [showSummary, setShowSummary] = useState(true)
  const { isConnected } = useExecutionMonitoring()
  const [executions, setExecutions] = useState<ExecutionDetails[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [searchQuery, setSearchQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState<string>('')
  const [currentPage, setCurrentPage] = useState(1)
  const [summary, setSummary] = useState<PerformanceSummary | null>(null)
  const pageLimit = 10
  const request = useRef(0)
  const [pendingAction, setPendingAction] = useState<string | null>(null)

  useEffect(() => {
    void loadExecutions()
    return () => { request.current++ }
  }, [currentPage, statusFilter])

  useEffect(() => {
    if (!executions.some(run => ['queued', 'running'].includes(run.status))) return
    const poll = setInterval(() => { if (!document.hidden) void loadExecutions(true) }, 3000)
    return () => clearInterval(poll)
  }, [currentPage, statusFilter, executions])

  const loadExecutions = async (background = false) => {
    const sequence = ++request.current
    try {
      if (!background) setIsLoading(true)
      const result = await executionService.listExecutions({
        page: currentPage,
        limit: pageLimit,
        status: statusFilter || undefined,
      })

      if (sequence !== request.current) return
      // Enhance executions with workflow names
      const enhancedExecutions = result.map(execution => {
        // Get workflow name from multiple possible sources
        const workflowName =
          (execution as any).workflow?.name ||  // From workflow object (primary)
          execution.workflowSnapshot?.settings?.name ||  // From snapshot
          (execution as any).triggerData?.workflowName ||  // From trigger data
          `Workflow ${execution.workflowId.slice(0, 8)}...`  // Fallback

        return {
          ...execution,
          status: execution.status.toLowerCase() as ExecutionDetails["status"],
          workflowName
        }
      })

      setExecutions(enhancedExecutions as any)

      // Calculate summary from executions
      calculateSummary(enhancedExecutions)
    } catch (error: any) {
      if (sequence === request.current && !background) toast.error(error.message || 'Failed to load executions')
    } finally {
      if (sequence === request.current) setIsLoading(false)
    }
  }

  const calculateSummary = (executionList: ExecutionDetails[]) => {
    if (executionList.length === 0) {
      setSummary(null)
      return
    }

    const totalExecutions = executionList.length

    // Calculate average duration
    const durations = executionList
      .filter(e => e.finishedAt)
      .map(e => new Date(e.finishedAt!).getTime() - new Date(e.startedAt).getTime())
    const avgDuration = durations.length > 0
      ? durations.reduce((sum, d) => sum + d, 0) / durations.length
      : 0

    // Calculate success rate
    const successCount = executionList.filter(e =>
      e.status.toLowerCase() === 'success'
    ).length
    const successRate = (successCount / totalExecutions) * 100

    // Average memory (not tracked yet, so 0)
    const avgMemory = 0

    setSummary({
      totalExecutions,
      avgDuration,
      successRate,
      avgMemory,
    })
  }

  const getStatusIcon = (status: string) => {
    switch (status) {
      case 'success':
        return <CheckCircle className="w-4 h-4 text-green-500" />
      case 'error':
        return <AlertCircle className="w-4 h-4 text-red-500" />
      case 'running':
        return <Clock className="w-4 h-4 text-blue-500 animate-pulse" />
      case 'cancelled':
        return <AlertCircle className="w-4 h-4 text-gray-500" />
      case 'paused':
        return <Clock className="w-4 h-4 text-yellow-500" />
      default:
        return <Clock className="w-4 h-4 text-gray-500" />
    }
  }

  const getStatusBadge = (status: string) => {
    const baseClasses = 'px-2 py-1 text-xs font-medium rounded-full'
    switch (status) {
      case 'success':
        return `${baseClasses} bg-green-100 dark:bg-green-950 text-green-800 dark:text-green-300`
      case 'error':
        return `${baseClasses} bg-red-100 dark:bg-red-950 text-red-800 dark:text-red-300`
      case 'running':
        return `${baseClasses} bg-blue-100 dark:bg-blue-950 text-blue-800 dark:text-blue-300`
      case 'cancelled':
        return `${baseClasses} bg-muted text-muted-foreground`
      case 'paused':
        return `${baseClasses} bg-yellow-100 dark:bg-yellow-950 text-yellow-800 dark:text-yellow-300`
      default:
        return `${baseClasses} bg-muted text-muted-foreground`
    }
  }

  const formatDuration = (startedAt: string, finishedAt?: string) => {
    const start = new Date(startedAt).getTime()
    const end = finishedAt ? new Date(finishedAt).getTime() : Date.now()
    const duration = (end - start) / 1000

    if (duration < 60) {
      return `${duration.toFixed(1)}s`
    } else if (duration < 3600) {
      return `${(duration / 60).toFixed(1)}m`
    } else {
      return `${(duration / 3600).toFixed(1)}h`
    }
  }

  const formatBytes = (bytes?: number) => {
    if (!bytes) return 'N/A'
    const mb = bytes / (1024 * 1024)
    if (mb < 1024) {
      return `${mb.toFixed(1)} MB`
    }
    return `${(mb / 1024).toFixed(1)} GB`
  }

  const formatDurationMs = (ms: number) => {
    const seconds = ms / 1000
    if (seconds < 60) {
      return `${seconds.toFixed(1)}s`
    } else if (seconds < 3600) {
      return `${(seconds / 60).toFixed(1)}m`
    } else {
      return `${(seconds / 3600).toFixed(1)}h`
    }
  }

  const handleViewExecution = (executionId: string, workflowId: string) => {
    if (!workflowId) {
      toast.error('Workflow ID not found for this execution')
      return
    }
    navigate(`/workflows/${workflowId}/executions/${executionId}`)
  }

  const handleControl = async (id: string, action: 'cancel' | 'retry') => {
    if (pendingAction) return
    if (action === 'retry' && !window.confirm(
      'Run the saved version again from the beginning? External actions may be repeated.'
    )) return
    setPendingAction(id)
    try {
      if (action === 'retry') {
        const run = await executionService.retryExecution(id)
        setSelectedExecutionId(run.executionId)
        toast.success('Retry accepted')
      } else {
        await executionService.cancelExecution(id)
        toast.success('Execution cancelled')
      }
      await loadExecutions(true)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Execution update failed')
    } finally {
      setPendingAction(null)
    }
  }

  const filteredExecutions = executions.filter((execution) => {
    if (searchQuery) {
      const query = searchQuery.toLowerCase()
      const workflowName = (execution as any).workflowName || ''
      return (
        execution.id.toLowerCase().includes(query) ||
        execution.workflowId.toLowerCase().includes(query) ||
        workflowName.toLowerCase().includes(query)
      )
    }
    return true
  })

  return (
    <MonitoringLayout
      title="Executions"
      subtitle="Monitor and analyze workflow execution history and performance"
    >
      {workspaceId && <FailureAlerts key={workspaceId} />}
      {/* Summary Cards (Collapsible) */}
      {summary && (
        <div className="mb-6">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-medium text-muted-foreground">Performance Summary</h3>
            <button
              onClick={() => setShowSummary(!showSummary)}
              className="text-sm text-muted-foreground hover:text-foreground flex items-center gap-1"
            >
              {showSummary ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
              {showSummary ? 'Hide' : 'Show'}
            </button>
          </div>

          {showSummary && (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-card rounded-lg border border-border p-4">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-sm text-muted-foreground">Total Executions</p>
                    <p className="text-2xl font-bold text-card-foreground">{summary.totalExecutions}</p>
                  </div>
                  <Activity className="w-8 h-8 text-blue-500" />
                </div>
              </div>

              <div className="bg-card rounded-lg border border-border p-4">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-sm text-muted-foreground">Avg Duration</p>
                    <p className="text-2xl font-bold text-card-foreground">{formatDurationMs(summary.avgDuration)}</p>
                  </div>
                  <Clock className="w-8 h-8 text-purple-500" />
                </div>
              </div>

              <div className="bg-card rounded-lg border border-border p-4">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-sm text-muted-foreground">Success Rate</p>
                    <p className="text-2xl font-bold text-card-foreground">{summary.successRate.toFixed(1)}%</p>
                  </div>
                  <TrendingUp className="w-8 h-8 text-green-500" />
                </div>
              </div>

              <div className="bg-card rounded-lg border border-border p-4">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-sm text-muted-foreground">Avg Memory</p>
                    <p className="text-2xl font-bold text-card-foreground">{formatBytes(summary.avgMemory)}</p>
                  </div>
                  <Database className="w-8 h-8 text-orange-500" />
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Connection Status and Monitor Toggle */}
      <div className="flex flex-wrap justify-between items-center gap-3 mb-6">
        <div className="flex items-center space-x-2">
          <div className={`w-2 h-2 rounded-full ${isConnected ? 'bg-green-500' : 'bg-red-500'}`} />
          <span className="text-sm text-muted-foreground">
            Real-time monitoring {isConnected ? 'connected' : 'disconnected'}
          </span>
        </div>
        <button
          onClick={() => setShowMonitor(!showMonitor)}
          className={`flex items-center space-x-2 px-4 py-2 rounded-lg transition-colors ${showMonitor
              ? 'bg-primary text-primary-foreground'
              : 'bg-secondary text-secondary-foreground hover:bg-secondary/80'
            }`}
        >
          <Monitor className="w-4 h-4" />
          <span>{showMonitor ? 'Hide Monitor' : 'Show Monitor'}</span>
        </button>
      </div>

      {/* Search and Filters */}
      <div className="flex flex-col sm:flex-row gap-4 mb-6">
        <div className="flex-1 relative">
          <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 text-muted-foreground w-4 h-4" />
          <Input
            type="text"
            placeholder="Search executions by ID, workflow name, or workflow ID..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="pl-10"
          />
        </div>
        <div className="flex items-center space-x-2">
          <Filter className="w-4 h-4 text-muted-foreground" />
          <select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value)
              setCurrentPage(1)
            }}
            className="px-4 py-2 border border-input bg-background rounded-lg focus:ring-2 focus:ring-ring focus:border-input"
          >
            <option value="">All Status</option>
            <option value="success">Success</option>
            <option value="error">Error</option>
            <option value="queued">Queued</option>
            <option value="running">Running</option>
            <option value="timeout">Timeout</option>
            <option value="cancelled">Cancelled</option>
            <option value="paused">Paused</option>
          </select>
        </div>
      </div>

      {/* Real-time Monitor */}
      {showMonitor && (
        <div className="mb-6">
          <ExecutionMonitor executionId={selectedExecutionId} className="w-full" />
        </div>
      )}

      {/* Loading State */}
      {isLoading ? (
        <div className="flex items-center justify-center py-12">
          <Loader2 className="w-8 h-8 animate-spin text-primary" />
          <span className="ml-3 text-muted-foreground">Loading executions...</span>
        </div>
      ) : filteredExecutions.length === 0 ? (
        <div className="text-center py-12 bg-card rounded-lg border border-border">
          <Activity className="w-16 h-16 text-muted-foreground mx-auto mb-4" />
          <h3 className="text-lg font-medium text-card-foreground mb-2">No executions found</h3>
          <p className="text-muted-foreground">
            {searchQuery || statusFilter
              ? 'Try adjusting your search or filters'
              : 'Run a workflow to see execution history'}
          </p>
        </div>
      ) : (
        <>
          {/* Executions Table */}
          <div className="bg-card shadow-sm rounded-lg border border-border overflow-hidden">
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-border">
                <thead className="bg-muted/50">
                  <tr>
                    <th className="px-3 py-3 text-left text-xs font-medium text-muted-foreground uppercase tracking-wider">
                      Status
                    </th>
                    <th className="px-3 py-3 text-left text-xs font-medium text-muted-foreground uppercase tracking-wider">
                      Workflow
                    </th>
                    <th className="px-3 py-3 text-left text-xs font-medium text-muted-foreground uppercase tracking-wider">
                      Started
                    </th>
                    <th className="px-3 py-3 text-left text-xs font-medium text-muted-foreground uppercase tracking-wider">
                      Duration
                    </th>
                    <th className="px-3 py-3 text-left text-xs font-medium text-muted-foreground uppercase tracking-wider">
                      Nodes
                    </th>
                    {/* Resources column hidden until backend tracking is implemented
                    <th className="px-3 py-3 text-left text-xs font-medium text-muted-foreground uppercase tracking-wider">
                      Resources
                    </th>
                    */}
                    <th className="px-3 py-3 text-left text-xs font-medium text-muted-foreground uppercase tracking-wider">
                      Performance
                    </th>
                    <th className="px-3 py-3 text-left text-xs font-medium text-muted-foreground uppercase tracking-wider">
                      Actions
                    </th>
                  </tr>
                </thead>
                <tbody className="bg-card divide-y divide-border">
                  {filteredExecutions.map((execution) => {
                    // Get node execution data
                    const nodeExecs = execution.nodeExecutions || []

                    // Get total node count from workflow snapshot or trigger data
                    const workflowSnapshot = execution.workflowSnapshot as any
                    const triggerData = (execution as any).triggerData || {}

                    // Priority: workflowSnapshot.nodes.length > triggerData.nodeCount > nodeExecs.length
                    const totalNodesInWorkflow = workflowSnapshot?.nodes?.length || triggerData.nodeCount || 0
                    const executedNodesCount = nodeExecs.length

                    // Use workflow total if available, otherwise fall back to executed count
                    const totalNodes = totalNodesInWorkflow > 0 ? totalNodesInWorkflow : executedNodesCount

                    const completedNodes = nodeExecs.filter(n => {
                      const status = (n.status as string).toLowerCase()
                      return status === 'success' || status === 'completed'
                    }).length
                    const failedNodes = nodeExecs.filter(n => {
                      const status = (n.status as string).toLowerCase()
                      return status === 'error' || status === 'failed'
                    }).length

                    // Calculate durations
                    const duration = execution.finishedAt
                      ? new Date(execution.finishedAt).getTime() - new Date(execution.startedAt).getTime()
                      : Date.now() - new Date(execution.startedAt).getTime()

                    // Calculate average node duration
                    const nodeDurations = nodeExecs
                      .filter(n => n.startedAt && n.finishedAt)
                      .map(n => new Date(n.finishedAt!).getTime() - new Date(n.startedAt!).getTime())
                    const avgNodeDuration = nodeDurations.length > 0
                      ? nodeDurations.reduce((a, b) => a + b, 0) / nodeDurations.length
                      : 0

                    // Calculate performance score
                    const durationMinutes = duration / 1000 / 60
                    const durationScore = Math.max(0, 100 - durationMinutes)

                    // Calculate node success rate based on executed nodes vs total nodes
                    let nodeSuccessRate: number
                    if (executedNodesCount > 0 && totalNodes > 0) {
                      // We have node execution data - use completed/total
                      nodeSuccessRate = (completedNodes / totalNodes) * 100
                    } else if (totalNodes > 0) {
                      // We only have node count, use execution status as proxy
                      const statusLower = execution.status.toLowerCase()
                      nodeSuccessRate = statusLower === 'success' ? 100 : statusLower === 'error' ? 0 : 50
                    } else {
                      // No node data at all, use execution status
                      const statusLower = execution.status.toLowerCase()
                      nodeSuccessRate = statusLower === 'success' ? 100 : statusLower === 'error' ? 0 : 50
                    }

                    const performanceScore = Math.round((durationScore + nodeSuccessRate) / 2)
                    const scoreColor = performanceScore >= 80 ? 'text-green-500' : performanceScore >= 60 ? 'text-yellow-500' : 'text-red-500'

                    return (
                      <tr
                        key={execution.id}
                        className={`hover:bg-accent cursor-pointer ${selectedExecutionId === execution.id ? 'bg-accent border-l-4 border-primary' : ''
                          }`}
                        onClick={() => setSelectedExecutionId(execution.id)}
                      >
                        <td className="px-3 py-4 whitespace-nowrap">
                          {isConnected && execution.status === 'running' ? (
                            <ExecutionStatusIndicator
                              executionId={execution.id}
                              showProgress={true}
                              showNodeCount={true}
                            />
                          ) : (
                            <div className="flex items-center space-x-2">
                              {getStatusIcon(execution.status)}
                              <span className={getStatusBadge(execution.status)}>
                                {execution.status}
                              </span>
                            </div>
                          )}
                        </td>
                        <td className="min-w-40 max-w-60 break-all px-3 py-4">
                          <div className="text-sm font-medium text-card-foreground">
                            {(execution as any).workflowName}
                          </div>
                          <div className="text-xs text-muted-foreground">
                            Workflow ID: {execution.workflowId}
                          </div>
                          <div className="text-xs text-muted-foreground">
                            Execution ID: {execution.id.slice(0, 8)}...
                          </div>
                        </td>
                        <td className="min-w-28 px-3 py-4 text-sm text-muted-foreground">
                          {new Date(execution.startedAt).toLocaleString()}
                        </td>
                        <td className="px-3 py-4 whitespace-nowrap">
                          <div className="flex items-center space-x-2">
                            <Clock className="w-4 h-4 text-muted-foreground" />
                            <span className="text-sm text-card-foreground">
                              {formatDuration(execution.startedAt, execution.finishedAt)}
                            </span>
                          </div>
                          {avgNodeDuration > 0 && (
                            <div className="text-xs text-muted-foreground mt-1">
                              Avg: {formatDurationMs(avgNodeDuration)}
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-4 whitespace-nowrap">
                          {totalNodes > 0 ? (
                            <>
                              {executedNodesCount > 0 ? (
                                // We have detailed node execution data
                                <>
                                  <div className="text-sm text-card-foreground">
                                    {executedNodesCount}/{totalNodes}
                                  </div>
                                  {completedNodes > 0 && completedNodes < executedNodesCount && (
                                    <div className="text-xs text-muted-foreground mt-1">
                                      {completedNodes} completed
                                    </div>
                                  )}
                                  {failedNodes > 0 && (
                                    <div className="text-xs text-red-500 mt-1">
                                      {failedNodes} failed
                                    </div>
                                  )}
                                </>
                              ) : (
                                // We only have node count from workflow/trigger data
                                // No execution data yet
                                <>
                                  <div className="text-sm text-card-foreground">
                                    0/{totalNodes}
                                  </div>
                                  <div className="text-xs text-muted-foreground mt-1">
                                    {execution.status.toLowerCase() === 'success' ? (
                                      <span className="text-green-600">Completed</span>
                                    ) : execution.status.toLowerCase() === 'error' ? (
                                      <span className="text-red-600">Failed</span>
                                    ) : execution.status.toLowerCase() === 'running' ? (
                                      <span className="text-blue-600">Running</span>
                                    ) : (
                                      <span>{execution.status}</span>
                                    )}
                                  </div>
                                </>
                              )}
                            </>
                          ) : (
                            <div className="text-xs text-muted-foreground">
                              No data
                            </div>
                          )}
                        </td>
                        {/* Resources column hidden until backend tracking is implemented
                        <td className="px-3 py-4 whitespace-nowrap">
                          {memoryUsage ? (
                            <>
                              <div className="flex items-center space-x-2 text-sm">
                                <Database className="w-4 h-4 text-muted-foreground" />
                                <span className="text-card-foreground">{formatBytes(memoryUsage)}</span>
                              </div>
                              {cpuUsage && (
                                <div className="flex items-center space-x-2 text-xs text-muted-foreground mt-1">
                                  <Cpu className="w-3 h-3" />
                                  <span>{cpuUsage}%</span>
                                </div>
                              )}
                            </>
                          ) : (
                            <div className="text-xs text-muted-foreground">
                              N/A
                            </div>
                          )}
                        </td>
                        */}
                        <td className="px-3 py-4 whitespace-nowrap">
                          <div className="flex items-center space-x-2">
                            <Zap className={`w-4 h-4 ${scoreColor}`} />
                            <span className={`text-sm font-medium ${scoreColor}`}>
                              {performanceScore}
                            </span>
                          </div>
                        </td>
                        <td className="px-3 py-4 whitespace-nowrap text-sm font-medium">
                          <div className="flex items-center space-x-2">
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={(e) => {
                                e.stopPropagation()
                                handleViewExecution(execution.id, execution.workflowId)
                              }}
                            >
                              View Details
                            </Button>
                            {['queued', 'running'].includes(execution.status) && (
                              <Button
                                variant="ghost"
                                size="sm"
                                disabled={pendingAction !== null}
                                onClick={(event) => {
                                  event.stopPropagation()
                                  void handleControl(execution.id, 'cancel')
                                }}
                              >
                                Cancel
                              </Button>
                            )}
                            {['error', 'cancelled'].includes(execution.status) && execution.workflowSnapshot && (
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={(e) => {
                                  e.stopPropagation()
                                  void handleControl(execution.id, 'retry')
                                }}
                                disabled={pendingAction !== null}
                                className="text-green-600 hover:text-green-900"
                              >
                                Retry
                              </Button>
                            )}
                            {execution.status === 'running' && (
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={(e) => {
                                  e.stopPropagation()
                                  setSelectedExecutionId(execution.id)
                                  setShowMonitor(true)
                                }}
                                className="text-blue-600 hover:text-blue-900"
                              >
                                Monitor
                              </Button>
                            )}
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Pagination */}
          <div className="flex flex-wrap items-center justify-between gap-3 mt-6">
            <div className="text-sm text-muted-foreground">
              Showing {filteredExecutions.length} execution{filteredExecutions.length !== 1 ? 's' : ''}
            </div>
            <div className="flex space-x-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                disabled={currentPage === 1 || isLoading}
              >
                Previous
              </Button>
              <span className="px-4 py-2 text-sm text-foreground">Page {currentPage}</span>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setCurrentPage((p) => p + 1)}
                disabled={executions.length < pageLimit || isLoading}
              >
                Next
              </Button>
            </div>
          </div>
        </>
      )}
    </MonitoringLayout>
  )
}
