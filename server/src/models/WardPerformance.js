import mongoose from 'mongoose';

const wardPerformanceSchema = new mongoose.Schema({
  wardId: { type: mongoose.Schema.Types.ObjectId, ref: 'Ward', required: true, index: true },
  month: { type: Date, required: true, index: true },
  issueCount: { type: Number, default: 0 },
  resolvedCount: { type: Number, default: 0 },
  resolutionRate: { type: Number, default: 0 },
  slaCompliance: { type: Number, default: 0 },
  speedScore: { type: Number, default: 0 },
  citizenRating: { type: Number, default: 0 },
  score: { type: Number, default: 0 },
}, { timestamps: true });

wardPerformanceSchema.index({ wardId: 1, month: 1 }, { unique: true });

export const WardPerformance = mongoose.model('WardPerformance', wardPerformanceSchema);
export default WardPerformance;
