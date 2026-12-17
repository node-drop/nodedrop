import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  templateCategories,
  Template,
  WorkflowPreview,
} from '@/components/templates'
import {
  useTemplates,
  useTemplateActions,
  SortOption,
} from '@/components/templates/useTemplates'
import '@xyflow/react/dist/style.css'
import {
  Activity,
  ArrowRight,
  Download,
  FileCode2,
  Search,
  Sparkles,
  Star,
} from 'lucide-react'
import { useState } from 'react'
import { useNavigate } from 'react-router'

export function TemplatesPage() {
  const navigate = useNavigate()
  const [searchTerm, setSearchTerm] = useState('')
  const [selectedCategory, setSelectedCategory] = useState('All')
  const [sortBy, setSortBy] = useState<SortOption>('popular')

  const { templates: filteredTemplates } = useTemplates({
    searchTerm,
    category: selectedCategory,
    sortBy,
  })
  const { applyTemplate } = useTemplateActions()

  const handleViewTemplate = (template: Template) => {
    navigate(`/templates/${template.id}`)
  }

  const handleUseTemplate = (e: React.MouseEvent, template: Template) => {
    e.stopPropagation()
    applyTemplate(template)
  }

  const renderGridCard = (template: Template) => (
    <Card 
      key={template.id} 
      className="group hover:bg-muted/50 transition-colors cursor-pointer overflow-hidden shadow-none bg-sidebar"
      onClick={() => handleViewTemplate(template)}
    >
      <div className="h-48 flex items-center justify-center relative overflow-hidden rounded-t-lg">
        <div className="w-full h-full">
          <WorkflowPreview template={template} height={192} />
        </div>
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
        <div className="flex items-start justify-between gap-2">
          <div className="flex-1 min-w-0">
            <CardTitle className="text-sm line-clamp-1">{template.name}</CardTitle>
            <CardDescription className="line-clamp-2 text-xs mt-1">
              {template.description}
            </CardDescription>
          </div>
          <Button
            variant="outline"
            size="sm"
            className="gap-1.5 text-xs"
            onClick={(e) => handleUseTemplate(e, template)}
          >
            Use
            <ArrowRight className="w-3 h-3" />
          </Button>
        </div>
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
    </Card>
  )

  return (
    <div className="h-full flex flex-col overflow-hidden">
      {/* Fixed Header */}
      <div className="flex-shrink-0 bg-background border-b z-10">
        <div className="max-w-7xl mx-auto px-6 py-4 space-y-4">
          {/* Header */}
          <div>
            <h1 className="text-xl font-semibold">Workflow Templates</h1>
            <p className="text-sm text-muted-foreground mt-0.5">
              Start building faster with pre-built workflow templates
            </p>
          </div>

          {/* Filters */}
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
                {templateCategories.map(cat => (
                  <SelectItem key={cat} value={cat}>{cat}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={sortBy} onValueChange={(v) => setSortBy(v as SortOption)}>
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

          {/* Results count */}
          <div className="text-sm text-muted-foreground">
            Showing {filteredTemplates.length} template{filteredTemplates.length !== 1 ? 's' : ''}
            {selectedCategory !== 'All' && ` in ${selectedCategory}`}
          </div>
        </div>
      </div>

      {/* Scrollable Template Grid */}
      <div className="flex-1 min-h-0 overflow-y-auto">
        <div className="max-w-7xl mx-auto px-6 py-6">
        {filteredTemplates.length === 0 ? (
          <div className="text-center py-12">
            <FileCode2 className="w-12 h-12 mx-auto mb-4 text-muted-foreground/50" />
            <h3 className="text-lg font-medium mb-2">No templates found</h3>
            <p className="text-muted-foreground">
              Try adjusting your search or filter criteria
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {filteredTemplates.map(renderGridCard)}
          </div>
        )}
        </div>
      </div>
    </div>
  )
}
