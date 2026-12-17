#!/usr/bin/env node

const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const readline = require('readline');
const crypto = require('crypto');

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout
});

// Professional logging utilities
const log = {
  header: (msg) => console.log(`\n${'='.repeat(60)}\n${msg}\n${'='.repeat(60)}\n`),
  section: (msg) => console.log(`\n${msg}`),
  success: (msg) => console.log(`✓ ${msg}`),
  error: (msg) => console.error(`✗ ${msg}`),
  warning: (msg) => console.log(`⚠  ${msg}`),
  info: (msg) => console.log(`ℹ  ${msg}`),
  step: (num, total, msg) => console.log(`\n[${num}/${total}] ${msg}`),
  divider: () => console.log(`${'─'.repeat(60)}`),
  blank: () => console.log('')
};

function question(query) {
  return new Promise(resolve => rl.question(query, resolve));
}

function exec(command, options = {}) {
  try {
    return execSync(command, { stdio: 'inherit', ...options });
  } catch (error) {
    log.error(`Failed to execute command: ${command}`);
    throw error;
  }
}

function generateRandomString(length = 32) {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  const bytes = crypto.randomBytes(length);
  let result = '';
  for (let i = 0; i < length; i++) {
    result += chars.charAt(bytes[i] % chars.length);
  }
  return result;
}

