import { Schema, model, type Types } from 'mongoose';

/**
 * Append-only record of security-relevant and administrative events:
 * logins, failed logins, lockouts, password changes, 2FA changes, role changes,
 * suspensions, content removals, report resolutions, etc.
 *
 * Entries cannot be updated or deleted through Mongoose - the hooks below throw.
 * (For true tamper-resistance in production also restrict the DB user's
 * permissions on this collection to insert + find.)
 */
export interface IAuditLog {
  actor?: Types.ObjectId;
  /** Dot-namespaced action, e.g. "auth.login_failed", "admin.user_suspended". */
  action: string;
  targetType?: string;
  target?: Types.ObjectId;
  metadata?: Record<string, unknown>;
  ip?: string;
  userAgent?: string;
  createdAt: Date;
}

const auditLogSchema = new Schema<IAuditLog>(
  {
    actor: { type: Schema.Types.ObjectId, ref: 'User' },
    action: { type: String, required: true, maxlength: 100 },
    targetType: { type: String, maxlength: 50 },
    target: { type: Schema.Types.ObjectId },
    metadata: { type: Schema.Types.Mixed },
    ip: { type: String, maxlength: 64 },
    userAgent: { type: String, maxlength: 300 },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

auditLogSchema.index({ createdAt: -1 });
auditLogSchema.index({ actor: 1, createdAt: -1 });
auditLogSchema.index({ action: 1, createdAt: -1 });
auditLogSchema.index({ targetType: 1, target: 1, createdAt: -1 });

const immutable = () => {
  throw new Error('Audit log entries are immutable');
};

auditLogSchema.pre('save', function () {
  if (!this.isNew) immutable();
});
auditLogSchema.pre(
  ['updateOne', 'updateMany', 'findOneAndUpdate', 'findOneAndReplace', 'replaceOne', 'deleteOne', 'deleteMany', 'findOneAndDelete'],
  immutable,
);

export const AuditLog = model<IAuditLog>('AuditLog', auditLogSchema);
