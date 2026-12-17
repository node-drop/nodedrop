import { cn } from '@/lib/utils'
import { Activity, Database, Webhook, User } from 'lucide-react'
import React from 'react'
import { Link, useLocation } from 'react-router-dom'

interface MonitoringLayoutProps {
  children: React.ReactNode
  title: string
  subtitle: string
}

const navigationItems = [
  { title: 'Automations', href: '/automations', icon: Activity },
  {
    title: 'Executions',
    href: '/executions',
    icon: Activity,
  },
  {
    title: 'Backups',
    href: '/backup',
    icon: Database,
  },
  {
    title: 'Webhook Requests',
    href: '/webhook-requests',
    icon: Webhook,
  },
  {
    title: 'Profile',
    href: '/profile',
    icon: User,
  },
]

export const MonitoringLayout: React.FC<MonitoringLayoutProps> = ({
  children,
  title,
  subtitle,
}) => {
  const location = useLocation()

  return (
    <div className="flex h-full min-w-0 w-full flex-col overflow-hidden md:flex-row">
      {/* Secondary Navigation Sidebar - Fixed */}
      <aside className="shrink-0 border-b bg-sidebar overflow-x-auto md:w-48 md:overflow-y-auto md:border-b-0 md:border-r xl:w-56">
        <div className="flex h-full flex-col">
        
          
          <nav className="flex-1 p-2 md:mt-10">
            <div className="flex gap-1 md:flex-col">
              {navigationItems.map((item) => {
                const isActive = location.pathname === item.href
                const Icon = item.icon

                return (
                  <Link
                    key={item.href}
                    to={item.href}
                    className={cn(
                      'flex shrink-0 items-center gap-2 whitespace-nowrap rounded-md px-3 py-2 text-sm transition-colors',
                      'hover:bg-sidebar-accent hover:text-sidebar-accent-foreground',
                      isActive && 'bg-sidebar-accent font-medium text-sidebar-accent-foreground'
                    )}
                  >
                    <Icon className="h-4 w-4" />
                    <span>{item.title}</span>
                  </Link>
                )
              })}
            </div>
          </nav>
        </div>
      </aside>

      {/* Main Content - Scrollable */}
      <main className="min-w-0 flex-1 overflow-y-auto">
        <div className="max-w-7xl mx-auto w-full px-4 py-6 lg:px-6">
          <div className="mb-6">
            <h1 className="text-xl font-semibold">{title}</h1>
            <p className="text-sm text-muted-foreground mt-0.5">{subtitle}</p>
          </div>
          {children}
        </div>
      </main>
    </div>
  )
}
