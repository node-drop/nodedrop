"use client"
import { cloudRouting, editionConfig } from "@/config/edition"
import {
  Avatar,
  AvatarFallback,
  AvatarImage,
} from "@/components/ui/avatar"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@/components/ui/sidebar"
import { useAuthStore, useSystemStore, useWorkspaceStore } from "@/stores"
import {
  Activity,
  BadgeCheck,
  Bell,
  Building2,
  ChevronsUpDown,
  CreditCard,
  Database,
  Download,
  LogOut,
  RefreshCw,
  Settings,
  Users,
  Webhook,
} from "lucide-react"
import { useNavigate } from "react-router"
import { useEffect, useState } from "react"
import { toast } from "sonner"
import { WorkspaceSettingsModal, ManageMembersDialog, InviteMemberModal } from "@/components/workspace"

export function NavUser({
  user,
}: {
  user: {
    name: string
    email: string
    avatar?: string
  }
}) {
  const { isMobile } = useSidebar()
  const { logout } = useAuthStore()
  const { systemInfo, loadSystemInfo, checkForUpdates, installUpdate, isCheckingUpdate, isUpdating } = useSystemStore()
  const { currentWorkspace } = useWorkspaceStore()
  const navigate = useNavigate()
  const [showUpdateOption, setShowUpdateOption] = useState(false)
  
  // Workspace modals state
  const [showWorkspaceSettings, setShowWorkspaceSettings] = useState(false)
  const [showManageMembers, setShowManageMembers] = useState(false)
  const [showInviteMember, setShowInviteMember] = useState(false)

  useEffect(() => {
    loadSystemInfo()
  }, [loadSystemInfo])

  useEffect(() => {
    setShowUpdateOption(systemInfo?.isDocker || false)
  }, [systemInfo])

  const handleCheckForUpdates = async () => {
    try {
      const updateInfo = await checkForUpdates()
      if (updateInfo?.updateAvailable) {
        toast.info('Update Available', {
          description: updateInfo?.message || 'A new version is available',
          action: {
            label: 'Update Now',
            onClick: handleInstallUpdate,
          },
        })
      } else {
        toast.success('Up to Date', {
          description: updateInfo?.message || 'You are running the latest version',
        })
      }
    } catch {
      toast.error('Failed to check for updates')
    }
  }

  const handleInstallUpdate = async () => {
    try {
      const currentVersion = systemInfo?.version;
      const result = await installUpdate();
      
      toast.success('Update Started', {
        description: result.message || 'The application will restart in a few moments',
        duration: 60000, // Show for 60 seconds
      });

      // Poll for update completion
      let pollCount = 0;
      const maxPolls = 60; // Poll for up to 60 seconds
      
      const pollInterval = setInterval(async () => {
        pollCount++;
        
        try {
          // Try to reach the health endpoint
          const response = await fetch('/api/system/health');
          
          if (response.ok) {
            const data = await response.json();
            
            // Check if version changed (update completed)
            if (data.version !== currentVersion) {
              clearInterval(pollInterval);
              
              toast.success('Update Complete!', {
                description: `Updated to version ${data.version}. Reloading...`,
                duration: 3000,
              });
              
              // Reload the page after 2 seconds
              setTimeout(() => {
                window.location.reload();
              }, 2000);
            }
          }
        } catch {
          // Server is down (expected during update)
          console.log('[Update] Server unreachable, waiting...');
        }
        
        // Stop polling after max attempts
        if (pollCount >= maxPolls) {
          clearInterval(pollInterval);
          toast.info('Update Taking Longer Than Expected', {
            description: 'Please refresh the page manually in a moment',
            action: {
              label: 'Refresh Now',
              onClick: () => window.location.reload(),
            },
          });
        }
      }, 2000); // Poll every 2 seconds
      
    } catch (error: any) {
      toast.error('Update Failed', {
        description: error.message || 'Failed to install update',
      })
    }
  }
  
  // Get user initials for fallback
  const getInitials = (name: string) => {
    return name
      .split(' ')
      .map(word => word[0])
      .join('')
      .toUpperCase()
      .slice(0, 2)
  }
  
  const handleLogout = async () => {
    try {
      await logout()
      navigate('/login')
    } catch (error) {
      console.error('Logout failed:', error)
    }
  }
  
  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger render={<SidebarMenuButton
              size="lg"
              className="data-open:bg-sidebar-accent data-open:text-sidebar-accent-foreground md:h-8 md:p-0"
            >
              <Avatar className="h-8 w-8 rounded-lg">
                <AvatarImage src={user.avatar} alt={user.name} />
                <AvatarFallback className="rounded-lg">
                  {getInitials(user.name)}
                </AvatarFallback>
              </Avatar>
              <div className="grid flex-1 text-left text-sm leading-tight">
                <span className="truncate font-medium">{user.name}</span>
                <span className="truncate text-xs">{user.email}</span>
              </div>
              <ChevronsUpDown className="ml-auto size-4" />
            </SidebarMenuButton>} />
          <DropdownMenuContent
            className="w-(--anchor-width) min-w-56 rounded-lg"
            side={isMobile ? "bottom" : "right"}
            align="end"
            sideOffset={4}
          >
            <DropdownMenuLabel className="p-0 font-normal">
              <div className="flex items-center gap-2 px-1 py-1.5 text-left text-sm">
                <Avatar className="h-8 w-8 rounded-lg">
                  <AvatarImage src={user.avatar} alt={user.name} />
                  <AvatarFallback className="rounded-lg">
                    {getInitials(user.name)}
                  </AvatarFallback>
                </Avatar>
                <div className="grid flex-1 text-left text-sm leading-tight">
                  <span className="truncate font-medium">{user.name}</span>
                  <span className="truncate text-xs">{user.email}</span>
                </div>
              </div>
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuItem onClick={() => navigate('/automations')}>
                <Activity />
                Automations
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => navigate('/executions')}>
                <Activity />
                Executions
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => navigate('/webhook-requests')}>
                <Webhook />
                Webhook Requests
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => navigate('/custom-nodes')}>
                <Database />
                Custom Nodes
              </DropdownMenuItem>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuItem onClick={() => navigate('/profile')}>
                <BadgeCheck />
                Account
              </DropdownMenuItem>
              <DropdownMenuItem>
                <Bell />
                Notifications
              </DropdownMenuItem>
            </DropdownMenuGroup>
            {/* Workspace section - only show in cloud edition with multi-workspace enabled */}
            {editionConfig.isFeatureEnabled('multiWorkspace') && currentWorkspace && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuLabel className="text-xs text-muted-foreground flex items-center gap-2">
                  <Building2 className="h-3 w-3" />
                  {currentWorkspace.name}
                </DropdownMenuLabel>
                <DropdownMenuGroup>
                  {cloudRouting()?.slug && currentWorkspace.userRole === 'OWNER' && (
                    <DropdownMenuItem onClick={() => navigate('/billing')}>
                      <CreditCard />
                      Billing
                    </DropdownMenuItem>
                  )}
                  <DropdownMenuItem onClick={() => setShowManageMembers(true)}>
                    <Users />
                    Manage Members
                  </DropdownMenuItem>
                  {(currentWorkspace.userRole === "OWNER" || currentWorkspace.userRole === "ADMIN") && (
                    <DropdownMenuItem onClick={() => setShowWorkspaceSettings(true)}>
                      <Settings />
                      Workspace Settings
                    </DropdownMenuItem>
                  )}
                </DropdownMenuGroup>
              </>
            )}
            {showUpdateOption && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={handleCheckForUpdates} disabled={isCheckingUpdate || isUpdating}>
                  {isCheckingUpdate ? (
                    <RefreshCw className="animate-spin" />
                  ) : (
                    <Download />
                  )}
                  <span>Check for Updates</span>
                  {systemInfo?.version && (
                    <span className="ml-auto text-xs text-muted-foreground font-mono">
                      v{systemInfo.version}
                    </span>
                  )}
                </DropdownMenuItem>
              </>
            )}
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={handleLogout}>
              <LogOut />
              Log out
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
      
      {/* Workspace Modals */}
      {currentWorkspace && (
        <>
          <WorkspaceSettingsModal
            open={showWorkspaceSettings}
            onOpenChange={setShowWorkspaceSettings}
            workspace={currentWorkspace}
          />
          <ManageMembersDialog
            open={showManageMembers}
            onOpenChange={setShowManageMembers}
            workspaceId={currentWorkspace.id}
            workspaceName={currentWorkspace.name}
            userRole={currentWorkspace.userRole || "VIEWER"}
            onAddMember={() => {
              setShowManageMembers(false)
              setShowInviteMember(true)
            }}
          />
          <InviteMemberModal
            open={showInviteMember}
            onOpenChange={setShowInviteMember}
            workspaceId={currentWorkspace.id}
            workspaceName={currentWorkspace.name}
            onSuccess={() => {
              setShowManageMembers(true)
            }}
          />
        </>
      )}
    </SidebarMenu>
  )
}
