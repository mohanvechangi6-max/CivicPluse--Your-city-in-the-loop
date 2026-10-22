import mongoose from 'mongoose';

const polygonSchema = new mongoose.Schema(
  {
    type: {
      type: String,
      enum: ['Polygon'],
      default: 'Polygon',
      required: true,
    },
    coordinates: {
      type: [[[Number]]], // Array of linear rings of [longitude, latitude]
      required: true,
    },
  },
  { _id: false }
);

const wardSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Ward name is required'],
      trim: true,
      maxlength: [100, 'Ward name cannot exceed 100 characters'],
    },
    wardNumber: {
      type: Number,
      required: [true, 'Ward number is required'],
      unique: true,
      min: [1, 'Ward number must be positive'],
    },
    zone: {
      type: String,
      required: [true, 'Zone is required'],
      trim: true,
    },
    boundary: {
      type: polygonSchema,
      required: [true, 'Ward boundary polygon is required'],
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

// GeoJSON 2dsphere index on boundary polygon
wardSchema.index({ boundary: '2dsphere' });
wardSchema.index({ zone: 1, wardNumber: 1 });

export const Ward = mongoose.model('Ward', wardSchema);
export default Ward;
