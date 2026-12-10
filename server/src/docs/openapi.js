const auth = [{ bearerAuth: [] }];
const jsonResponse = {
  description: 'JSON API response',
  content: {
    'application/json': {
      schema: { $ref: '#/components/schemas/ApiResponse' },
    },
  },
};

const operation = (tag, summary, options = {}) => ({
  tags: [tag],
  summary,
  ...(options.secured ? { security: auth } : {}),
  ...(options.parameters ? { parameters: options.parameters } : {}),
  ...(options.requestBody ? { requestBody: options.requestBody } : {}),
  responses: options.responses || { 200: jsonResponse },
});

const jsonBody = (schema) => ({
  required: true,
  content: { 'application/json': { schema } },
});

const idParam = [{
  name: 'id',
  in: 'path',
  required: true,
  schema: { type: 'string', pattern: '^[0-9a-fA-F]{24}$' },
}];

const paths = {
  '/health': {
    get: operation('System', 'Health and MongoDB status', { responses: { 200: jsonResponse, 503: jsonResponse } }),
  },
  '/auth/register': {
    post: operation('Authentication', 'Register a citizen', {
      requestBody: jsonBody({ $ref: '#/components/schemas/RegisterRequest' }),
      responses: { 201: jsonResponse, 409: jsonResponse },
    }),
  },
  '/auth/login': {
    post: operation('Authentication', 'Sign in and set the refresh token cookie', {
      requestBody: jsonBody({ $ref: '#/components/schemas/LoginRequest' }),
      responses: { 200: jsonResponse, 401: jsonResponse },
    }),
  },
  '/auth/refresh-token': {
    post: operation('Authentication', 'Rotate refresh token', { responses: { 200: jsonResponse, 401: jsonResponse } }),
  },
  '/auth/verify-email': {
    post: operation('Authentication', 'Verify an email address', { requestBody: jsonBody({ type: 'object', required: ['token'], properties: { token: { type: 'string' } } }) }),
  },
  '/auth/resend-verification': {
    post: operation('Authentication', 'Resend email verification', { requestBody: jsonBody({ type: 'object', required: ['email'], properties: { email: { type: 'string', format: 'email' } } }) }),
  },
  '/auth/forgot-password': {
    post: operation('Authentication', 'Request a password reset', { requestBody: jsonBody({ type: 'object', required: ['email'], properties: { email: { type: 'string', format: 'email' } } }) }),
  },
  '/auth/reset-password': {
    post: operation('Authentication', 'Set a new password using a reset token', { requestBody: jsonBody({ type: 'object', required: ['token', 'newPassword'], properties: { token: { type: 'string' }, newPassword: { type: 'string', minLength: 8 } } }) }),
  },
  '/auth/logout': {
    post: operation('Authentication', 'Revoke the current refresh token', { secured: true }),
  },
  '/auth/me': {
    get: operation('Authentication', 'Get the current profile', { secured: true }),
    patch: operation('Authentication', 'Update the current profile', {
      secured: true,
      requestBody: jsonBody({ type: 'object', additionalProperties: true }),
    }),
  },
  '/auth/change-password': {
    patch: operation('Authentication', 'Change the current password', { secured: true, requestBody: jsonBody({ type: 'object', required: ['currentPassword', 'newPassword'], properties: { currentPassword: { type: 'string' }, newPassword: { type: 'string', minLength: 8 } } }) }),
  },
  '/auth/register-officer': {
    post: operation('Authentication', 'Admin-only officer onboarding', { secured: true, requestBody: jsonBody({ type: 'object', additionalProperties: true }), responses: { 201: jsonResponse, 401: jsonResponse, 403: jsonResponse } }),
  },
  '/issues/nearby': {
    get: operation('Issues', 'Find public issues near a coordinate', { parameters: ['longitude', 'latitude', 'maxDistance', 'page', 'limit'].map((name) => ({ name, in: 'query', required: ['longitude', 'latitude'].includes(name), schema: { type: name === 'page' || name === 'limit' ? 'integer' : 'number' } })) }),
  },
  '/issues/duplicates/search': {
    post: operation('Issues', 'Search for possible duplicate reports before submission', { requestBody: jsonBody({ type: 'object', additionalProperties: true }) }),
  },
  '/issues': {
    get: operation('Issues', 'List public issues or the authenticated user’s own issues', {
      parameters: [
        { name: 'page', in: 'query', schema: { type: 'integer', minimum: 1 } },
        { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 100 } },
        { name: 'status', in: 'query', schema: { type: 'string' } },
      ],
    }),
    post: operation('Issues', 'Create an issue with optional photos', {
      secured: true,
      requestBody: {
        required: true,
        content: {
          'multipart/form-data': {
            schema: {
              type: 'object',
              required: ['title', 'description', 'categoryId', 'latitude', 'longitude'],
              properties: {
                title: { type: 'string' },
                description: { type: 'string' },
                categoryId: { type: 'string' },
                wardId: { type: 'string' },
                latitude: { type: 'number' },
                longitude: { type: 'number' },
                address: { type: 'string' },
                photos: { type: 'array', items: { type: 'string', format: 'binary' } },
              },
            },
          },
        },
      },
      responses: { 201: jsonResponse, 400: jsonResponse, 401: jsonResponse },
    }),
  },
  '/issues/{id}': {
    get: operation('Issues', 'Get issue and timeline for its reporter, assigned officer, or an admin', {
      secured: true,
      parameters: idParam,
      responses: { 200: jsonResponse, 403: jsonResponse, 404: jsonResponse },
    }),
  },
  '/issues/{id}/sla': {
    get: operation('SLA', 'Get the issue SLA state', {
      secured: true,
      parameters: idParam,
      responses: { 200: jsonResponse, 403: jsonResponse, 404: jsonResponse },
    }),
  },
  '/issues/{id}/priority-payment': {
    post: operation('Payments', 'Create a priority fee order for the reporter’s issue', {
      secured: true,
      parameters: idParam,
      responses: { 201: jsonResponse, 403: jsonResponse, 503: jsonResponse },
    }),
  },
  '/issues/{id}/status': {
    patch: operation('Issues', 'Update issue status and attach evidence photos', { secured: true, parameters: idParam, requestBody: { content: { 'multipart/form-data': { schema: { type: 'object', properties: { status: { type: 'string' }, remarks: { type: 'string' }, evidencePhotos: { type: 'array', items: { type: 'string', format: 'binary' } } } } } } } }),
  },
  '/issues/{id}/escalations': {
    get: operation('SLA', 'List an issue’s escalation history', { secured: true, parameters: idParam }),
    post: operation('SLA', 'Manually escalate an issue after SLA breach or as admin', { secured: true, parameters: idParam, requestBody: jsonBody({ type: 'object', properties: { reason: { type: 'string' }, targetUserId: { type: 'string' } } }), responses: { 201: jsonResponse, 400: jsonResponse, 403: jsonResponse } }),
  },
  '/issues/{id}/comments': {
    get: operation('Issues', 'List issue comments visible to the current user', { secured: true, parameters: idParam }),
    post: operation('Issues', 'Add an issue comment', { secured: true, parameters: idParam, requestBody: jsonBody({ type: 'object', required: ['body'], properties: { body: { type: 'string' }, isInternal: { type: 'boolean' } } }), responses: { 201: jsonResponse, 403: jsonResponse } }),
  },
  '/issues/{id}/upvote': {
    get: operation('Issues', 'Get the current user’s upvote state', { secured: true, parameters: idParam }),
    post: operation('Issues', 'Toggle an issue upvote', { secured: true, parameters: idParam }),
  },
  '/issues/{id}/withdraw': {
    post: operation('Issues', 'Withdraw a reported issue', { secured: true, parameters: idParam }),
  },
  '/issues/{id}/merge': {
    post: operation('Issues', 'Merge a duplicate into its parent issue', { secured: true, parameters: idParam, requestBody: jsonBody({ type: 'object', required: ['parentIssueId'], properties: { parentIssueId: { type: 'string' }, remarks: { type: 'string' } } }) }),
  },
  '/payments/verify': {
    post: operation('Payments', 'Verify signature and confirm capture with Razorpay', {
      secured: true,
      requestBody: jsonBody({
        type: 'object',
        required: ['orderId', 'paymentId', 'signature'],
        properties: {
          orderId: { type: 'string' },
          paymentId: { type: 'string' },
          signature: { type: 'string', pattern: '^[a-fA-F0-9]{64}$' },
        },
      }),
      responses: { 200: jsonResponse, 400: jsonResponse, 401: jsonResponse },
    }),
  },
  '/payments/webhook': {
    post: operation('Payments', 'Verify a Razorpay webhook using raw body and event ID', {
      parameters: [
        { name: 'x-razorpay-signature', in: 'header', required: true, schema: { type: 'string' } },
        { name: 'x-razorpay-event-id', in: 'header', required: true, schema: { type: 'string' } },
      ],
      requestBody: jsonBody({ type: 'object', additionalProperties: true }),
      responses: { 200: { description: 'Webhook accepted or already processed' }, 400: jsonResponse, 503: jsonResponse },
    }),
  },
  '/analytics/heatmap': {
    get: operation('Analytics', 'Get public heatmap points or zoom clusters', {
      parameters: ['minLng', 'minLat', 'maxLng', 'maxLat', 'zoom'].map((name) => ({
        name,
        in: 'query',
        schema: { type: name === 'zoom' ? 'integer' : 'number' },
      })),
    }),
  },
  '/analytics/leaderboard': { get: operation('Analytics', 'Get public ward leaderboard') },
  '/analytics/activity': {
    get: operation('Analytics', 'Get recent public issue status updates without reporter or exact-location details', {
      parameters: [{ name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 20, default: 12 } }],
    }),
  },
  '/analytics/wards/{wardId}/history': {
    get: operation('Analytics', 'Get monthly ward performance snapshots', {
      parameters: [{ name: 'wardId', in: 'path', required: true, schema: { type: 'string' } }],
    }),
  },
  '/catalog/categories': { get: operation('Catalog', 'List active categories') },
  '/catalog/wards': { get: operation('Catalog', 'List active wards') },
  '/catalog/departments': { get: operation('Catalog', 'List active departments') },
  '/notifications': { get: operation('Notifications', 'List notifications and unread count', { secured: true }) },
  '/notifications/read-all': { patch: operation('Notifications', 'Mark all notifications as read', { secured: true }) },
  '/notifications/{id}/read': {
    patch: operation('Notifications', 'Mark one notification as read', { secured: true, parameters: idParam }),
  },
  '/conversations': { get: operation('Conversations', 'List conversations available to the current user', { secured: true }) },
  '/conversations/unread-counts': { get: operation('Conversations', 'Get unread message counts', { secured: true }) },
  '/conversations/issues/{issueId}': {
    post: operation('Conversations', 'Get or create an issue conversation', {
      secured: true,
      parameters: [{ name: 'issueId', in: 'path', required: true, schema: { type: 'string' } }],
    }),
  },
  '/conversations/{id}/messages': {
    get: operation('Conversations', 'List authorized conversation messages', { secured: true, parameters: idParam }),
    post: operation('Conversations', 'Persist a conversation message', {
      secured: true,
      parameters: idParam,
      requestBody: jsonBody({ type: 'object', required: ['body'], properties: { body: { type: 'string', maxLength: 2000 } } }),
      responses: { 201: jsonResponse, 403: jsonResponse },
    }),
  },
  '/conversations/{id}/read': {
    post: operation('Conversations', 'Mark messages as read', { secured: true, parameters: idParam, requestBody: jsonBody({ type: 'object', properties: { upToMessageId: { type: 'string' } } }) }),
  },
  '/admin/dashboard': { get: operation('Admin', 'Admin dashboard counts', { secured: true }) },
  '/admin/officers/workload': { get: operation('Admin', 'Officer issue workload', { secured: true }) },
  '/admin/audit-logs': { get: operation('Admin', 'Browse administrative audit logs', { secured: true }) },
  '/admin/escalations': { get: operation('Admin', 'Browse escalations', { secured: true }) },
  '/admin/payments': { get: operation('Admin', 'Browse payment records', { secured: true }) },
  '/admin/payments/{id}/refund': {
    post: operation('Admin', 'Refund a captured payment', { secured: true, parameters: idParam, requestBody: jsonBody({ type: 'object', properties: { amount: { type: 'integer', minimum: 1 }, reason: { type: 'string', maxLength: 256 } } }) }),
  },
  '/admin/issues/export.csv': {
    get: operation('Admin', 'Export issues as CSV', {
      secured: true,
      responses: { 200: { description: 'CSV attachment', content: { 'text/csv': { schema: { type: 'string' } } } }, 403: jsonResponse },
    }),
  },
};

