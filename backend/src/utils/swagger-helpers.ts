/**
 * Swagger Documentation Helper Utilities
 * 
 * Provides reusable constants and helper functions for API documentation
 * to reduce repetition and maintain consistency across route documentation.
 */

/**
 * Standard Swagger tags for grouping endpoints
 */
export const SwaggerTags = {
  AUTH: 'Authentication',
  WORKFLOWS: 'Workflows',
  EXECUTIONS: 'Executions',
  NODES: 'Nodes',
  CREDENTIALS: 'Credentials',
  WORKSPACES: 'Workspaces',
  TEAMS: 'Teams',
  VARIABLES: 'Variables',
  WEBHOOKS: 'Webhooks',
  SYSTEM: 'System',
  AI: 'AI',
  BACKUP: 'Backup',
  GIT: 'Git'
} as const;

/**
 * Common response references for reuse in route documentation
 */
export const SwaggerResponses = {
  // Success responses
  success: (description: string = 'Success') => ({
    description,
    content: {
      'application/json': {
        schema: {
          type: 'object',
          properties: {
            success: { type: 'boolean', example: true },
            data: { type: 'object' }
          }
        }
      }
    }
  }),

  created: (description: string = 'Resource created successfully') => ({
    description,
    content: {
      'application/json': {
        schema: {
          type: 'object',
          properties: {
            success: { type: 'boolean', example: true },
            data: { type: 'object' }
          }
        }
      }
    }
  }),

  // Standard error responses
  unauthorized: {
    $ref: '#/components/responses/UnauthorizedError'
  },

  forbidden: {
    $ref: '#/components/responses/ForbiddenError'
  },

  notFound: {
    $ref: '#/components/responses/NotFoundError'
  },

  validationError: {
    $ref: '#/components/responses/ValidationError'
  },

  // Combined standard errors
  standardErrors: {
    401: { $ref: '#/components/responses/UnauthorizedError' },
    403: { $ref: '#/components/responses/ForbiddenError' },
    404: { $ref: '#/components/responses/NotFoundError' }
  },

  // All common errors
  allErrors: {
    400: { $ref: '#/components/responses/ValidationError' },
    401: { $ref: '#/components/responses/UnauthorizedError' },
    403: { $ref: '#/components/responses/ForbiddenError' },
    404: { $ref: '#/components/responses/NotFoundError' }
  }
};

/**
 * Common parameter references
 */
export const SwaggerParameters = {
  workspaceId: {
    $ref: '#/components/parameters/workspaceId'
  },

  page: {
    $ref: '#/components/parameters/page'
  },

  limit: {
    $ref: '#/components/parameters/limit'
  },

  pagination: [
    { $ref: '#/components/parameters/page' },
    { $ref: '#/components/parameters/limit' }
  ],

  idParam: (name: string = 'id', description: string = 'Resource ID') => ({
    name,
    in: 'path',
    required: true,
    description,
    schema: {
      type: 'string'
    }
  })
};

/**
 * Security schemes
 */
export const SwaggerSecurity = {
  bearerAuth: [{ bearerAuth: [] }],
  none: []
};

/**
 * Helper to generate a complete GET list endpoint documentation
 */
export const generateListEndpointDoc = (
  path: string,
  tag: string,
  resourceName: string,
  schemaName: string
) => `
/**
 * @swagger
 * ${path}:
 *   get:
 *     summary: List all ${resourceName}
 *     description: Retrieve a paginated list of ${resourceName}
 *     tags: [${tag}]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - $ref: '#/components/parameters/workspaceId'
 *       - $ref: '#/components/parameters/page'
 *       - $ref: '#/components/parameters/limit'
 *     responses:
 *       200:
 *         description: List of ${resourceName}
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                 data:
 *                   type: array
 *                   items:
 *                     $ref: '#/components/schemas/${schemaName}'
 *                 pagination:
 *                   type: object
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 */
`;

/**
 * Helper to generate a complete GET by ID endpoint documentation
 */
export const generateGetByIdDoc = (
  path: string,
  tag: string,
  resourceName: string,
  schemaName: string
) => `
/**
 * @swagger
 * ${path}:
 *   get:
 *     summary: Get ${resourceName} by ID
 *     description: Retrieve a specific ${resourceName}
 *     tags: [${tag}]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - name: id
 *         in: path
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: ${resourceName} details
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                 data:
 *                   $ref: '#/components/schemas/${schemaName}'
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       404:
 *         $ref: '#/components/responses/NotFoundError'
 */
`;

/**
 * Helper to generate a complete POST create endpoint documentation
 */
export const generateCreateDoc = (
  path: string,
  tag: string,
  resourceName: string,
  schemaName: string,
  createSchemaName: string
) => `
/**
 * @swagger
 * ${path}:
 *   post:
 *     summary: Create ${resourceName}
 *     description: Create a new ${resourceName}
 *     tags: [${tag}]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/${createSchemaName}'
 *     responses:
 *       201:
 *         description: ${resourceName} created
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                 data:
 *                   $ref: '#/components/schemas/${schemaName}'
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 */
`;

/**
 * Helper to generate a complete PUT/PATCH update endpoint documentation
 */
export const generateUpdateDoc = (
  path: string,
  tag: string,
  resourceName: string,
  schemaName: string,
  updateSchemaName: string
) => `
/**
 * @swagger
 * ${path}:
 *   put:
 *     summary: Update ${resourceName}
 *     description: Update an existing ${resourceName}
 *     tags: [${tag}]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - name: id
 *         in: path
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/${updateSchemaName}'
 *     responses:
 *       200:
 *         description: ${resourceName} updated
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                 data:
 *                   $ref: '#/components/schemas/${schemaName}'
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       404:
 *         $ref: '#/components/responses/NotFoundError'
 */
`;

/**
 * Helper to generate a complete DELETE endpoint documentation
 */
export const generateDeleteDoc = (
  path: string,
  tag: string,
  resourceName: string
) => `
/**
 * @swagger
 * ${path}:
 *   delete:
 *     summary: Delete ${resourceName}
 *     description: Delete a ${resourceName}
 *     tags: [${tag}]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - name: id
 *         in: path
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: ${resourceName} deleted
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                 message:
 *                   type: string
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       404:
 *         $ref: '#/components/responses/NotFoundError'
 */
`;

/**
 * Example usage in route files:
 * 
 * import { SwaggerTags, SwaggerResponses, SwaggerParameters } from '@/utils/swagger-helpers';
 * 
 * // In your route documentation:
 * tags: [SwaggerTags.WORKFLOWS]
 * 
 * responses: {
 *   200: SwaggerResponses.success('Workflow retrieved'),
 *   ...SwaggerResponses.standardErrors
 * }
 * 
 * parameters: [
 *   SwaggerParameters.workspaceId,
 *   ...SwaggerParameters.pagination
 * ]
 */
