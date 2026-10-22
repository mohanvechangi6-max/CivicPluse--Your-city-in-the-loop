import mongoose from 'mongoose';
import { ISSUE_PRIORITY, ROLES } from '../constants/index.js';

const escalationLevelSchema = new mongoose.Schema(
  {
    level: {
      type: Number,
      required: true,
      min: 1,
    },
    afterHours: {
      type: Number,
      required: true,
      min: 1,
    },
    notifyRole: {
      type: String,
      enum: Object.values(ROLES),
      default: ROLES.OFFICER,
    },
    reassignTo: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
  },
  { _id: false }
);

const slaPolicySchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'SLA policy name is required'],
      trim: true,
      maxlength: [100, 'Name cannot exceed 100 characters'],
    },
    categoryId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Category',
      default: null,
      index: true,
    },
    priority: {
      type: String,
      enum: Object.values(ISSUE_PRIORITY),
      required: [true, 'Priority tier is required'],
    },
    resolutionTimeHours: {
      type: Number,
      required: [true, 'Resolution SLA time in hours is required'],
      min: [1, 'Resolution time must be at least 1 hour'],
    },
    responseTimeHours: {
      type: Number,
      required: [true, 'Response SLA time in hours is required'],
      min: [1, 'Response time must be at least 1 hour'],
    },
    escalationLevels: {
      type: [escalationLevelSchema],
      default: [],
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

slaPolicySchema.index({ categoryId: 1, priority: 1, isActive: 1 });

export const SLAPolicy = mongoose.model('SLAPolicy', slaPolicySchema);
export default SLAPolicy;
