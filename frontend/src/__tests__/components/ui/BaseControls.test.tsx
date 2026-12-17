import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"

describe("Base UI controls", () => {
  it("shows a saved label before opening and returns the option ID on selection", async () => {
    const user = userEvent.setup()
    const change = vi.fn()
    render(
      <Select defaultValue="ws-1" onValueChange={change}>
        <SelectTrigger><SelectValue placeholder="Choose workspace" /></SelectTrigger>
        <SelectContent>
          <SelectItem value="ws-1">Marketing</SelectItem>
          <SelectItem value="ws-2">Sales</SelectItem>
        </SelectContent>
      </Select>
    )
    const trigger = screen.getByRole("combobox")
    expect(trigger).toHaveTextContent("Marketing")
    await user.click(trigger)
    await user.click(await screen.findByRole("option", { name: "Sales" }))
    expect(change).toHaveBeenCalledWith("ws-2")
    expect(trigger).toHaveTextContent("Sales")
  })

  it("composes one button and restores focus after dismissing a dialog", async () => {
    const user = userEvent.setup()
    render(
      <Dialog>
        <DialogTrigger render={<Button>Open workflow</Button>} />
        <DialogContent><DialogTitle>Workflow settings</DialogTitle></DialogContent>
      </Dialog>
    )
    const button = screen.getByRole("button", { name: "Open workflow" })
    expect(button.querySelector("button")).toBeNull()
    await user.tab()
    await user.keyboard("{Enter}")
    expect(await screen.findByRole("dialog")).toHaveAccessibleName("Workflow settings")
    await user.keyboard("{Escape}")
    await waitFor(() => expect(button).toHaveFocus())
  })

  it("opens a menu with a standalone heading and invokes a keyboard action once", async () => {
    const user = userEvent.setup()
    const action = vi.fn()
    render(
      <DropdownMenu>
        <DropdownMenuTrigger render={<Button>Options</Button>} />
        <DropdownMenuContent>
          <DropdownMenuLabel>Workspace actions</DropdownMenuLabel>
          <DropdownMenuItem onClick={action}>Manage</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    )
    await user.tab()
    await user.keyboard("{ArrowDown}")
    const item = await screen.findByRole("menuitem", { name: "Manage" })
    await waitFor(() => expect(item).toHaveFocus())
    await user.keyboard("{Enter}")
    expect(action).toHaveBeenCalledTimes(1)
  })
})
