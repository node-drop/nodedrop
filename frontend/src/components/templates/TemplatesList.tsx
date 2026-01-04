import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ScrollArea } from '@/components/ui/scroll-area'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Separator } from '@/components/ui/separator'
import { useSidebarContext } from '@/contexts'
import {
  Activity,
  Calendar,
  ChevronRight,
  Download,
  FileCode2,
  GitBranch,
  LayoutTemplate,
  Search,
  Sparkles,
  Star,
  User,
  Zap,
} from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router'

// Mock template data based on workflow structure
export interface Template {
  id: string
  name: string
  description: string
  category: string
  tags: string[]
  nodeCount: number
  downloads: number
  rating: number
  author: string
  featured: boolean
  createdAt: Date
  updatedAt: Date
  previewImage?: string
  longDescription?: string
  nodes?: {
    type: string
    name: string
    description?: string
  }[]
  useCases?: string[]
  requirements?: string[]
}

const mockTemplates: Template[] = [
  {
    id: 'tpl-1',
    name: 'Email Automation Workflow',
    description: 'Automate email responses based on incoming messages with AI-powered classification and smart replies.',
    longDescription: 'This comprehensive email automation workflow uses AI to classify incoming emails, route them to appropriate handlers, and generate smart responses. Perfect for customer support teams looking to reduce response times and improve customer satisfaction.',
    category: 'Communication',
    tags: ['email', 'automation', 'ai', 'customer-support'],
    nodeCount: 8,
    downloads: 1250,
    rating: 4.8,
    author: 'NodeDrop Team',
    featured: true,
    createdAt: new Date('2025-10-15'),
    updatedAt: new Date('2025-12-20'),
    nodes: [
      { type: 'trigger', name: 'Email Trigger', description: 'Listens for incoming emails' },
      { type: 'ai', name: 'AI Classifier', description: 'Classifies email intent' },
      { type: 'condition', name: 'Route by Type', description: 'Routes based on classification' },
      { type: 'ai', name: 'Response Generator', description: 'Generates smart reply' },
      { type: 'action', name: 'Send Email', description: 'Sends the response' },
    ],
    useCases: [
      'Customer support automation',
      'Lead qualification',
      'FAQ auto-responses',
      'Ticket routing'
    ],
    requirements: [
      'Email service credentials (Gmail, Outlook, etc.)',
      'OpenAI API key for AI features'
    ]
  },
  {
    id: 'tpl-2',
    name: 'Data Pipeline ETL',
    description: 'Extract, transform, and load data from multiple sources into your data warehouse.',
    longDescription: 'Build robust data pipelines that extract data from various sources, apply transformations, and load into your preferred data warehouse. Supports incremental loads, error handling, and data validation.',
    category: 'Data',
    tags: ['etl', 'data', 'pipeline', 'warehouse'],
    nodeCount: 12,
    downloads: 890,
    rating: 4.6,
    author: 'DataOps Pro',
    featured: true,
    createdAt: new Date('2025-09-20'),
    updatedAt: new Date('2025-12-18'),
    nodes: [
      { type: 'trigger', name: 'Schedule Trigger', description: 'Runs on schedule' },
      { type: 'data', name: 'Source Connector', description: 'Connects to data source' },
      { type: 'transform', name: 'Data Transformer', description: 'Applies transformations' },
      { type: 'validate', name: 'Data Validator', description: 'Validates data quality' },
      { type: 'action', name: 'Load to Warehouse', description: 'Loads to destination' },
    ],
    useCases: [
      'Database synchronization',
      'Data warehouse loading',
      'Report generation',
      'Data migration'
    ],
    requirements: [
      'Source database credentials',
      'Destination warehouse access'
    ]
  },
  {
    id: 'tpl-3',
    name: 'Slack Notification Bot',
    description: 'Send automated notifications to Slack channels based on triggers and events.',
    longDescription: 'Keep your team informed with automated Slack notifications. Configure triggers for various events and customize message formatting with rich blocks and attachments.',
    category: 'Communication',
    tags: ['slack', 'notifications', 'bot', 'team'],
    nodeCount: 5,
    downloads: 2100,
    rating: 4.9,
    author: 'NodeDrop Team',
    featured: false,
    createdAt: new Date('2025-08-10'),
    updatedAt: new Date('2025-11-25'),
    nodes: [
      { type: 'trigger', name: 'Webhook Trigger', description: 'Receives webhook events' },
      { type: 'transform', name: 'Format Message', description: 'Formats Slack message' },
      { type: 'action', name: 'Send to Slack', description: 'Posts to channel' },
    ],
    useCases: [
      'Deployment notifications',
      'Error alerts',
      'Daily summaries',
      'Team updates'
    ],
    requirements: [
      'Slack workspace access',
      'Slack Bot token'
    ]
  },
  {
    id: 'tpl-4',
    name: 'GitHub Issue Tracker',
    description: 'Track and manage GitHub issues with automated labeling and assignment.',
    longDescription: 'Streamline your GitHub workflow with automated issue management. Auto-label issues based on content, assign to team members, and track progress with custom notifications.',
    category: 'Development',
    tags: ['github', 'issues', 'automation', 'devops'],
    nodeCount: 7,
    downloads: 650,
    rating: 4.5,
    author: 'DevTools Inc',
    featured: false,
    createdAt: new Date('2025-11-01'),
    updatedAt: new Date('2025-12-15'),
    nodes: [
      { type: 'trigger', name: 'GitHub Webhook', description: 'Listens for issue events' },
      { type: 'ai', name: 'Content Analyzer', description: 'Analyzes issue content' },
      { type: 'action', name: 'Add Labels', description: 'Applies labels' },
      { type: 'action', name: 'Assign User', description: 'Assigns team member' },
    ],
    useCases: [
      'Issue triage',
      'Bug categorization',
      'Feature request routing',
      'SLA tracking'
    ],
    requirements: [
      'GitHub personal access token',
      'Repository admin access'
    ]
  },
  {
    id: 'tpl-5',
    name: 'Customer Onboarding Flow',
    description: 'Streamline customer onboarding with automated welcome emails and setup tasks.',
    longDescription: 'Create a seamless onboarding experience for new customers. Automate welcome sequences, setup reminders, and progress tracking to ensure successful customer activation.',
    category: 'Sales',
    tags: ['onboarding', 'customer', 'crm', 'welcome'],
    nodeCount: 10,
    downloads: 780,
    rating: 4.7,
    author: 'SalesForce Pro',
    featured: true,
    createdAt: new Date('2025-07-22'),
    updatedAt: new Date('2025-12-10'),
    nodes: [
      { type: 'trigger', name: 'New Customer Trigger', description: 'Triggered on signup' },
      { type: 'action', name: 'Welcome Email', description: 'Sends welcome message' },
      { type: 'delay', name: 'Wait 1 Day', description: 'Waits before next step' },
      { type: 'condition', name: 'Check Setup', description: 'Checks onboarding progress' },
      { type: 'action', name: 'Reminder Email', description: 'Sends reminder if needed' },
    ],
    useCases: [
      'SaaS onboarding',
      'Trial conversion',
      'User activation',
      'Feature adoption'
    ],
    requirements: [
      'CRM integration',
      'Email service credentials'
    ]
  },
  {
    id: 'tpl-6',
    name: 'API Health Monitor',
    description: 'Monitor API endpoints and receive alerts when services go down or respond slowly.',
    longDescription: 'Keep your APIs healthy with continuous monitoring. Set up health checks, response time thresholds, and receive instant alerts via multiple channels when issues are detected.',
    category: 'Monitoring',
    tags: ['api', 'monitoring', 'alerts', 'uptime'],
    nodeCount: 6,
    downloads: 1450,
    rating: 4.8,
    author: 'NodeDrop Team',
    featured: false,
    createdAt: new Date('2025-06-15'),
    updatedAt: new Date('2025-12-01'),
    nodes: [
      { type: 'trigger', name: 'Schedule (5min)', description: 'Runs every 5 minutes' },
      { type: 'http', name: 'Health Check', description: 'Calls API endpoint' },
      { type: 'condition', name: 'Check Response', description: 'Validates response' },
      { type: 'action', name: 'Send Alert', description: 'Notifies on failure' },
    ],
    useCases: [
      'Uptime monitoring',
      'Performance tracking',
      'SLA compliance',
      'Incident detection'
    ],
    requirements: [
      'API endpoints to monitor',
      'Notification channel (Slack, Email, etc.)'
    ]
  },
  {
    id: 'tpl-7',
    name: 'Social Media Scheduler',
    description: 'Schedule and publish posts across multiple social media platforms automatically.',
    longDescription: 'Manage your social media presence efficiently. Schedule posts in advance, publish to multiple platforms simultaneously, and track engagement metrics.',
    category: 'Marketing',
    tags: ['social', 'scheduling', 'marketing', 'content'],
    nodeCount: 9,
    downloads: 920,
    rating: 4.4,
    author: 'MarketingHub',
    featured: false,
    createdAt: new Date('2025-10-05'),
    updatedAt: new Date('2025-12-12'),
    nodes: [
      { type: 'trigger', name: 'Schedule Trigger', description: 'Runs at scheduled time' },
      { type: 'data', name: 'Fetch Content', description: 'Gets scheduled post' },
      { type: 'action', name: 'Post to Twitter', description: 'Publishes to Twitter' },
      { type: 'action', name: 'Post to LinkedIn', description: 'Publishes to LinkedIn' },
    ],
    useCases: [
      'Content scheduling',
      'Cross-platform posting',
      'Campaign management',
      'Engagement tracking'
    ],
    requirements: [
      'Social media API credentials',
      'Content calendar/database'
    ]
  },
  {
    id: 'tpl-8',
    name: 'Invoice Processing',
    description: 'Automatically process invoices, extract data, and update accounting systems.',
    longDescription: 'Automate your accounts payable workflow. Extract data from invoices using OCR, validate against purchase orders, and sync with your accounting software.',
    category: 'Finance',
    tags: ['invoice', 'accounting', 'ocr', 'automation'],
    nodeCount: 11,
    downloads: 560,
    rating: 4.6,
    author: 'FinanceBot',
    featured: false,
    createdAt: new Date('2025-09-12'),
    updatedAt: new Date('2025-11-30'),
    nodes: [
      { type: 'trigger', name: 'Email Trigger', description: 'Receives invoice emails' },
      { type: 'ai', name: 'OCR Extract', description: 'Extracts invoice data' },
      { type: 'validate', name: 'Validate Data', description: 'Validates extracted data' },
      { type: 'action', name: 'Update Accounting', description: 'Syncs to accounting system' },
    ],
    useCases: [
      'Accounts payable automation',
      'Invoice data entry',
      'Expense tracking',
      'Vendor management'
    ],
    requirements: [
      'OCR service (e.g., AWS Textract)',
      'Accounting software API access'
    ]
  },
]

