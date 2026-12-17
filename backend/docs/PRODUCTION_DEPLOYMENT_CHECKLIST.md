# Production Deployment Checklist for Drizzle ORM

Use the [Docker guide](../../DOCKER.md) for tested source commands and the [release workflow](../../.github/workflows/checks.yml) for automated checks. Record the image digest, revision, owner and test environment for each rehearsal. The current source image targets Linux amd64.

## Pre-Deployment Configuration

### 1. Environment Variables

- [ ] Set `NODE_ENV=production`
- [ ] Configure the API with the HTTPS `PUBLIC_URL`, `SMTP_HOST`, `SMTP_PORT` and `SMTP_FROM`. Supply `SMTP_USER` and `SMTP_PASSWORD` together if required. Test delivery and reset against a controlled mailbox before launch.
- [ ] Configure `DATABASE_URL` with production PostgreSQL connection string
- [ ] Use verified TLS for remote database connections. The bundled Compose database runs on a private network without TLS.
  - [ ] Check the effective database connection. The Docker host detection in [client.ts](../src/db/client.ts) can bypass production TLS when CONTAINER_NAME is node-drop. Verify TLS before using a remote database.
  - [ ] Set `DB_SSL_REJECT_UNAUTHORIZED=true` (default in production)
  - [ ] Provide custom CA certificate if needed: `DB_SSL_CA`
  - [ ] Provide client certificate if using mutual TLS: `DB_SSL_CERT`
  - [ ] Provide client key if using mutual TLS: `DB_SSL_KEY`

### 2. Connection Pool Configuration

- [ ] Budget connections across all API, auth and worker pools. The main production pool defaults to `DB_POOL_MAX=20` and `DB_POOL_MIN=5`. Measure waits and leave capacity for maintenance before increasing limits.
- [ ] Set `DB_IDLE_TIMEOUT_MS=30000` (30 seconds)
- [ ] Set `DB_CONNECTION_TIMEOUT_MS=5000` (5 seconds)
- [ ] Enable connection recycling: `DB_MAX_USES=7500`

### 3. Query Logging

- [ ] Disable query logging in production: `DB_LOG_QUERIES=false` (default)
- [ ] Disable connection pool event logging: `DB_LOG_CONNECTIONS=false` (default)
- [ ] Enable only if debugging: `DB_LOG_QUERIES=true`

### 4. Database Preparation

- [ ] Verify PostgreSQL 15 with pgvector and permissions for the vector extension and ID function
- [ ] Create production database
- [ ] Rehearse `bun run db:migrate` from backend on a restored copy and verify replay. The API container runs it on boot. Start workers after the API becomes ready.
- [ ] Verify all tables are created correctly
- [ ] Set up database backups
- [ ] Configure database monitoring and alerts

### 5. Application Configuration

- [ ] Use internal port 5678 for the unified Docker image. Set `PUBLIC_URL` to the exact HTTPS origin in Compose.
- [ ] Configure `CORS_ORIGIN` for frontend domain
- [ ] Set `JWT_SECRET` to a strong random value
- [ ] Store a distinct 64-hex-character `CREDENTIAL_ENCRYPTION_KEY` securely and verify recovery with the original key
- [ ] Configure `WEBHOOK_BASE_URL` for production domain
- [ ] Set `BETTER_AUTH_SECRET` to a unique random value of at least 32 characters
- [ ] Check `DISABLE_REGISTRATION`, private owner access and login before exposing the domain
- [ ] Verify Redis 7 using `REDIS_URL` and restrict database and Redis ports to a private network

