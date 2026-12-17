import { useMemo, useCallback } from 'react'
import { useNavigate } from 'react-router'
import { sampleTemplates, Template } from './sampleTemplates'

export type SortOption = 'popular' | 'recent' | 'rating'

interface UseTemplatesOptions {
  searchTerm?: string
  category?: string
  sortBy?: SortOption
  featuredLimit?: number
}

/**
 * Hook for filtering and sorting templates.
 * Shared between TemplatesPage and TemplatesList.
 */
export function useTemplates(options: UseTemplatesOptions = {}) {
  const { searchTerm = '', category = 'All', sortBy = 'popular', featuredLimit } = options

  const filteredTemplates = useMemo(() => {
    let filtered = sampleTemplates

    // Filter by category
    if (category !== 'All') {
      filtered = filtered.filter(t => t.category === category)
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
  }, [searchTerm, category, sortBy])

  const featuredTemplates = useMemo(() => {
    const featured = sampleTemplates.filter(t => t.featured)
    return featuredLimit ? featured.slice(0, featuredLimit) : featured
  }, [featuredLimit])

  return {
    templates: filteredTemplates,
    featuredTemplates,
    totalCount: sampleTemplates.length,
  }
}

/**
 * Hook for template actions (use template, navigate).
 */
export function useTemplateActions() {
  const navigate = useNavigate()

  const applyTemplate = useCallback((template: Template) => {
    // Store the template workflow data in sessionStorage
    sessionStorage.setItem('pendingTemplate', JSON.stringify(template.workflow))
    // Navigate to create new workflow with template, passing current path for return navigation
    const currentPath = window.location.pathname
    navigate(`/workflows/new?template=${template.id}`, { state: { from: currentPath } })
  }, [navigate])

  return { applyTemplate }
}

/**
 * Format date for display.
 */
export function formatTemplateDate(date: Date): string {
  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric'
  })
}
