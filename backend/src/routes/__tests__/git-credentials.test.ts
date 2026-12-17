import { beforeEach, describe, expect, it, mock } from 'bun:test'
import express, { type Request, type Response, type NextFunction } from 'express'
import request from 'supertest'
import { getCredential, getCredentials, scope } from '../../services/git/testFixture'
import { errorHandler } from '../../middleware/errorHandler'

mock.module('../../middleware/auth', () => ({
  requireAuth(req: Request, res: Response, next: NextFunction) {
    if (!req.get('x-test-user')) return res.sendStatus(401)
    Object.assign(req, { user: { id: req.get('x-test-user') } })
    next()
  },
}))
mock.module('../../middleware/workspace', () => ({
  requireWorkspace(req: Request, _res: Response, next: NextFunction) {
    Object.assign(req, { workspace: { ...scope, userRole: req.get('x-role') || scope.userRole } })
    next()
  }
}))
const remote = mock(async () => [{ ref: 'refs/heads/main' }])
mock.module('isomorphic-git', () => ({
  listServerRefs: remote, addRemote: mock(), init: mock(), fetch: mock(),
  resolveRef: mock(async () => { throw new Error('Empty remote') })
}))
const { gitRouter } = await import('../git')
const app = express()
app.use(express.json(), gitRouter, errorHandler)
const user = 'test-user-456'
const headers = { 'x-test-user': user }
const connection = { workflowId: 'workflow', repositoryUrl: 'https://example.invalid/repo.git', credentialId: 'sample' }

describe('Git routes', () => {
  beforeEach(() => {
    remote.mockClear()
    getCredential.mockClear()
    getCredentials.mockClear()
  })

  it('requires authentication before listing credentials', async () => {
    await request(app).get('/credentials').expect(401)
    expect(getCredentials).not.toHaveBeenCalled()
  })

  it('filters by workspace and provider, returning metadata only', async () => {
    const types = ['githubOAuth2', 'gitlabOAuth2', 'bitbucketOAuth2', 'githubPAT', 'gitlabPAT', 'bitbucketPAT']
    getCredentials.mockResolvedValueOnce([...types, 'apiKey'].map(type => ({ id: type, type, name: type, data: 'private' })))
    const { body } = await request(app).get('/credentials').set(headers).expect(200)
    expect(getCredentials).toHaveBeenCalledWith(user, undefined, { workspaceId: 'ws' })
    expect(body.data.map((row: { type: string }) => row.type)).toEqual(types)
    expect(JSON.stringify(body)).not.toContain('private')
  })

  it('returns an empty list when no Git credentials exist', async () => {
    getCredentials.mockResolvedValueOnce([{ id: 'key', type: 'apiKey' }])
    const { body } = await request(app).get('/credentials').set(headers).expect(200)
    expect(body.data).toEqual([])
  })

  it('does not expose service exception details', async () => {
    getCredentials.mockRejectedValueOnce(new Error('private service detail'))
    const { body } = await request(app).get('/credentials').set(headers).expect(500)
    expect(body.success).toBe(false)
    expect(body.error.message).toBe('Internal Server Error')
  })

  it('requires complete connection parameters', async () => {
    await request(app).post('/connect').set(headers).send({}).expect(400)
    expect(getCredential).not.toHaveBeenCalled()
  })

  it('requires access to the selected workflow before looking up credentials', async () => {
    await request(app).post('/connect').set('x-test-user', 'another').send(connection).expect(404)
    await request(app).post('/connect').set(headers).set('x-role', 'VIEWER').send(connection).expect(403)
    expect(getCredential).not.toHaveBeenCalled()
    expect(remote).not.toHaveBeenCalled()
  })

  it('rejects a missing credential before contacting Git', async () => {
    getCredential.mockResolvedValueOnce(null)
    await request(app).post('/connect').set(headers).send(connection).expect(404)
    expect(remote).not.toHaveBeenCalled()
  })

  it('rejects non-Git credentials', async () => {
    getCredential.mockResolvedValueOnce({ type: 'apiKey' })
    await request(app).post('/connect').set(headers).send(connection).expect(400)
    expect(remote).not.toHaveBeenCalled()
  })

  it('connects with a workspace credential and omits the token from the result', async () => {
    const { body } = await request(app).post('/connect').set(headers).send(connection).expect(200)
    expect(getCredential).toHaveBeenCalledWith('sample', user, { workspaceId: 'ws' })
    expect(remote).toHaveBeenCalledOnce()
    expect(body.data.connected).toBe(true)
    expect(JSON.stringify(body)).not.toContain('test-token-123')
  })
})
