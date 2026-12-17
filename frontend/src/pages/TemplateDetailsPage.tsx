import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { WorkflowPreview } from '@/components/templates'
import { sampleTemplates } from '@/components/templates/sampleTemplates'
import { useTemplateActions, formatTemplateDate } from '@/components/templates/useTemplates'
import {
  Activity,
  ArrowLeft,
  ArrowRight,
  Calendar,
  Download,
  LayoutTemplate,
  Sparkles,
  Star,
  User,
} from 'lucide-react'
import { useNavigate, useParams } from 'react-router'

export function TemplateDetailsPage() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const { applyTemplate } = useTemplateActions()

  const template = sampleTemplates.find(t => t.id === id)

  if (!template) {
    return (
      <div className="h-full flex items-center justify-center">
        <div className="text-center">
          <LayoutTemplate className="w-12 h-12 mx-auto mb-4 text-muted-foreground/50" />
          <h2 className="text-lg font-medium mb-2">Template not found</h2>
          <p className="text-muted-foreground mb-4">
            The template you're looking for doesn't exist.
          </p>
          <Button variant="outline" onClick={() => navigate('/templates')}>
            <ArrowLeft className="w-4 h-4 mr-2" />
            Back to Templates
          </Button>
        </div>
      </div>
    )
  }

  return (
    <div className="h-full overflow-auto">
      <div className="max-w-5xl mx-auto p-6 space-y-6">
        {/* Back button */}
        <Button
          variant="ghost"
          size="sm"
          onClick={() => navigate('/templates')}
          className="gap-2 -ml-2"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to Templates
        </Button>

        {/* Header */}
        <div className="flex items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 mb-0.5">
              <h1 className="text-xl font-semibold">{template.name}</h1>
              {template.featured && (
                <Badge className="bg-amber-500 hover:bg-amber-500 text-white gap-1">
                  <Sparkles className="w-3 h-3" />
                  Featured
                </Badge>
              )}
            </div>
            <p className="text-sm text-muted-foreground">{template.description}</p>
          </div>
          <Button
            variant="outline"
            className="gap-1.5 shrink-0"
            onClick={() => applyTemplate(template)}
          >
            Use
            <ArrowRight className="w-4 h-4" />
          </Button>
        </div>

        {/* Stats row */}
        <div className="flex items-center gap-6 text-sm text-muted-foreground">
          <span className="flex items-center gap-1.5">
            <Activity className="w-4 h-4" />
            {template.nodeCount} nodes
          </span>
          <span className="flex items-center gap-1.5">
            <Download className="w-4 h-4" />
            {template.downloads.toLocaleString()} downloads
          </span>
          <span className="flex items-center gap-1.5">
            <Star className="w-4 h-4 fill-amber-400 text-amber-400" />
            {template.rating}
          </span>
          <span className="flex items-center gap-1.5">
            <User className="w-4 h-4" />
            {template.author}
          </span>
          <span className="flex items-center gap-1.5">
            <Calendar className="w-4 h-4" />
            Updated {formatTemplateDate(template.updatedAt)}
          </span>
        </div>

        {/* Workflow Preview */}
        <div className="rounded-lg border bg-sidebar overflow-hidden">
          <WorkflowPreview template={template} height={400} showZoomControls />
        </div>

        {/* About & Tags */}
        <div className="space-y-4">
          <div>
            <h3 className="text-sm font-medium mb-2">About</h3>
            <p className="text-sm text-muted-foreground leading-relaxed">
              {template.longDescription || template.description}
            </p>
          </div>

          <div>
            <h3 className="text-sm font-medium mb-2">Tags</h3>
            <div className="flex flex-wrap gap-2">
              <Badge variant="outline">{template.category}</Badge>
              {template.tags.map(tag => (
                <Badge key={tag} variant="secondary">
                  {tag}
                </Badge>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