for (const resource of ['users', 'officers', 'categories', 'wards', 'departments', 'sla-policies', 'escalation-rules']) {
  paths[`/admin/${resource}`] = {
    get: operation('Admin', `List ${resource}`, { secured: true }),
    post: operation('Admin', `Create ${resource}`, {
      secured: true,
      requestBody: jsonBody({ type: 'object', additionalProperties: true }),
      responses: { 201: jsonResponse, 403: jsonResponse },
    }),
  };
  paths[`/admin/${resource}/{id}`] = {
    get: operation('Admin', `Get ${resource} record`, { secured: true, parameters: idParam }),
    patch: operation('Admin', `Update ${resource}`, {
      secured: true,
      parameters: idParam,
      requestBody: jsonBody({ type: 'object', additionalProperties: true }),
    }),
    delete: operation('Admin', `Deactivate ${resource}`, { secured: true, parameters: idParam }),
  };
}

const openApiDocument = {
  openapi: '3.0.3',
  info: {
    title: 'CivicPulse API',
    version: '1.0.0',
    description: 'Issue reporting, SLA tracking, public analytics, messaging, and payment APIs.',
  },
  servers: [{ url: '/api/v1', description: 'Current API host' }],
  tags: ['System', 'Authentication', 'Issues', 'SLA', 'Payments', 'Analytics', 'Catalog', 'Notifications', 'Conversations', 'Admin'].map((name) => ({ name })),
  paths,
  components: {
    securitySchemes: { bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' } },
    schemas: {
      ApiResponse: { type: 'object', properties: { success: { type: 'boolean' }, message: { type: 'string' }, data: {}, meta: { type: 'object' } } },
      RegisterRequest: { type: 'object', required: ['name', 'email', 'password'], properties: { name: { type: 'string', minLength: 2 }, email: { type: 'string', format: 'email' }, password: { type: 'string', minLength: 8 }, phone: { type: 'string' }, wardId: { type: 'string' } } },
      LoginRequest: { type: 'object', required: ['email', 'password'], properties: { email: { type: 'string', format: 'email' }, password: { type: 'string' } } },
    },
  },
};

export default openApiDocument;
