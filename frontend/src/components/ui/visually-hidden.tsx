import * as React from "react"
import { cn } from "@/lib/utils"

export function VisuallyHidden({ className, ...props }: React.ComponentProps<"span">) {
  return <span className={cn("sr-only", className)} {...props} />
}
