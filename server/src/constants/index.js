export const ROLES = Object.freeze({
  CITIZEN: 'citizen',
  OFFICER: 'officer',
  ADMIN: 'admin',
});

export const HTTP_STATUS = Object.freeze({
  OK: 200,
  CREATED: 201,
  ACCEPTED: 202,
  BAD_GATEWAY: 502,
  NO_CONTENT: 204,
  SERVICE_UNAVAILABLE: 503,
  BAD_REQUEST: 400,
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  UNPROCESSABLE_ENTITY: 422,
  TOO_MANY_REQUESTS: 429,
  INTERNAL_SERVER_ERROR: 500,
});

export const ISSUE_STATUS = Object.freeze({
  REPORTED: 'Reported',
  ACKNOWLEDGED: 'Acknowledged',
  ASSIGNED: 'Assigned',
  IN_PROGRESS: 'InProgress',
  RESOLVED: 'Resolved',
  REJECTED: 'Rejected',
  MERGED: 'Merged',
  ESCALATED: 'Escalated',
});

export const ISSUE_PRIORITY = Object.freeze({
  LOW: 'Low',
  MEDIUM: 'Medium',
  HIGH: 'High',
  CRITICAL: 'Critical',
});

export const ESCALATION_STATUS = Object.freeze({
  PENDING: 'pending',
  RESOLVED: 'resolved',
  OVERDUE: 'overdue',
});

export const PAYMENT_STATUS = Object.freeze({
  CREATED: 'created',
  CAPTURED: 'captured',
  FAILED: 'failed',
  REFUNDED: 'refunded',
});

export const NOTIFICATION_TYPE = Object.freeze({
  STATUS_UPDATE: 'status_update',
  OFFICER_ASSIGNED: 'officer_assigned',
  COMMENT_ADDED: 'comment_added',
  SLA_BREACH: 'sla_breach',
  ESCALATION: 'escalation',
  SYSTEM: 'system',
});
