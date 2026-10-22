import mongoose from 'mongoose';
import { ISSUE_STATUS, ISSUE_PRIORITY } from '../constants/index.js';

const pointSchema = new mongoose.Schema(
  {
    type: {
      type: String,
      enum: ['Point'],
      default: 'Point',
      required: true,
    },
    coordinates: {
      type: [Number], // [longitude, latitude]
      required: true,
      validate: {
        validator: function (val) {
          return (
            Array.isArray(val) &&
            val.length === 2 &&
            val[0] >= -180 &&
            val[0] <= 180 &&
            val[1] >= -90 &&
            val[1] <= 90
          );
        },
        message: 'Coordinates must be valid [longitude (-180 to 180), latitude (-90 to 90)]',
      },
    },
  },
  { _id: false }
);

const photoSchema = new mongoose.Schema(
  {
    url: { type: String, required: true },
    publicId: { type: String, default: '' },
    caption: { type: String, default: '' },
    uploadedAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const issueSchema = new mongoose.Schema(
  {
    title: {
      type: String,
      required: [true, 'Issue title is required'],
      trim: true,
      maxlength: [200, 'Title cannot exceed 200 characters'],
    },
    description: {
      type: String,
      required: [true, 'Issue description is required'],
      trim: true,
      maxlength: [4000, 'Description cannot exceed 4000 characters'],
    },
    categoryId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Category',
      required: [true, 'Category is required'],
      index: true,
    },
    wardId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Ward',
      required: [true, 'Ward is required'],
      index: true,
    },
    departmentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Department',
      required: [true, 'Department is required'],
      index: true,
    },
    location: {
      type: pointSchema,
      required: [true, 'Geographical location Point is required'],
    },
    address: {
      street: { type: String, default: '' },
      landmark: { type: String, default: '' },
      city: { type: String, default: '' },
      postalCode: { type: String, default: '' },
      formattedAddress: { type: String, default: '' },
    },
    photos: {
      type: [photoSchema],
      default: [],
    },
    status: {
      type: String,
      enum: Object.values(ISSUE_STATUS),
      default: ISSUE_STATUS.REPORTED,
      index: true,
    },
    priority: {
      type: String,
      enum: Object.values(ISSUE_PRIORITY),
      default: ISSUE_PRIORITY.MEDIUM,
      index: true,
    },
    reporterId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'Reporter reference is required'],
      index: true,
    },
    assignedOfficerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
      index: true,
    },
    upvoteCount: {
      type: Number,
      default: 0,
      min: 0,
      index: true,
    },
    parentIssueId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Issue',
      default: null,
      index: true,
    },
    slaDueAt: {
      type: Date,
      default: null,
      index: true,
    },
    resolvedAt: {
      type: Date,
      default: null,
    },
    deletedAt: { type: Date, default: null, index: true },
    isPaidPriority: {
      type: Boolean,
      default: false,
      index: true,
    },
  },
  {
    timestamps: true,
  }
);

issueSchema.pre(/^find/, function excludeSoftDeleted(next) {
  this.where({ deletedAt: null });
  next();
});

issueSchema.pre('countDocuments', function excludeSoftDeletedFromCounts(next) {
  this.where({ deletedAt: null });
  next();
});

issueSchema.pre('aggregate', function excludeSoftDeletedFromAggregate(next) {
  const pipeline = this.pipeline();
  if (pipeline[0]?.$geoNear) pipeline.splice(1, 0, { $match: { deletedAt: null } });
  else pipeline.unshift({ $match: { deletedAt: null } });
  next();
});

// Indexes
issueSchema.index({ location: '2dsphere' });
issueSchema.index({ status: 1, wardId: 1, departmentId: 1 });
issueSchema.index({ status: 1, slaDueAt: 1 });
issueSchema.index({ status: 1, priority: 1, createdAt: -1 });
issueSchema.index({ reporterId: 1, createdAt: -1 });
issueSchema.index({ assignedOfficerId: 1, status: 1 });
// Text index for duplicate similarity scoring (title weighted higher than description)
issueSchema.index(
  { title: 'text', description: 'text' },
  { weights: { title: 10, description: 5 }, name: 'issue_text_search' }
);

export const Issue = mongoose.model('Issue', issueSchema);
export default Issue;
