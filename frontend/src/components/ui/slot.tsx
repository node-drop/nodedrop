import { useRender } from "@base-ui/react/use-render"
import * as React from "react"

// Form fields and the custom sidebar supply their own control. Merge the
// field's accessibility attributes and ref without adding another element.
export function Slot({ children, ref, ...props }: React.ComponentPropsWithRef<"span">) {
  return useRender({
    render: React.Children.only(children) as React.ReactElement,
    props,
    ref,
  })
}
