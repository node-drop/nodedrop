import { action, showNode } from '../support/node'
import { afterEach, describe, it, expect, vi } from 'vitest'
import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { NodeExecutionStatus } from '@/types'

describe('Node execution error handling', () => {
  afterEach(() => vi.useRealTimers())

  it.each(['Network error', 'Connection timed out', 'Server unavailable'])('offers retry for %s', async message => {
    const { execute } = showNode()
    execute.mockRejectedValueOnce(new Error(message))
    fireEvent.click(action())
    await waitFor(() => expect(action()).toHaveAccessibleName(/failed.*retry/))
    expect(action()).toBeEnabled()
    fireEvent.click(action())
    await waitFor(() => expect(execute).toHaveBeenCalledTimes(2))
    expect(action()).not.toHaveAccessibleName(/failed/)
  })

  it.each([401, 403, 404])('prevents retry for HTTP %i', async statusCode => {
    const { execute } = showNode()
    execute.mockRejectedValueOnce({ httpErrorType: 'HTTP_ERROR', statusCode })
    fireEvent.click(action())
    await waitFor(() => expect(action()).toHaveAccessibleDescription(/not retryable/))
    expect(action()).toBeDisabled()
    fireEvent.click(action())
    expect(execute).toHaveBeenCalledOnce()
  })

  it('waits out a rate limit and allows a later retry', async () => {
    vi.useFakeTimers()
    const { execute } = showNode()
    execute.mockRejectedValueOnce({ httpErrorType: 'HTTP_ERROR', statusCode: 429, retryAfter: 2000 })
    await act(async () => { fireEvent.click(action()) })
    expect(action()).toBeDisabled()
    expect(action()).toHaveAccessibleName(/2 seconds/)
    act(() => vi.advanceTimersByTime(2000))
    expect(action()).toBeEnabled()
    await act(async () => { fireEvent.click(action()) })
    expect(execute).toHaveBeenCalledTimes(2)
  })

  it('logs the failure category without sending raw provider data', async () => {
    const error = vi.fn()
    vi.stubGlobal('logService', { error })
    const { execute } = showNode()
    execute.mockRejectedValueOnce(new Error('Network failed - private payload'))
    fireEvent.click(action())
    await waitFor(() => expect(error).toHaveBeenCalledWith('node_execution_error', expect.objectContaining({
      nodeId: 'start', nodeType: 'http-request', errorType: 'network', isRetryable: true
    })))
    expect(JSON.stringify(error.mock.calls)).not.toContain('private payload')
  })

  it('announces errors from the execution feed using recovery instructions', () => {
    const { status } = showNode()
    status(NodeExecutionStatus.FAILED, 'validation error')
    expect(screen.getByText(/execution failed.*check your configuration/i)).toHaveAttribute('aria-live', 'polite')
    expect(action()).toHaveAccessibleDescription(/validation error/)
  })

  it('updates the recovery choice after consecutive failures', async () => {
    const { execute } = showNode()
    execute.mockRejectedValueOnce(new Error('network error')).mockRejectedValueOnce(new Error('validation error'))
    fireEvent.click(action())
    await waitFor(() => expect(action()).toHaveAccessibleName(/retry/))
    fireEvent.click(action())
    await waitFor(() => expect(action()).toHaveAccessibleDescription(/not retryable/))
    expect(execute).toHaveBeenCalledTimes(2)
  })
})
