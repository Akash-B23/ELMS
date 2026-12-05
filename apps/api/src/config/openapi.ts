export const openApiSpec = {
  openapi: '3.0.3',
  info: {
    title: 'ELMS REST API',
    version: '1.0.0',
    description: 'Enterprise Leave Management System (ELMS) REST API v1',
  },
  servers: [{ url: '/api/v1' }],
  components: {
    securitySchemes: {
      bearerAuth: {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
      },
    },
  },
  security: [{ bearerAuth: [] }],
  paths: {
    '/health': {
      get: { summary: 'Liveness probe', responses: { '200': { description: 'OK' } } },
    },
    '/health/ready': {
      get: { summary: 'Readiness probe (DB & Redis)', responses: { '200': { description: 'Ready' } } },
    },
    '/auth/login': {
      post: { summary: 'Login with email or employee ID and password', responses: { '200': { description: 'Authenticated' } } },
    },
    '/auth/refresh': {
      post: { summary: 'Rotate refresh token', responses: { '200': { description: 'Token rotated' } } },
    },
    '/auth/me': {
      get: { summary: 'Current user profile and permissions', responses: { '200': { description: 'Profile' } } },
    },
    '/organizations/current': {
      get: { summary: 'Get active organization and settings', responses: { '200': { description: 'Organization' } } },
    },
    '/employees': {
      get: { summary: 'Paginated employee directory', responses: { '200': { description: 'Employees list' } } },
      post: { summary: 'Create employee and send invite', responses: { '201': { description: 'Employee created' } } },
    },
    '/roles': {
      get: { summary: 'List organization roles', responses: { '200': { description: 'Roles' } } },
    },
    '/audit-logs': {
      get: { summary: 'Query immutable audit logs', responses: { '200': { description: 'Audit logs' } } },
    },
  },
};
