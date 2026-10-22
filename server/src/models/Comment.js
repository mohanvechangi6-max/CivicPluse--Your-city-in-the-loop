import mongoose from 'mongoose';

const commentSchema = new mongoose.Schema(
  {
    issueId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Issue',
      required: [true, 'Issue reference is required'],
      index: true,
    },
    authorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'Author reference is required'],
      index: true,
    },
    content: {
      type: String,
      required: [true, 'Comment content is required'],
      trim: true,
      maxlength: [2000, 'Comment cannot exceed 2000 characters'],
    },
    isInternal: {
      type: Boolean,
      default: false,
      index: true, // Internal staff notes vs public citizen comments
    },
    attachments: [
      {
        url: { type: String, required: true },
        publicId: { type: String, default: '' },
        name: { type: String, default: '' },
      },
    ],
  },
  {
    timestamps: true,
  }
);

commentSchema.index({ issueId: 1, createdAt: 1 });
commentSchema.index({ issueId: 1, isInternal: 1, createdAt: 1 });

export const Comment = mongoose.model('Comment', commentSchema);
export default Comment;
