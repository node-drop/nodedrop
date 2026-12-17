import { Router, type Response } from 'express'
import { z } from 'zod'
import { requireAuth } from '../middleware/auth'
import { requireWorkspace, requireWorkspaceRole, type WorkspaceRequest } from '../middleware/workspace'
import { transformPackage } from '../services/nodes/IsolatedTransform'
import { installPackage, listPackages, PackageError, uninstallPackage, validateTransform } from '../services/nodes/PackageInstallations'
import { logger } from '../utils/logger'

export const catalogRoutes = Router()
catalogRoutes.use(requireAuth, requireWorkspace)
const admin = requireWorkspaceRole(['OWNER', 'ADMIN'])
const handle = (action: (req: WorkspaceRequest, workspace: string) => Promise<unknown>) =>
  async (req: WorkspaceRequest, res: Response) => {
    try {
      res.json({ success: true, data: await action(req, req.workspace!.workspaceId) })
    } catch (error) {
      if (error instanceof PackageError || error instanceof z.ZodError) {
        res.status(400).json({ success: false, error: error instanceof PackageError ? error.message : 'Invalid package format or version' })
        return
      }
      logger.error('Node catalog operation failed', { error })
      res.status(500).json({ success: false, error: 'Could not update the node catalog' })
    }
  }

const list = (ws: string) => listPackages(ws, global.nodeLoader.getCatalog())
catalogRoutes.get('/packages', handle(async (_, ws) => (await list(ws)).filter(pkg => pkg.installed)))
catalogRoutes.get('/marketplace/search', handle(async (req, ws) => {
  const query = String(req.query.query || '').toLowerCase().trim()
  const matches = (await list(ws)).filter(pkg =>
    [pkg.id, pkg.name, pkg.description, ...pkg.nodeTypes, ...pkg.keywords].join(' ').toLowerCase().includes(query))
  const offset = Math.max(0, Number(req.query.offset) || 0)
  const limit = Math.max(1, Math.min(100, Number(req.query.limit) || 50))
  return { packages: matches.slice(offset, offset + limit), total: matches.length, hasMore: offset + limit < matches.length }
}))
catalogRoutes.get('/marketplace/packages/:id', handle(async (req, ws) => {
  const pkg = (await list(ws)).find(p => p.id === req.params.id)
  if (!pkg) throw new PackageError('Unknown package')
  return pkg
}))
catalogRoutes.post(['/marketplace/install', '/marketplace/update'], admin, handle(async (req, ws) => {
  const { packageId, version } = z.object({
    packageId: z.string().min(1).max(80), version: z.string().max(40).optional(), force: z.boolean().optional()
  }).strict().parse(req.body)
  return installPackage(ws, global.nodeLoader.getCatalog(), packageId, version)
}))
catalogRoutes.post('/transforms/validate', admin, handle(async req => {
  const pkg = transformPackage.parse(req.body)
  await validateTransform(pkg)
  return { name: pkg.name, version: pkg.version }
}))
catalogRoutes.post('/transforms', admin, handle(async (req, ws) => {
  const data = transformPackage.parse(req.body)
  return installPackage(ws, global.nodeLoader.getCatalog(), data.name, data.version, data)
}))
catalogRoutes.delete('/packages/:node', admin, handle((req, ws) => uninstallPackage(ws, req.params.node)))
