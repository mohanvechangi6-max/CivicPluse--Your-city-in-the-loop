import mongoose from 'mongoose';
import { ROLES } from '../constants/index.js';

/**
 * EscalationRule — defines what happens at each escalation level for a
 * department (optionally scoped to a specific category).
 *
 * afterHoursBreached: hours PAST the SLA slaDueAt at which this level fires
 *   e.g.  level 1: afterHoursBreached=0  → fires immediately on SLA breach
 *         level 2: afterHoursBreached=24 → fires 24 h after breach
 *         level 3: afterHoursBreached=48 → fires 48 h after breach
 *
 * escalateToUserId: specific supervisor/admin to notify (takes priority over escalateToRole)
 * escalateToRole:   role to broadcast to when no specific userId is set
 * reassignToUserId: if set, reassign the issue to this user when the level fires
 */
const escalationRuleSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Escalation rule name is required'],
      trim: true,
      maxlength: [120, 'Rule name cannot exceed 120 characters'],
    },
    departmentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Department',
      required: [true, 'Department reference is required'],
      index: true,
    },
    categoryId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Category',
      default: null,
      index: true,
    },
    // ── Core trigger ───────────────────────────────────────────────────────
    level: {
      type: Number,
      required: [true, 'Escalation level is required'],
      min: [1, 'Minimum escalation level is 1'],
      max: [10, 'Maximum escalation level is 10'],
    },
    afterHoursBreached: {
      type: Number,
      required: [true, 'Hours after SLA breach to trigger this level is required'],
      min: [0, 'afterHoursBreached must be >= 0 (0 = fire immediately on breach)'],
    },
    // ── Target ────────────────────────────────────────────────────────────
    // escalateToUserId takes precedence over escalateToRole
    escalateToUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
      index: true,
    },
    escalateToRole: {
      type: String,
      enum: Object.values(ROLES),
      default: ROLES.ADMIN,
    },
    // If set, reassign the issue's assignedOfficerId to this user
    reassignToUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    // ── Notification channels ─────────────────────────────────────────────
    notifyChannels: {
      type: [String],
      enum: ['email', 'push', 'sms'],
      default: ['email', 'push'],
    },
    isActive: {
      type: Boolean,
      default: true,
      index: true,
    },
  },
  {
    timestamps: true,
  }
);

// Prevent two active rules for the same dept+category+level
escalationRuleSchema.index(
  { departmentId: 1, categoryId: 1, level: 1 },
  { unique: true, sparse: true }
);
escalationRuleSchema.index({ departmentId: 1, categoryId: 1, isActive: 1 });
escalationRuleSchema.index({ afterHoursBreached: 1, isActive: 1 });

export const EscalationRule = mongoose.model('EscalationRule', escalationRuleSchema);
export default EscalationRule;

