import mongoose from 'mongoose';
import { ISSUE_STATUS } from '../constants/index.js';

const evidencePhotoSchema = new mongoose.Schema(
  {
    url: { type: String, required: true },
    publicId: { type: String, default: '' },
    caption: { type: String, default: '' },
    uploadedAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const statusHistorySchema = new mongoose.Schema(
  {
    issueId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Issue',
      required: [true, 'Issue reference is required'],
      index: true,
    },
    fromStatus: {
      type: String,
      enum: Object.values(ISSUE_STATUS),
      required: true,
    },
    toStatus: {
      type: String,
      enum: Object.values(ISSUE_STATUS),
      required: true,
    },
    changedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'User who changed status is required'],
      index: true,
    },
    remarks: {
      type: String,
      default: '',
      trim: true,
    },
    evidencePhotos: {
      type: [evidencePhotoSchema],
      default: [],
    },
  },
  {
    timestamps: true,
  }
);

statusHistorySchema.index({ issueId: 1, createdAt: -1 });

export const StatusHistory = mongoose.model('StatusHistory', statusHistorySchema);
export default StatusHistory;
