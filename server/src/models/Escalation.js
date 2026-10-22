import mongoose from 'mongoose';
import { ESCALATION_STATUS } from '../constants/index.js';

/**
 * Escalation — records a single escalation event for an issue.
 * One document is created per level that fires (level 1, 2, 3…).
 *
 * triggeredBy:
 *   'cron'           — automated SLA breach detection job
 *   'manual_citizen' — citizen manually escalated after SLA breach
 *   'manual_admin'   — admin forced escalation outside normal flow
 *
 * levelSnapshot: copies key rule fields at the time of escalation so
 *   the audit trail remains accurate even if the rule is later edited.
 */
const escalationSchema = new mongoose.Schema(
  {
    issueId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Issue',
      required: [true, 'Issue reference is required'],
      index: true,
    },
    escalationRuleId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'EscalationRule',
      default: null,
      index: true,
    },
    currentLevel: {
      type: Number,
      default: 1,
      min: 1,
    },
    // ── Why / how ───────────────────────────────────────────────────────────
    reason: {
      type: String,
      required: [true, 'Escalation reason is required'],
      trim: true,
      maxlength: [500, 'Reason cannot exceed 500 characters'],
    },
    triggeredBy: {
      type: String,
      enum: ['cron', 'manual_citizen', 'manual_admin'],
      default: 'cron',
      index: true,
    },
    triggeredByUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    // ── Target (who was notified / reassigned) ─────────────────────────────
    escalatedTo: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
      index: true,
    },
    notifiedUserIds: {
      type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
      default: [],
    },
    // ── Rule snapshot ─────────────────────────────────────────────────────
    levelSnapshot: {
      level: { type: Number, default: null },
      afterHoursBreached: { type: Number, default: null },
      escalateToRole: { type: String, default: null },
      escalateToUserId: { type: mongoose.Schema.Types.ObjectId, default: null },
      reassignToUserId: { type: mongoose.Schema.Types.ObjectId, default: null },
    },
    // ── Status ────────────────────────────────────────────────────────────
    status: {
      type: String,
      enum: Object.values(ESCALATION_STATUS),
      default: ESCALATION_STATUS.PENDING,
      index: true,
    },
    resolvedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

escalationSchema.index({ issueId: 1, currentLevel: 1 });
escalationSchema.index({ issueId: 1, status: 1 });
escalationSchema.index({ status: 1, createdAt: -1 });
escalationSchema.index({ triggeredBy: 1, createdAt: -1 });

export const Escalation = mongoose.model('Escalation', escalationSchema);
export default Escalation;

