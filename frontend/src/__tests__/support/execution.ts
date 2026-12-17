import { vi } from 'vitest'
import { executionWebSocket, type ExecutionEventData } from '@/services/ExecutionWebSocket'

let nextId = 0

// Only replace the transport. The editor store handles every event and state transition.
export function executionTransport() {
  const executionId = 'editor-run-' + ++nextId
  let receive: ((event: ExecutionEventData) => void) | undefined
  const send = (type: ExecutionEventData['type'], fields: Partial<ExecutionEventData> = {}) => {
    if (!receive) throw new Error('Editor did not subscribe')
    receive({ type, timestamp: Date.now(), executionId, ...fields })
  }
  const emit = vi.fn((_name, _payload, acknowledge) => acknowledge({ success: true, executionId }))
  vi.spyOn(executionWebSocket, 'isConnected').mockReturnValue(true)
  vi.spyOn(executionWebSocket, 'getSocket').mockReturnValue({ emit } as ReturnType<typeof executionWebSocket.getSocket>)
  vi.spyOn(executionWebSocket, 'addEventListener').mockImplementation((_id, listener) => {
    receive = listener
    return () => { receive = undefined }
  })
  const subscribe = vi.spyOn(executionWebSocket, 'subscribeToExecution').mockResolvedValue(undefined)
  vi.spyOn(executionWebSocket, 'unsubscribeFromExecution').mockResolvedValue(undefined)
  return { send, subscribe, emit, executionId }
}
