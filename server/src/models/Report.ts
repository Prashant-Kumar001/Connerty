import { Schema, model, type Types } from 'mongoose';
import {
  LIMITS,
  REPORT_ACTIONS,
  REPORT_REASONS,
  REPORT_STATUSES,
  REPORT_TARGETS,
  type ReportAction,
  type ReportReason,
  type ReportStatus,
  type ReportTarget,
} from '../constants';

/** A user-submitted report that lands in the admin / moderator queue. */
export interface IReport {
  reporter: Types.ObjectId;
  targetType: ReportTarget;
  target: Types.ObjectId;
  /** Denormalised so the queue can group by offender without extra lookups. */
  targetUser?: Types.ObjectId;
  reason: ReportReason;
  details: string;
  status: ReportStatus;
  reviewedBy?: Types.ObjectId;
  reviewedAt?: Date;
  resolutionNote?: string;
  actionTaken: ReportAction;
  createdAt: Date;
  updatedAt: Date;
}

const reportSchema = new Schema<IReport>(
  {
    reporter: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    targetType: { type: String, enum: [...REPORT_TARGETS], required: true },
    target: { type: Schema.Types.ObjectId, required: true },
    targetUser: { type: Schema.Types.ObjectId, ref: 'User' },
    reason: { type: String, enum: [...REPORT_REASONS], required: true },
    details: { type: String, default: '', trim: true, maxlength: LIMITS.REPORT_DETAILS_MAX },
    status: { type: String, enum: [...REPORT_STATUSES], default: 'open' },
    reviewedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    reviewedAt: Date,
    resolutionNote: { type: String, maxlength: 500 },
    actionTaken: { type: String, enum: [...REPORT_ACTIONS], default: 'none' },
  },
  { timestamps: true },
);

// A user can report a given item only once (stops report-spam).
reportSchema.index({ reporter: 1, targetType: 1, target: 1 }, { unique: true });
// Admin queue
reportSchema.index({ status: 1, createdAt: -1 });
reportSchema.index({ targetType: 1, target: 1 });
reportSchema.index({ targetUser: 1, status: 1 });

export const Report = model<IReport>('Report', reportSchema);