- [ ] Follow the [image and installer checks](../../DOCKER.md#verify-the-image-and-generated-installer) on Linux amd64. Confirm hybrid worker health and queue status independently. For dedicated mode use `WORKER_MODE=api-only` on the API and `WORKER_MODE=worker-only` on the headless worker.
- [ ] Rehearse migration through `0008_workspace_audit` with `node tests/production-smoke.mjs nodedrop-candidate:local --schema`. Start the API first. Confirm readiness before starting workers from the same image.
- [ ] Verify UID/GID 1001 has access to shared custom nodes, temporary files and logs. Preserve PostgreSQL and Redis data and the encryption key across upgrades. Expose only the TLS reverse proxy to users. Forward WebSocket upgrades to 5678.
- [ ] For replicated APIs set `ENABLE_SOCKET_REDIS_ADAPTER=true` and verify cross-replica session revocation and OAuth redemption with the isolation drill.

### 6. Security

- [ ] Keep `CODE_RUNNER_SOCKET` unset unless the [runner isolation checks](../../ops/README.md#isolated-code-execution) pass on the target host. Never mount a Docker daemon socket into an API or worker.
- [ ] Confirm owners and admins can read the last 100 events at `GET /api/workspaces/:workspaceId/audit`. Other members must be denied. Verify expiry after 90 days and monitor audit write and retention errors.
- [ ] Check the exact OAuth redirect at the editor origin plus `/oauth/callback` with a test provider account. Disable registration until onboarding is approved.

- [ ] Enable HTTPS/TLS for all external connections
- [ ] Configure firewall to restrict database access
- [ ] Use strong passwords for database user
- [ ] Rehearse secret rotation on an isolated copy with credential re-encryption and rollback
- [ ] Enable database audit logging
- [ ] Set up intrusion detection

### 7. Monitoring and Logging

- [ ] Configure centralized logging (e.g., ELK, Datadog, CloudWatch)
- [ ] Set up monitoring for:
  - [ ] Database connection pool health
  - [ ] Query performance
  - [ ] Application error rates
  - [ ] Memory usage
  - [ ] CPU usage
- [ ] Configure alerts for:
  - [ ] Connection pool exhaustion
  - [ ] High query latency
  - [ ] Database connection failures
  - [ ] Application crashes

### 8. Backup and Recovery

Follow the [pilot operations guide](../../ops/README.md) for private local storage, encryption, key recovery, retention, alert thresholds and rollback. Record recovery time through a successful workflow. Local rehearsal does not configure a live schedule.

- [ ] Set up automated database backups
- [ ] Test backup restoration process
- [ ] Document recovery procedures
- [ ] Store backups in secure location
- [ ] Verify backup retention policy

### 9. Performance Tuning

- [ ] Run performance tests with production-like load
- [ ] Monitor query performance
- [ ] Add database indexes if needed
- [ ] Optimize slow queries
- [ ] Verify connection pool is appropriately sized

### 10. Deployment

- [ ] Build Docker image with production dependencies
- [ ] Run `node tests/production-smoke.mjs nodedrop-candidate:local` from the repository root with the exact image under test. Verify UID 1001 and the named volumes documented in the Docker guide.
- [ ] Push image to container registry
- [ ] Deploy to production environment
- [ ] Verify application starts successfully
- [ ] Verify database connection is working
- [ ] Run smoke tests
- [ ] Monitor application for errors

## Post-Deployment Verification

### 1. Health Checks

- [ ] Verify HTTP 200 on `/livez`, `/readyz` and `/health`. Rehearse database and Redis loss in isolation. Expect readiness 503 and liveness 200.
- [ ] In hybrid mode check the embedded worker status. In dedicated mode check each headless worker heartbeat separately and verify a queued run finishes after a worker restart.
- [ ] Verify database connection is active
- [ ] Verify all services are initialized
- [ ] Verify nodes are loaded

### 2. Database Verification

- [ ] Verify all tables exist
- [ ] Verify data integrity
- [ ] Verify relationships are working
- [ ] Verify constraints are enforced

### 3. Connection Pool Monitoring

- [ ] Monitor pool statistics regularly
- [ ] Verify no connection pool exhaustion
- [ ] Verify idle connections are being recycled
- [ ] Verify connection timeout is not being hit

### 4. Performance Monitoring

- [ ] Monitor query performance
- [ ] Monitor application response times
- [ ] Monitor memory usage
- [ ] Monitor CPU usage

### 5. Error Monitoring

- [ ] Monitor application error logs
- [ ] Monitor database error logs
- [ ] Verify error handling is working
- [ ] Verify error alerts are being sent

## Troubleshooting

### Connection Pool Issues

If experiencing connection pool exhaustion:

1. Check `waitingRequests` in pool statistics
2. Confirm database capacity and identify pool wait causes before changing `DB_POOL_MAX`
3. Check for connection leaks in application code
4. Monitor query execution time
5. Consider query optimization

### SSL/TLS Issues

If experiencing SSL certificate errors:

1. Verify certificate is valid: `openssl x509 -in cert.pem -text -noout`
2. Check certificate chain: `openssl s_client -connect host:port`
3. Verify certificate matches hostname
4. Check certificate expiration date
5. Verify CA certificate is correct

### Performance Issues

If experiencing slow queries:

1. Enable query logging: `DB_LOG_QUERIES=true`
2. Identify slow queries
3. Add indexes to frequently queried columns
4. Optimize query logic
5. Consider query caching

### Graceful Shutdown Issues

If application doesn't shut down cleanly:

1. Check for long-running queries
2. Check for stuck connections
3. Increase drain timeout: `await drainConnectionPool(60000)`
4. Monitor pool statistics during shutdown
5. Check application logs for errors

## Related Documentation

- [Drizzle Production Configuration](./DRIZZLE_PRODUCTION_CONFIG.md)
- [Database Configuration](./DATABASE.md)
- [Drizzle ORM Documentation](https://orm.drizzle.team/)
- [PostgreSQL Documentation](https://www.postgresql.org/docs/)
- [Node.js pg Library](https://node-postgres.com/)

## Support

For issues or questions:

1. Check the troubleshooting section above
2. Review application logs
3. Check database logs
4. Consult Drizzle ORM documentation
5. Open an issue on GitHub

## Deployment Completed

- [ ] All checklist items completed
- [ ] Application deployed successfully
- [ ] Health checks passing
- [ ] Monitoring configured
- [ ] Team notified of deployment
