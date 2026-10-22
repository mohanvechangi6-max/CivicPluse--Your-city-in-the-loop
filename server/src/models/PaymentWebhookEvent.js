import mongoose from 'mongoose';

const paymentWebhookEventSchema = new mongoose.Schema({
  eventId: { type: String, required: true, unique: true, index: true },
  event: { type: String, required: true },
  status: { type: String, enum: ['processing', 'processed', 'failed'], default: 'processing', index: true },
  payloadHash: { type: String, required: true },
  processedAt: { type: Date, default: null },
}, { timestamps: true });

export const PaymentWebhookEvent = mongoose.model('PaymentWebhookEvent', paymentWebhookEventSchema);
export default PaymentWebhookEvent;