const categories = ['All', 'Communication', 'Data', 'Development', 'Sales', 'Monitoring', 'Marketing', 'Finance']

// Template Preview Component
function TemplatePreview({ 
  template, 
  onUse, 
}: { 
  template: Template
  onUse: () => void
}) {
  const formatDate = (date: Date) => {
    return date.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric'
    })
  }

  return (
    <ScrollArea className="h-full">
      <div className="p-4 space-y-4">
        {/* Header with icon */}
        <div className="flex items-start gap-3">
          <div className="w-12 h-12 rounded-lg bg-gradient-to-br from-primary/20 to-primary/5 flex items-center justify-center shrink-0">
            <LayoutTemplate className="w-6 h-6 text-primary" />
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2">
              <h3 className="font-semibold text-sm">{template.name}</h3>
              {template.featured && (
                <Sparkles className="w-3.5 h-3.5 text-amber-500" />
              )}
            </div>
            <p className="text-xs text-muted-foreground mt-0.5">{template.category}</p>
          </div>
        </div>

        {/* Stats */}
        <div className="grid grid-cols-3 gap-2">
          <div className="text-center p-2 rounded-lg bg-muted/50">
            <Activity className="w-4 h-4 mx-auto mb-1 text-muted-foreground" />
            <div className="text-sm font-semibold">{template.nodeCount}</div>
            <div className="text-[10px] text-muted-foreground">Nodes</div>
          </div>
          <div className="text-center p-2 rounded-lg bg-muted/50">
            <Download className="w-4 h-4 mx-auto mb-1 text-muted-foreground" />
            <div className="text-sm font-semibold">{template.downloads.toLocaleString()}</div>
            <div className="text-[10px] text-muted-foreground">Uses</div>
          </div>
          <div className="text-center p-2 rounded-lg bg-muted/50">
            <Star className="w-4 h-4 mx-auto mb-1 text-amber-400 fill-amber-400" />
            <div className="text-sm font-semibold">{template.rating}</div>
            <div className="text-[10px] text-muted-foreground">Rating</div>
          </div>
        </div>

        {/* Use Template Button */}
        <Button className="w-full gap-2" onClick={onUse}>
          <Zap className="w-4 h-4" />
          Use This Template
        </Button>

        <Separator />

        {/* Description */}
        <div>
          <h4 className="text-xs font-medium mb-2 text-muted-foreground uppercase tracking-wide">About</h4>
          <p className="text-sm leading-relaxed">
            {template.longDescription || template.description}
          </p>
        </div>

        {/* Tags */}
        <div>
          <h4 className="text-xs font-medium mb-2 text-muted-foreground uppercase tracking-wide">Tags</h4>
          <div className="flex flex-wrap gap-1.5">
            {template.tags.map(tag => (
              <Badge key={tag} variant="secondary" className="text-xs">
                {tag}
              </Badge>
            ))}
          </div>
        </div>

        <Separator />

        {/* Workflow Nodes Preview */}
        {template.nodes && template.nodes.length > 0 && (
          <div>
            <h4 className="text-xs font-medium mb-2 text-muted-foreground uppercase tracking-wide">
              Workflow Structure
            </h4>
            <div className="space-y-2">
              {template.nodes.map((node, index) => (
                <div key={index} className="flex items-center gap-2">
                  <div className="w-6 h-6 rounded bg-primary/10 flex items-center justify-center shrink-0">
                    <GitBranch className="w-3 h-3 text-primary" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-medium truncate">{node.name}</p>
                    {node.description && (
                      <p className="text-[10px] text-muted-foreground truncate">{node.description}</p>
                    )}
                  </div>
                  {index < template.nodes!.length - 1 && (
                    <ChevronRight className="w-3 h-3 text-muted-foreground/50" />
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Use Cases */}
        {template.useCases && template.useCases.length > 0 && (
          <div>
            <h4 className="text-xs font-medium mb-2 text-muted-foreground uppercase tracking-wide">
              Use Cases
            </h4>
            <ul className="space-y-1">
              {template.useCases.map((useCase, index) => (
                <li key={index} className="text-xs flex items-center gap-2">
                  <span className="w-1 h-1 rounded-full bg-primary shrink-0" />
                  {useCase}
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* Requirements */}
        {template.requirements && template.requirements.length > 0 && (
          <div>
            <h4 className="text-xs font-medium mb-2 text-muted-foreground uppercase tracking-wide">
              Requirements
            </h4>
            <ul className="space-y-1">
              {template.requirements.map((req, index) => (
                <li key={index} className="text-xs flex items-start gap-2 text-muted-foreground">
                  <span className="w-1 h-1 rounded-full bg-muted-foreground mt-1.5 shrink-0" />
                  {req}
                </li>
              ))}
            </ul>
          </div>
        )}

        <Separator />

        {/* Author & Date */}
        <div className="space-y-2 text-xs text-muted-foreground">
          <div className="flex items-center gap-2">
            <User className="w-3.5 h-3.5" />
            <span>Created by <span className="text-foreground font-medium">{template.author}</span></span>
          </div>
          <div className="flex items-center gap-2">
            <Calendar className="w-3.5 h-3.5" />
            <span>Updated {formatDate(template.updatedAt)}</span>
          </div>
        </div>
      </div>
    </ScrollArea>
  )
}

export function TemplatesList() {
  const navigate = useNavigate()
  const { setHeaderSlot, setDetailSidebar } = useSidebarContext()
  const [searchTerm, setSearchTerm] = useState('')
  const [selectedCategory, setSelectedCategory] = useState('All')
  const [sortBy, setSortBy] = useState<'popular' | 'recent' | 'rating'>('popular')

  const filteredTemplates = useMemo(() => {
    let filtered = mockTemplates

    // Filter by category
    if (selectedCategory !== 'All') {
      filtered = filtered.filter(t => t.category === selectedCategory)
    }

    // Filter by search term
    if (searchTerm) {
      const term = searchTerm.toLowerCase()
      filtered = filtered.filter(t =>
        t.name.toLowerCase().includes(term) ||
        t.description.toLowerCase().includes(term) ||
        t.tags.some(tag => tag.toLowerCase().includes(term))
      )
    }

    // Sort
    switch (sortBy) {
      case 'popular':
        filtered = [...filtered].sort((a, b) => b.downloads - a.downloads)
        break
      case 'recent':
        filtered = [...filtered].sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime())
        break
      case 'rating':
        filtered = [...filtered].sort((a, b) => b.rating - a.rating)
        break
    }

    return filtered
  }, [searchTerm, selectedCategory, sortBy])

  const featuredTemplates = useMemo(() => 
    mockTemplates.filter(t => t.featured).slice(0, 3),
    []
  )

  // Set header slot
  useEffect(() => {
    setHeaderSlot(
      <div className="space-y-3 w-full">
        <div className="relative">
          <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder="Search templates..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="pl-8 h-9"
          />
        </div>
        <div className="flex gap-2">
          <Select value={selectedCategory} onValueChange={setSelectedCategory}>
            <SelectTrigger className="h-8 text-xs flex-1">
              <SelectValue placeholder="Category" />
            </SelectTrigger>
            <SelectContent>
              {categories.map(cat => (
                <SelectItem key={cat} value={cat}>{cat}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={sortBy} onValueChange={(v) => setSortBy(v as any)}>
            <SelectTrigger className="h-8 text-xs w-24">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="popular">Popular</SelectItem>
              <SelectItem value="recent">Recent</SelectItem>
              <SelectItem value="rating">Top Rated</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>
    )

    return () => setHeaderSlot(null)
  }, [setHeaderSlot, searchTerm, selectedCategory, sortBy])

  const handleUseTemplate = (templateId: string) => {
    setDetailSidebar(null)
    navigate(`/workflows/new?template=${templateId}`)
  }

  const handlePreviewTemplate = (template: Template) => {
    setDetailSidebar({
      isOpen: true,
      title: template.name,
      content: (
        <TemplatePreview
          template={template}
          onUse={() => handleUseTemplate(template.id)}
        />
      )
    })
  }

  const renderTemplateItem = (template: Template) => (
    <div
      key={template.id}
      className="border-b last:border-b-0 p-3 hover:bg-sidebar-accent transition-colors cursor-pointer group"
      onClick={() => handlePreviewTemplate(template)}
    >
      <div className="flex items-start gap-3">
        <div className="w-10 h-10 rounded-lg bg-gradient-to-br from-primary/20 to-primary/5 flex items-center justify-center shrink-0">
          <LayoutTemplate className="w-5 h-5 text-primary" />
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 mb-1">
            <h4 className="text-sm font-medium truncate">{template.name}</h4>
            {template.featured && (
              <Sparkles className="w-3.5 h-3.5 text-amber-500 shrink-0" />
            )}
          </div>
          <p className="text-xs text-muted-foreground line-clamp-2 mb-2">
            {template.description}
          </p>
          <div className="flex items-center gap-3 text-xs text-muted-foreground">
            <div className="flex items-center gap-1">
              <Activity className="w-3 h-3" />
              <span>{template.nodeCount} nodes</span>
            </div>
            <div className="flex items-center gap-1">
              <Download className="w-3 h-3" />
              <span>{template.downloads.toLocaleString()}</span>
            </div>
            <div className="flex items-center gap-1">
              <Star className="w-3 h-3 fill-amber-400 text-amber-400" />
              <span>{template.rating}</span>
            </div>
          </div>
        </div>
        <ChevronRight className="w-4 h-4 text-muted-foreground opacity-0 group-hover:opacity-100 transition-opacity mt-3" />
      </div>
    </div>
  )

  if (filteredTemplates.length === 0) {
    return (
      <div className="p-4 text-center">
        <FileCode2 className="w-10 h-10 mx-auto mb-3 text-muted-foreground/50" />
        <p className="text-sm text-muted-foreground">
          {searchTerm ? 'No templates match your search' : 'No templates available'}
        </p>
      </div>
    )
  }

  return (
    <div className="h-full overflow-y-auto">
      {/* Featured Section - only show when no search/filter */}
      {!searchTerm && selectedCategory === 'All' && (
        <div className="p-3 border-b bg-gradient-to-b from-amber-500/5 to-transparent">
          <div className="flex items-center gap-2 mb-2">
            <Sparkles className="w-4 h-4 text-amber-500" />
            <span className="text-xs font-medium">Featured Templates</span>
          </div>
          <div className="space-y-2">
            {featuredTemplates.map(template => (
              <div
                key={template.id}
                className="flex items-center gap-2 p-2 rounded-md bg-background/50 hover:bg-background cursor-pointer transition-colors"
                onClick={() => handlePreviewTemplate(template)}
              >
                <div className="w-8 h-8 rounded bg-primary/10 flex items-center justify-center">
                  <LayoutTemplate className="w-4 h-4 text-primary" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-xs font-medium truncate">{template.name}</p>
                  <p className="text-[10px] text-muted-foreground">{template.category}</p>
                </div>
                <Star className="w-3 h-3 fill-amber-400 text-amber-400" />
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Template List */}
      <div>
        {filteredTemplates.map(renderTemplateItem)}
      </div>
    </div>
  )
}
