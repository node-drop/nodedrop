/**
 * Swagger/OpenAPI Configuration
 * 
 * Generates interactive API documentation using swagger-jsdoc
 */

import swaggerJsdoc from 'swagger-jsdoc';

const options: swaggerJsdoc.Options = {
  definition: {
    openapi: '3.0.0',
    info: {
      title: 'NodeDrop API',
      version: '1.0.0',
      description: `
# NodeDrop Workflow Automation Platform API

Welcome to the NodeDrop API documentation. This API allows you to programmatically manage workflows, executions, nodes, and more.

## Authentication

Most endpoints require authentication using JWT tokens. Include the token in the Authorization header:

\`\`\`
Authorization: Bearer YOUR_JWT_TOKEN
\`\`\`

## Workspace Context

Many endpoints require a workspace context. Provide it via the \`x-workspace-id\` header:

\`\`\`
x-workspace-id: YOUR_WORKSPACE_ID
\`\`\`

## Rate Limiting

API requests are rate-limited to prevent abuse. Current limits:
- 100 requests per minute for authenticated users
- 20 requests per minute for unauthenticated users

## Pagination

List endpoints support pagination with \`page\` and \`limit\` query parameters:
- Default page: 1
- Default limit: 20
- Max limit: 100

## Error Handling

All errors follow a consistent format:

\`\`\`json
{
  "success": false,
  "error": {
    "code": "ERROR_CODE",
    "message": "Human-readable error message",
    "details": {}
  }
}
\`\`\`

## Support

- Documentation: https://docs.nodedrop.io
- GitHub: https://github.com/nodedrop/nodedrop
- Discord: https://discord.gg/nodedrop
      `,
      contact: {
        name: 'NodeDrop Support',
        email: 'support@nodedrop.io',
        url: 'https://nodedrop.io/support'
      },
      license: {
        name: 'MIT',
        url: 'https://opensource.org/licenses/MIT'
      }
    },
    servers: [
      {
        url: 'http://localhost:{port}/api',
        description: 'Development server',
        variables: {
          port: {
            default: '5678',
            description: 'Server port'
          }
        }
      },
      {
        url: 'https://api.nodedrop.io/api',
        description: 'Production server'
      }
    ],
    components: {
      securitySchemes: {
        bearerAuth: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'JWT',
          description: 'JWT token obtained from /api/auth/login'
        }
      },
      parameters: {
        workspaceId: {
          name: 'x-workspace-id',
          in: 'header',
          description: 'Workspace context for the request',
          required: false,
          schema: {
            type: 'string',
            example: 'ws_abc123'
          }
        },
        page: {
          name: 'page',
          in: 'query',
          description: 'Page number for pagination',
          required: false,
          schema: {
            type: 'integer',
            minimum: 1,
            default: 1
          }
        },
        limit: {
          name: 'limit',
          in: 'query',
          description: 'Number of items per page',
          required: false,
          schema: {
            type: 'integer',
            minimum: 1,
            maximum: 100,
            default: 20
          }
        }
      },
      responses: {
        UnauthorizedError: {
          description: 'Authentication required',
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  success: { type: 'boolean', example: false },
                  error: {
                    type: 'object',
                    properties: {
                      code: { type: 'string', example: 'UNAUTHORIZED' },
                      message: { type: 'string', example: 'Authentication required' }
                    }
                  }
                }
              }
            }
          }
        },
        ForbiddenError: {
          description: 'Insufficient permissions',
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  success: { type: 'boolean', example: false },
                  error: {
                    type: 'object',
                    properties: {
                      code: { type: 'string', example: 'FORBIDDEN' },
                      message: { type: 'string', example: 'Insufficient permissions' }
                    }
                  }
                }
              }
            }
          }
        },
        NotFoundError: {
          description: 'Resource not found',
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  success: { type: 'boolean', example: false },
                  error: {
                    type: 'object',
                    properties: {
                      code: { type: 'string', example: 'NOT_FOUND' },
                      message: { type: 'string', example: 'Resource not found' }
                    }
                  }
                }
              }
            }
          }
        },
        ValidationError: {
          description: 'Validation error',
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  success: { type: 'boolean', example: false },
                  error: {
                    type: 'object',
                    properties: {
                      code: { type: 'string', example: 'VALIDATION_ERROR' },
                      message: { type: 'string', example: 'Validation failed' },
                      details: {
                        type: 'array',
                        items: {
                          type: 'object',
                          properties: {
                            field: { type: 'string' },
                            message: { type: 'string' }
                          }
                        }
                      }
                    }
                  }
                }
              }
            }
          }
        }
      }
    },
    tags: [
      {
        name: 'Authentication',
        description: 'User authentication and authorization'
      },
      {
        name: 'Workflows',
        description: 'Workflow management operations'
      },
      {
        name: 'Executions',
        description: 'Workflow execution operations'
      },
      {
        name: 'Nodes',
        description: 'Node type and custom node operations'
      },
      {
        name: 'Credentials',
        description: 'Credential management'
      },
      {
        name: 'Workspaces',
        description: 'Workspace management'
      },
      {
        name: 'Teams',
        description: 'Team collaboration'
      },
      {
        name: 'Variables',
        description: 'Environment variables'
      },
      {
        name: 'Webhooks',
        description: 'Webhook endpoints'
      },
      {
        name: 'System',
        description: 'System information and health checks'
      }
    ]
  },
  apis: [
    './src/routes/*.ts',
    './src/routes/**/*.ts',
    './src/controllers/*.ts',
    './src/controllers/**/*.ts',
    './src/index.ts',
    './src/docs/schemas/*.yaml'
  ]
};

export const swaggerSpec = swaggerJsdoc(options);
