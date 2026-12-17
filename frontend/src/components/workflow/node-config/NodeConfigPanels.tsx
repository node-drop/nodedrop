import { Button } from '@/components/ui/button'
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from '@/components/ui/resizable'
import { useState, type ComponentProps } from 'react'
import { InputsColumn } from './InputsColumn'
import { MiddleColumn } from './MiddleColumn'
import { OutputColumn } from './OutputColumn'

const sections = ['Inputs', 'Config', 'Output'] as const
type Section = typeof sections[number]

export function NodeConfigPanels(props: ComponentProps<typeof MiddleColumn>) {
  const [section, setSection] = useState<Section>('Config')
  // Keep the same form mounted across panel switches and viewport changes.
  const panelClass = (name: Section) => name === section
    ? '@max-[960px]/panels:flex-1!'
    : '@max-[960px]/panels:hidden!'

  return (
    <div className="@container/panels flex h-full min-h-0 min-w-0 flex-1 flex-col">
      <div role="group" aria-label="Node panels" className="flex shrink-0 gap-1 border-b p-2 pr-14 @min-[960px]/panels:hidden">
        {sections.map(name => (
          <Button
            key={name}
            type="button"
            size="sm"
            variant={section === name ? 'secondary' : 'ghost'}
            aria-pressed={section === name}
            className="min-w-0 flex-1 px-1"
            onClick={() => setSection(name)}
          >
            {name}
          </Button>
        ))}
      </div>
      <ResizablePanelGroup direction="horizontal" className="min-h-0 flex-1">
        <ResizablePanel defaultSize={25} minSize={21} className={panelClass('Inputs')}>
          <InputsColumn node={props.node} readOnly={props.readOnly} />
        </ResizablePanel>
        <ResizableHandle withHandle className="@max-[960px]/panels:hidden!" />
        <ResizablePanel defaultSize={42} minSize={35} className={panelClass('Config')}>
          <MiddleColumn {...props} />
        </ResizablePanel>
        <ResizableHandle withHandle className="@max-[960px]/panels:hidden!" />
        <ResizablePanel defaultSize={33} minSize={27} className={panelClass('Output')}>
          <OutputColumn node={props.node} readOnly={props.readOnly} />
        </ResizablePanel>
      </ResizablePanelGroup>
    </div>
  )
}
