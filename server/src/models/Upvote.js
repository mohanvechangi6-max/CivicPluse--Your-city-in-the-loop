import mongoose from 'mongoose';

const upvoteSchema = new mongoose.Schema(
  {
    issueId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Issue',
      required: [true, 'Issue reference is required'],
    },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'User reference is required'],
    },
  },
  {
    timestamps: true,
  }
);

// Unique compound index preventing multiple upvotes per user on the same issue
upvoteSchema.index({ issueId: 1, userId: 1 }, { unique: true });
upvoteSchema.index({ userId: 1, createdAt: -1 });

export const Upvote = mongoose.model('Upvote', upvoteSchema);
export default Upvote;
