import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  Activity,
  ArrowRight,
  Calendar,
  Download,
  FileCode2,
  Grid3X3,
  LayoutTemplate,
  List,
  Search,
  Sparkles,
  Star,
  User,
  Zap,
} from 'lucide-react'
import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router'

// Template interface
interface Template {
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
}

// Mock template data
const mockTemplates: Template[] = [
  {
    id: 'tpl-1',
    name: 'Email Automation Workflow',
    description: 'Automate email responses based on incoming messages with AI-powered classification and smart replies.',
    longDescription: 'This comprehensive email automation workflow uses AI to classify incoming emails, route them to appropriate handlers, and generate smart responses. Perfect for customer support teams looking to reduce response times.',
    category: 'Communication',
    tags: ['email', 'automation', 'ai', 'customer-support'],
    nodeCount: 8,
    downloads: 1250,
    rating: 4.8,
    author: 'NodeDrop Team',
    featured: true,
    createdAt: new Date('2025-10-15'),
    updatedAt: new Date('2025-12-20'),
  },
  {
    id: 'tpl-2',
    name: 'Data Pipeline ETL',
    description: 'Extract, transform, and load data from multiple sources into your data warehouse.',
    longDescription: 'Build robust data pipelines that extract data from various sources, apply transformations, and load into your preferred data warehouse. Supports incremental loads and error handling.',
    category: 'Data',
    tags: ['etl', 'data', 'pipeline', 'warehouse'],
    nodeCount: 12,
    downloads: 890,
    rating: 4.6,
    author: 'DataOps Pro',
    featured: true,
    createdAt: new Date('2025-09-20'),
    updatedAt: new Date('2025-12-18'),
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
  },
  {
    id: 'tpl-9',
    name: 'Lead Scoring System',
    description: 'Automatically score and qualify leads based on behavior and demographics.',
    longDescription: 'Prioritize your sales efforts with intelligent lead scoring. Analyze lead behavior, demographics, and engagement to identify high-value prospects.',
    category: 'Sales',
    tags: ['leads', 'scoring', 'sales', 'crm'],
    nodeCount: 8,
    downloads: 430,
    rating: 4.3,
    author: 'SalesForce Pro',
    featured: false,
    createdAt: new Date('2025-11-20'),
    updatedAt: new Date('2025-12-22'),
  },
  {
    id: 'tpl-10',
    name: 'Log Aggregator',
    description: 'Collect and analyze logs from multiple services in a centralized dashboard.',
    longDescription: 'Centralize your logging infrastructure. Collect logs from various services, parse and enrich data, and create actionable insights with custom dashboards.',
    category: 'Monitoring',
    tags: ['logs', 'monitoring', 'analytics', 'devops'],
    nodeCount: 7,
    downloads: 680,
    rating: 4.5,
    author: 'DevTools Inc',
    featured: false,
    createdAt: new Date('2025-08-25'),
    updatedAt: new Date('2025-12-05'),
  },
]

const categories = ['All', 'Communication', 'Data', 'Development', 'Sales', 'Monitoring', 'Marketing', 'Finance']