async function main() {
  log.header('🚀 Node-Drop Installation Wizard');
  log.info('This wizard will guide you through the installation process');
  log.blank();

  // Check if Docker is installed
  log.step(1, 5, 'Verifying system requirements');
  try {
    execSync('docker --version', { stdio: 'pipe' });
    log.success('Docker is installed');
  } catch (error) {
    log.error('Docker is not installed');
    log.info('Please install Docker from: https://docs.docker.com/get-docker/');
    log.blank();
    process.exit(1);
  }

  // Check if Docker is running
  try {
    execSync('docker info', { stdio: 'pipe' });
    log.success('Docker is running');
  } catch (error) {
    log.error('Docker is not running');
    log.info('Please start Docker Desktop or the Docker daemon');
    log.blank();
    process.exit(1);
  }

  // Check if Docker Compose is installed
  try {
    execSync('docker compose version', { stdio: 'pipe' });
    log.success('Docker Compose is installed');
  } catch (error) {
    log.error('Docker Compose is not installed');
    log.info('Please install Docker Compose from: https://docs.docker.com/compose/install/');
    log.blank();
    process.exit(1);
  }

  // Only manage files in the chosen installation directory.
  // Ask for installation directory (use home directory by default)
  log.step(2, 5, 'Configuration setup');
  const os = require('os');
  const homeDir = os.homedir();
  const defaultDir = path.join(homeDir, 'nodedrop');
  const installDirInput = await question(`Installation directory [${defaultDir}]: `) || defaultDir;
  const installDir = path.resolve(installDirInput);

  // Create directory if it doesn't exist
  if (!fs.existsSync(installDir)) {
    fs.mkdirSync(installDir, { recursive: true });
    log.success(`Created directory: ${installDir}`);
  }

  if (['.env', 'docker-compose.yml'].some(file => fs.existsSync(path.join(installDir, file)))) {
    throw new Error('Existing installation detected. Preserve its .env and upgrade the image with Docker Compose.');
  }

  // Ask for port
  const defaultPort = '5678';
  const port = await question(`Port to run Node-Drop [${defaultPort}]: `) || defaultPort;

  // Ask for domain (optional)
  const domain = await question(`Domain name (optional, e.g., nodedrop.example.com): `) || '';

  // Ask for database password
  const defaultDbPassword = generateRandomString(16);
  const dbPassword = await question(`PostgreSQL password [auto-generated]: `) || defaultDbPassword;

  if (!/^\d+$/.test(port) || Number(port) < 1 || Number(port) > 65535) throw new Error('Invalid port');
  if (domain && !/^[a-z0-9.-]+$/i.test(domain)) throw new Error('Enter a domain name without a URL path');
  if (!/^[a-zA-Z0-9_.~-]+$/.test(dbPassword)) throw new Error('Use a URL-safe database password');
  const publicUrl = domain ? 'https://' + domain : 'http://localhost:' + port;
  const authSecret = crypto.randomBytes(32).toString('hex');

  // Generate JWT secret
  const jwtSecret = generateRandomString(32);

  // Generate credential encryption key (64 hex characters = 32 bytes)
  const credentialEncryptionKey = crypto.randomBytes(32).toString('hex');

  // Generate unique suffix for container names
  const uniqueSuffix = Math.random().toString(36).substring(2, 8);

  log.step(3, 5, 'Generating configuration files');

  // Create docker-compose.yml
  const dockerCompose = `services:
  postgres:
    image: pgvector/pgvector:pg15
    container_name: nodedrop-postgres-${uniqueSuffix}
    environment:
      POSTGRES_DB: node_drop
      POSTGRES_USER: postgres
      POSTGRES_PASSWORD: "\${POSTGRES_PASSWORD}"
    volumes:
      - postgres_data_${uniqueSuffix}:/var/lib/postgresql/data
    restart: unless-stopped
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -h 127.0.0.1 -U postgres -d node_drop"]
      interval: 10s
      timeout: 5s
      retries: 5

  redis:
    image: redis:7-alpine
    container_name: nodedrop-redis-${uniqueSuffix}
    volumes:
      - redis_data_${uniqueSuffix}:/data
    restart: unless-stopped
    healthcheck:
      test: ["CMD", "redis-cli", "ping"]
      interval: 10s
      timeout: 5s
      retries: 5

  nodedrop:
    image: ghcr.io/node-drop/nodedrop:latest
    container_name: nodedrop-${uniqueSuffix}
    ports:
      - "${port}:5678"
    environment:
      - NODE_ENV=production
      - DOCKER_ENV=true
      - DATABASE_URL=postgresql://postgres:\${POSTGRES_PASSWORD}@postgres:5432/node_drop
      - REDIS_URL=redis://redis:6379
      - REDIS_HOST=redis
      - REDIS_PORT=6379
      - WORKER_MODE=hybrid
      - JWT_SECRET=\${JWT_SECRET}
      - BETTER_AUTH_SECRET=\${BETTER_AUTH_SECRET}
      - FRONTEND_URL=\${PUBLIC_URL}
      - BETTER_AUTH_URL=\${PUBLIC_URL}
      - CREDENTIAL_ENCRYPTION_KEY=\${CREDENTIAL_ENCRYPTION_KEY}
      - SMTP_HOST=\${SMTP_HOST:-}
      - SMTP_PORT=\${SMTP_PORT:-587}
      - SMTP_USER=\${SMTP_USER:-}
      - SMTP_PASSWORD=\${SMTP_PASSWORD:-}
      - SMTP_FROM=\${SMTP_FROM:-}
      - PORT=5678
      - CORS_ORIGIN=\${PUBLIC_URL}
      - DISABLE_REGISTRATION=\${DISABLE_REGISTRATION:-false}
      - CONTAINER_NAME=nodedrop-${uniqueSuffix}
      - IMAGE_NAME=ghcr.io/node-drop/nodedrop:latest
    user: "1001:1001"
    depends_on:
      postgres:
        condition: service_healthy
      redis:
        condition: service_healthy
    restart: unless-stopped

volumes:
  postgres_data_${uniqueSuffix}:
  redis_data_${uniqueSuffix}:
`;

  fs.writeFileSync(path.join(installDir, 'docker-compose.yml'), dockerCompose, { flag: 'wx' });
  log.success('Created docker-compose.yml');

  // The Compose file resolves secrets from the protected env file at runtime.
  const envFile = `# Node-Drop Configuration
# Generated by installation wizard

PORT=${port}
POSTGRES_PASSWORD=${dbPassword}
JWT_SECRET=${jwtSecret}
BETTER_AUTH_SECRET=${authSecret}
CREDENTIAL_ENCRYPTION_KEY=${credentialEncryptionKey}${domain ? `\nDOMAIN=${domain}` : ''}

# Database URL
DATABASE_URL=postgresql://postgres:${dbPassword}@postgres:5432/node_drop

# Redis URL
REDIS_URL=redis://redis:6379

# Access URL
${domain ? `PUBLIC_URL=https://${domain}` : `PUBLIC_URL=http://localhost:${port}`}
`;

  fs.writeFileSync(path.join(installDir, '.env'), envFile, { mode: 0o600, flag: "wx" });
  log.success('Created .env file');

  // Detect platform
  const accessUrl = publicUrl;

  // Create README
  const readme = `# Node-Drop Installation

## Quick Start

### Start Node-Drop
\`\`\`bash
docker compose up -d
\`\`\`

### Stop Node-Drop
\`\`\`bash
docker compose down
\`\`\`

### View Logs
\`\`\`bash
docker compose logs -f
\`\`\`

## Access

Open your browser and go to:
${domain ? `https://${domain}` : `http://localhost:${port}`}

${domain ? `Note: Ensure your domain DNS points to this server and SSL is configured.` : ''}

## Configuration

Your configuration is stored in:
- docker-compose.yml (Docker setup)
- .env (environment variables)

## Backup

Use docker compose exec -T postgres pg_dump -U postgres -d node_drop -Fc
to save a database archive using a binary-safe output stream. Protect the archive
and store the .env secrets separately. Test restores before upgrading.

## Update

Review the release and take a backup, then run docker compose pull and
docker compose up -d --wait from this directory. Keep the existing .env file.

## Support

For issues and documentation, visit:
https://github.com/node-drop/nodedrop
`;

  if (!fs.existsSync(path.join(installDir, 'README.md'))) fs.writeFileSync(path.join(installDir, 'README.md'), readme, { flag: 'wx' });
  log.success('Created README.md');

  exec('docker compose config --quiet', { cwd: installDir });
  if (process.argv.includes('--config-only')) {
    log.info('Configuration verified. Services have not been started.');
    rl.close();
    return;
  }

  // Pull and start only this installation
  log.step(4, 5, 'Pulling Docker image');
  exec('docker pull ghcr.io/node-drop/nodedrop:latest', { cwd: installDir });

  log.step(5, 5, 'Starting Node-Drop services');
  exec('docker compose up -d --wait', { cwd: installDir });

  log.blank();
  log.header('✅ Installation Complete');
  
  log.section('📍 Access Information');
  log.info(`URL: ${accessUrl}/register`);
  log.info(`Installation directory: ${path.resolve(installDir)}`);
  
  if (domain) {
    log.blank();
    log.warning('Domain Configuration Required');
    log.info('Ensure your domain DNS points to this server');
    log.info('Configure SSL/TLS using nginx, Caddy, or similar');
  }
  
  log.section('🎯 Next Steps');
  console.log('  1. Visit the URL above to create your admin account');
  console.log('  2. Configure your workflows and integrations');
  console.log('  3. Review the README.md for additional commands');
  
  log.section('📚 Common Commands');
  log.divider();
  console.log(`  Start services:    cd ${installDir} && docker compose up -d`);
  console.log(`  Stop services:     cd ${installDir} && docker compose down`);
  console.log(`  Restart services:  cd ${installDir} && docker compose restart`);
  console.log(`  View logs:         cd ${installDir} && docker compose logs -f`);
  log.divider();
  log.blank();

  rl.close();
}

main().catch(error => {
  log.blank();
  log.header('❌ Installation Failed');
  log.error(error.message);
  log.blank();
  log.info('Please check the error above and try again');
  log.info('For support, visit: https://github.com/node-drop/nodedrop/issues');
  log.blank();
  rl.close();
  process.exit(1);
});
