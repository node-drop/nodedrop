import { ExecutionContextManager } from '@/services/ExecutionContextManager'
import { ProgressTracker } from '@/services/ProgressTracker'
import { beforeEach, afterEach, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { SidebarProvider } from '@/components/ui/sidebar'
import { WorkflowToolbar } from '@/components/workflow/WorkflowToolbar'
import { useWorkflowStore, useWorkflowToolbarStore, useReactFlowUIStore } from '@/stores'
import { useEnvironmentStore } from '@/stores/environment'
import { useCategoriesStore } from '@/stores/categories'
import { toast as notifications } from 'sonner'
import type { Workflow } from '@/types'

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() } }))
vi.mock('@/contexts/TeamContext', () => ({ useTeam: () => ({ teams: [] }) }))
vi.mock('@/components/environment/EnvironmentSelector', () => ({ EnvironmentSelector: () => null }))
vi.mock('@/components/environment/ManualDeploymentDialog', () => ({ ManualDeploymentDialog: () => null }))
vi.mock('@/components/environment/UpdateEnvironmentDialog', () => ({ UpdateEnvironmentDialog: () => null }))

export const editor = useWorkflowStore
export const toolbar = useWorkflowToolbarStore
export const canvas = useReactFlowUIStore
export const environment = useEnvironmentStore
export const toast = notifications

export function exampleWorkflow(): Workflow {
  return {
    id: 'editor-test', name: 'Test Workflow', description: 'Example', userId: 'owner',
    nodes: [{ id: 'start', type: 'manual-trigger', name: 'Start', parameters: {}, disabled: false,
      position: { x: 100, y: 120 }, credentials: [] }],
    connections: [], active: false, tags: ['demo'],
    settings: { timezone: 'UTC', saveDataErrorExecution: 'all', saveDataSuccessExecution: 'all',
      saveManualExecutions: true, callerPolicy: 'workflowsFromSameOwner' },
    createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z'
  }
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubGlobal('matchMedia', (media: string) => ({
    matches: false, media, addEventListener: vi.fn(), removeEventListener: vi.fn()
  }))
  useCategoriesStore.setState({ categories: ['Examples'], loadCategories: vi.fn() })
  useWorkflowStore.setState({ ...useWorkflowStore.getInitialState(),
    executionManager: new ExecutionContextManager(), progressTracker: new ProgressTracker(),
    executionTimeouts: new Map(), loadPausedExecutions: vi.fn() })
  useWorkflowStore.getState().setWorkflow(exampleWorkflow())
  useWorkflowToolbarStore.setState(useWorkflowToolbarStore.getInitialState())
  useReactFlowUIStore.setState({ ...useReactFlowUIStore.getInitialState(), showRightSidebar: false })
  useEnvironmentStore.setState({ selectedEnvironment: null, summaries: [] })
})
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals() })

export function mountToolbar(onSave = vi.fn(), props = {}) {
  const view = render(<MemoryRouter><SidebarProvider>
    <WorkflowToolbar onSave={onSave} {...props} />
  </SidebarProvider></MemoryRouter>)
  return { ...view, onSave }
}

export const button = (name: string | RegExp) => screen.getByRole('button', { name })
export const item = (name: string | RegExp) => screen.getByRole('menuitem', { name })

export async function openMenu(name = 'Workflow actions') {
  fireEvent.keyDown(button(name), { key: 'ArrowDown' })
  return screen.findByRole('menu')
}

export function editTitle(title: string, key = 'Enter') {
  fireEvent.click(button(useWorkflowStore.getState().workflowTitle || 'Untitled Workflow'))
  const input = screen.getByRole('textbox', { name: 'Workflow title' })
  fireEvent.change(input, { target: { value: title } })
  fireEvent.keyDown(input, { key })
}

export async function selectFile(file?: File) {
  let picker: HTMLInputElement | undefined
  const click = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(function (this: HTMLInputElement) {
    if (this.type === 'file') picker = this
  })
  await openMenu()
  fireEvent.click(item('Import Workflow'))
  click.mockRestore()
  if (!picker) throw new Error('Missing workflow file chooser')
  fireEvent.change(picker, { target: { files: file ? [file] : [] } })
  return picker
}

export async function download() {
  await openMenu()
  fireEvent.click(item('Export Workflow'))
}

export function workflowFile(overrides = {}, name = 'example.json', version = '1.0.0') {
  const workflow = { ...exampleWorkflow(), name: 'Imported', ...overrides }
  return new File([JSON.stringify({ version, workflow, exportedAt: new Date().toISOString() })], name)
}

export function browserDownload() {
  const create = vi.fn((_blob: Blob) => 'blob:http://localhost/workflow-export')
  const revoke = vi.fn()
  vi.stubGlobal('URL', class extends URL {
    static createObjectURL = create
    static revokeObjectURL = revoke
  })
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
  return { create, revoke, click }
}