export function TemplatesPage() {
  const navigate = useNavigate()
  const [searchTerm, setSearchTerm] = useState('')
  const [selectedCategory, setSelectedCategory] = useState('All')
  const [sortBy, setSortBy] = useState<'popular' | 'recent' | 'rating'>('popular')
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid')
  const [selectedTemplate, setSelectedTemplate] = useState<Template | null>(null)
  const [previewOpen, setPreviewOpen] = useState(false)

  const filteredTemplates = useMemo(() => {
    let filtered = mockTemplates

    if (selectedCategory !== 'All') {
      filtered = filtered.filter(t => t.category === selectedCategory)
    }

    if (searchTerm) {
      const term = searchTerm.toLowerCase()
      filtered = filtered.filter(t =>
        t.name.toLowerCase().includes(term) ||
        t.description.toLowerCase().includes(term) ||
        t.tags.some(tag => tag.toLowerCase().includes(term))
      )
    }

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

  const featuredTemplates = mockTemplates.filter(t => t.featured)

  const handleUseTemplate = (templateId: string) => {
    navigate(`/workflows/new?template=${templateId}`)
  }

  const handlePreview = (template: Template) => {
    setSelectedTemplate(template)
    setPreviewOpen(true)
  }

  const formatDate = (date: Date) => {
    return date.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric'
    })
  }

  const renderGridCard = (template: Template) => (
    <Card 
      key={template.id} 
      className="group hover:shadow-lg transition-all duration-200 cursor-pointer overflow-hidden"
      onClick={() => handlePreview(template)}
    >
      <div className="h-32 bg-gradient-to-br from-primary/10 via-primary/5 to-background flex items-center justify-center relative">
        <LayoutTemplate className="w-12 h-12 text-primary/40" />
        {template.featured && (
          <div className="absolute top-2 right-2">
            <Badge className="bg-amber-500 hover:bg-amber-500 text-white gap-1">
              <Sparkles className="w-3 h-3" />
              Featured
            </Badge>
          </div>
        )}
      </div>
      <CardHeader className="pb-2">
        <div className="flex items-start justify-between">
          <CardTitle className="text-base line-clamp-1">{template.name}</CardTitle>
        </div>
        <CardDescription className="line-clamp-2 text-xs">
          {template.description}
        </CardDescription>
      </CardHeader>
      <CardContent className="pb-2">
        <div className="flex flex-wrap gap-1 mb-3">
          {template.tags.slice(0, 3).map(tag => (
            <Badge key={tag} variant="secondary" className="text-[10px]">
              {tag}
            </Badge>
          ))}
        </div>
        <div className="flex items-center justify-between text-xs text-muted-foreground">
          <div className="flex items-center gap-3">
            <span className="flex items-center gap-1">
              <Activity className="w-3 h-3" />
              {template.nodeCount}
            </span>
            <span className="flex items-center gap-1">
              <Download className="w-3 h-3" />
              {template.downloads.toLocaleString()}
            </span>
          </div>
          <span className="flex items-center gap-1">
            <Star className="w-3 h-3 fill-amber-400 text-amber-400" />
            {template.rating}
          </span>
        </div>
      </CardContent>
      <CardFooter className="pt-2 border-t">
        <Button 
          className="w-full gap-2" 
          size="sm"
          onClick={(e) => {
            e.stopPropagation()
            handleUseTemplate(template.id)
          }}
        >
          <Zap className="w-4 h-4" />
          Use Template
        </Button>
      </CardFooter>
    </Card>
  )

  const renderListItem = (template: Template) => (
    <Card 
      key={template.id} 
      className="group hover:shadow-md transition-all cursor-pointer"
      onClick={() => handlePreview(template)}
    >
      <div className="flex items-center p-4 gap-4">
        <div className="w-16 h-16 rounded-lg bg-gradient-to-br from-primary/20 to-primary/5 flex items-center justify-center shrink-0">
          <LayoutTemplate className="w-8 h-8 text-primary/60" />
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 mb-1">
            <h3 className="font-medium truncate">{template.name}</h3>
            {template.featured && (
              <Sparkles className="w-4 h-4 text-amber-500 shrink-0" />
            )}
          </div>
          <p className="text-sm text-muted-foreground line-clamp-1 mb-2">
            {template.description}
          </p>
          <div className="flex items-center gap-4 text-xs text-muted-foreground">
            <span className="flex items-center gap-1">
              <User className="w-3 h-3" />
              {template.author}
            </span>
            <span className="flex items-center gap-1">
              <Activity className="w-3 h-3" />
              {template.nodeCount} nodes
            </span>
            <span className="flex items-center gap-1">
              <Download className="w-3 h-3" />
              {template.downloads.toLocaleString()}
            </span>
            <span className="flex items-center gap-1">
              <Star className="w-3 h-3 fill-amber-400 text-amber-400" />
              {template.rating}
            </span>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Badge variant="outline">{template.category}</Badge>
          <Button 
            size="sm" 
            className="gap-1"
            onClick={(e) => {
              e.stopPropagation()
              handleUseTemplate(template.id)
            }}
          >
            Use
            <ArrowRight className="w-3 h-3" />
          </Button>
        </div>
      </div>
    </Card>
  )

  return (
    <div className="h-full overflow-auto">
      <div className="max-w-7xl mx-auto p-6 space-y-6">
        {/* Header */}
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold flex items-center gap-2">
              <LayoutTemplate className="w-7 h-7" />
              Workflow Templates
            </h1>
            <p className="text-muted-foreground mt-1">
              Start building faster with pre-built workflow templates
            </p>
          </div>
        </div>

        {/* Featured Section */}
        <div className="bg-gradient-to-r from-amber-500/10 via-amber-500/5 to-transparent rounded-xl p-6">
          <div className="flex items-center gap-2 mb-4">
            <Sparkles className="w-5 h-5 text-amber-500" />
            <h2 className="text-lg font-semibold">Featured Templates</h2>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {featuredTemplates.map(template => (
              <Card 
                key={template.id} 
                className="bg-background/80 backdrop-blur cursor-pointer hover:shadow-md transition-all"
                onClick={() => handlePreview(template)}
              >
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm flex items-center gap-2">
                    <div className="w-8 h-8 rounded bg-primary/10 flex items-center justify-center">
                      <LayoutTemplate className="w-4 h-4 text-primary" />
                    </div>
                    {template.name}
                  </CardTitle>
                </CardHeader>
                <CardContent className="pb-3">
                  <p className="text-xs text-muted-foreground line-clamp-2">
                    {template.description}
                  </p>
                </CardContent>
                <CardFooter className="pt-0">
                  <Button 
                    variant="ghost" 
                    size="sm" 
                    className="w-full gap-1 text-xs"
                    onClick={(e) => {
                      e.stopPropagation()
                      handleUseTemplate(template.id)
                    }}
                  >
                    <Zap className="w-3 h-3" />
                    Use Template
                  </Button>
                </CardFooter>
              </Card>
            ))}
          </div>
        </div>

        {/* Filters */}
        <div className="flex flex-col sm:flex-row gap-4 items-start sm:items-center justify-between">
          <div className="flex flex-1 gap-3 w-full sm:w-auto">
            <div className="relative flex-1 max-w-md">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
              <Input
                placeholder="Search templates..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="pl-9"
              />
            </div>
            <Select value={selectedCategory} onValueChange={setSelectedCategory}>
              <SelectTrigger className="w-40">
                <SelectValue placeholder="Category" />
              </SelectTrigger>
              <SelectContent>
                {categories.map(cat => (
                  <SelectItem key={cat} value={cat}>{cat}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={sortBy} onValueChange={(v) => setSortBy(v as any)}>
              <SelectTrigger className="w-32">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="popular">Popular</SelectItem>
                <SelectItem value="recent">Recent</SelectItem>
                <SelectItem value="rating">Top Rated</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="flex items-center gap-1 border rounded-lg p-1">
            <Button
              variant={viewMode === 'grid' ? 'secondary' : 'ghost'}
              size="sm"
              className="h-8 w-8 p-0"
              onClick={() => setViewMode('grid')}
            >
              <Grid3X3 className="w-4 h-4" />
            </Button>
            <Button
              variant={viewMode === 'list' ? 'secondary' : 'ghost'}
              size="sm"
              className="h-8 w-8 p-0"
              onClick={() => setViewMode('list')}
            >
              <List className="w-4 h-4" />
            </Button>
          </div>
        </div>

        {/* Results count */}
        <div className="text-sm text-muted-foreground">
          Showing {filteredTemplates.length} template{filteredTemplates.length !== 1 ? 's' : ''}
          {selectedCategory !== 'All' && ` in ${selectedCategory}`}
        </div>

        {/* Template Grid/List */}
        {filteredTemplates.length === 0 ? (
          <div className="text-center py-12">
            <FileCode2 className="w-12 h-12 mx-auto mb-4 text-muted-foreground/50" />
            <h3 className="text-lg font-medium mb-2">No templates found</h3>
            <p className="text-muted-foreground">
              Try adjusting your search or filter criteria
            </p>
          </div>
        ) : viewMode === 'grid' ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
            {filteredTemplates.map(renderGridCard)}
          </div>
        ) : (
          <div className="space-y-3">
            {filteredTemplates.map(renderListItem)}
          </div>
        )}
      </div>

      {/* Template Preview Dialog */}
      <Dialog open={previewOpen} onOpenChange={setPreviewOpen}>
        <DialogContent className="max-w-2xl">
          {selectedTemplate && (
            <>
              <DialogHeader>
                <div className="flex items-start gap-4">
                  <div className="w-16 h-16 rounded-xl bg-gradient-to-br from-primary/20 to-primary/5 flex items-center justify-center">
                    <LayoutTemplate className="w-8 h-8 text-primary" />
                  </div>
                  <div className="flex-1">
                    <DialogTitle className="flex items-center gap-2">
                      {selectedTemplate.name}
                      {selectedTemplate.featured && (
                        <Badge className="bg-amber-500 hover:bg-amber-500 text-white gap-1">
                          <Sparkles className="w-3 h-3" />
                          Featured
                        </Badge>
                      )}
                    </DialogTitle>
                    <DialogDescription className="mt-1">
                      {selectedTemplate.description}
                    </DialogDescription>
                  </div>
                </div>
              </DialogHeader>
              
              <div className="space-y-4 py-4">
                <div className="flex flex-wrap gap-2">
                  {selectedTemplate.tags.map(tag => (
                    <Badge key={tag} variant="secondary">{tag}</Badge>
                  ))}
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                  <div className="text-center p-3 rounded-lg bg-muted/50">
                    <Activity className="w-5 h-5 mx-auto mb-1 text-muted-foreground" />
                    <div className="text-lg font-semibold">{selectedTemplate.nodeCount}</div>
                    <div className="text-xs text-muted-foreground">Nodes</div>
                  </div>
                  <div className="text-center p-3 rounded-lg bg-muted/50">
                    <Download className="w-5 h-5 mx-auto mb-1 text-muted-foreground" />
                    <div className="text-lg font-semibold">{selectedTemplate.downloads.toLocaleString()}</div>
                    <div className="text-xs text-muted-foreground">Downloads</div>
                  </div>
                  <div className="text-center p-3 rounded-lg bg-muted/50">
                    <Star className="w-5 h-5 mx-auto mb-1 text-amber-400 fill-amber-400" />
                    <div className="text-lg font-semibold">{selectedTemplate.rating}</div>
                    <div className="text-xs text-muted-foreground">Rating</div>
                  </div>
                  <div className="text-center p-3 rounded-lg bg-muted/50">
                    <Calendar className="w-5 h-5 mx-auto mb-1 text-muted-foreground" />
                    <div className="text-sm font-semibold">{formatDate(selectedTemplate.updatedAt)}</div>
                    <div className="text-xs text-muted-foreground">Updated</div>
                  </div>
                </div>

                <div>
                  <h4 className="font-medium mb-2">About this template</h4>
                  <p className="text-sm text-muted-foreground">
                    {selectedTemplate.longDescription || selectedTemplate.description}
                  </p>
                </div>

                <div className="flex items-center gap-2 text-sm text-muted-foreground">
                  <User className="w-4 h-4" />
                  <span>Created by <span className="font-medium text-foreground">{selectedTemplate.author}</span></span>
                </div>
              </div>

              <DialogFooter className="gap-2">
                <Button variant="outline" onClick={() => setPreviewOpen(false)}>
                  Cancel
                </Button>
                <Button 
                  className="gap-2"
                  onClick={() => {
                    setPreviewOpen(false)
                    handleUseTemplate(selectedTemplate.id)
                  }}
                >
                  <Zap className="w-4 h-4" />
                  Use Template
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}
