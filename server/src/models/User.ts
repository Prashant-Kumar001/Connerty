import bcrypt from 'bcryptjs';
import { Schema, model, type HydratedDocument, type Model, type Types } from 'mongoose';
import { env } from '../config/env';
import {
  ACCOUNT_STATUSES,
  DM_PERMISSIONS,
  LIMITS,
  RESERVED_USERNAMES,
  ROLES,
  THEMES,
  USERNAME_REGEX,
  type AccountStatus,
  type DmPermission,
  type Role,
  type Theme,
} from '../constants';

export interface IImage {
  url: string;
  /** Cloudinary public id - needed to delete the asset when it is replaced. */
  publicId: string;
}

export interface IUser {
  name: string;
  username: string;
  email: string;
  /** bcrypt hash. Never selected by default - use `.select('+password')`. */
  password: string;

  role: Role;
  status: AccountStatus;
  suspension?: { reason?: string; until?: Date; by?: Types.ObjectId };

  avatar?: IImage;
  cover?: IImage;
  bio: string;
  location: string;
  website: string;
  isVerified: boolean; // "blue check", granted by admins
  isPrivate: boolean; // private accounts must approve follow requests

  // Email verification & password reset (only hashes of the tokens are stored)
  emailVerified: boolean;
  emailVerificationTokenHash?: string;
  emailVerificationExpires?: Date;
  passwordResetTokenHash?: string;
  passwordResetExpires?: Date;
  passwordChangedAt?: Date;

  // Brute-force protection
  failedLoginAttempts: number;
  lockUntil?: Date;
  lastLoginAt?: Date;
  lastSeenAt?: Date;

  // TOTP two-factor authentication
  twoFactor: {
    enabled: boolean;
    /** AES-256-GCM encrypted TOTP secret. */
    secretEncrypted?: string;
    /** sha256 hashes of single-use recovery codes. */
    recoveryCodeHashes: string[];
  };

  // Denormalised counters (kept in sync with $inc by the controllers)
  followersCount: number;
  followingCount: number;
  postsCount: number;

  settings: {
    theme: Theme;
    showOnlineStatus: boolean;
    showReadReceipts: boolean;
    allowMessagesFrom: DmPermission;
    emailNotifications: boolean;
  };

  createdAt: Date;
  updatedAt: Date;
}

export interface PublicProfile {
  id: string;
  name: string;
  username: string;
  avatar?: IImage;
  cover?: IImage;
  bio: string;
  location: string;
  website: string;
  role: Role;
  isVerified: boolean;
  isPrivate: boolean;
  followersCount: number;
  followingCount: number;
  postsCount: number;
  createdAt: Date;
}

export interface IUserMethods {
  comparePassword(candidate: string): Promise<boolean>;
  isLocked(): boolean;
  /** True if the password changed after the JWT was issued (iat in seconds). */
  passwordChangedAfter(issuedAtSeconds: number): boolean;
  /** The only shape that may be sent to other users. Never leaks email or security fields. */
  toPublicProfile(): PublicProfile;
}

type UserModelType = Model<IUser, Record<string, never>, IUserMethods>;
export type UserDocument = HydratedDocument<IUser, IUserMethods>;

const imageSchema = new Schema<IImage>(
  {
    url: { type: String, required: true },
    publicId: { type: String, required: true },
  },
  { _id: false },
);

const userSchema = new Schema<IUser, UserModelType, IUserMethods>(
  {
    name: {
      type: String,
      required: [true, 'Name is required'],
      trim: true,
      minlength: 1,
      maxlength: [LIMITS.NAME_MAX, `Name cannot exceed ${LIMITS.NAME_MAX} characters`],
    },
    username: {
      type: String,
      required: [true, 'Username is required'],
      unique: true,
      lowercase: true,
      trim: true,
      validate: [
        {
          validator: (v: string) => USERNAME_REGEX.test(v),
          message: 'Username must be 3-20 characters: letters, numbers and underscores only',
        },
        {
          validator: (v: string) => !RESERVED_USERNAMES.includes(v),
          message: 'This username is reserved',
        },
      ],
    },
    email: {
      type: String,
      required: [true, 'Email is required'],
      unique: true,
      lowercase: true,
      trim: true,
      maxlength: 254,
      match: [/^[^\s@]+@[^\s@]+\.[^\s@]+$/, 'Please provide a valid email address'],
    },
    password: { type: String, required: true, select: false },

    role: { type: String, enum: [...ROLES], default: 'user', index: true },
    status: { type: String, enum: [...ACCOUNT_STATUSES], default: 'active' },
    suspension: {
      reason: { type: String, maxlength: 300 },
      until: Date,
      by: { type: Schema.Types.ObjectId, ref: 'User' },
    },

    avatar: { type: imageSchema },
    cover: { type: imageSchema },
    bio: { type: String, default: '', trim: true, maxlength: LIMITS.BIO_MAX },
    location: { type: String, default: '', trim: true, maxlength: LIMITS.LOCATION_MAX },
    website: {
      type: String,
      default: '',
      trim: true,
      maxlength: LIMITS.WEBSITE_MAX,
      // Only http(s) links - blocks javascript: and data: URLs rendered as <a href>.
      validate: {
        validator: (v: string) => v === '' || /^https?:\/\/[^\s/$.?#].[^\s]*$/i.test(v),
        message: 'Website must be a valid http(s) URL',
      },
    },
    isVerified: { type: Boolean, default: false },
    isPrivate: { type: Boolean, default: false },

    emailVerified: { type: Boolean, default: false },
    emailVerificationTokenHash: { type: String, select: false },
    emailVerificationExpires: { type: Date, select: false },
    passwordResetTokenHash: { type: String, select: false },
    passwordResetExpires: { type: Date, select: false },
    passwordChangedAt: { type: Date },

    failedLoginAttempts: { type: Number, default: 0, select: false },
    lockUntil: { type: Date, select: false },
    lastLoginAt: { type: Date },
    lastSeenAt: { type: Date },

    twoFactor: {
      enabled: { type: Boolean, default: false },
      secretEncrypted: { type: String, select: false },
      recoveryCodeHashes: { type: [String], default: [], select: false },
    },

    followersCount: { type: Number, default: 0, min: 0 },
    followingCount: { type: Number, default: 0, min: 0 },
    postsCount: { type: Number, default: 0, min: 0 },

    settings: {
      theme: { type: String, enum: [...THEMES], default: 'system' },
      showOnlineStatus: { type: Boolean, default: true },
      showReadReceipts: { type: Boolean, default: true },
      allowMessagesFrom: { type: String, enum: [...DM_PERMISSIONS], default: 'everyone' },
      emailNotifications: { type: Boolean, default: true },
    },
  },
  {
    timestamps: true,
    toJSON: {
      virtuals: true,
      versionKey: false,
      transform(_doc, ret: Record<string, any>) {
        ret.id = String(ret._id);
        delete ret._id;
        // Defence in depth: even if a query selected them, these never serialise.
        delete ret.password;
        delete ret.emailVerificationTokenHash;
        delete ret.emailVerificationExpires;
        delete ret.passwordResetTokenHash;
        delete ret.passwordResetExpires;
        delete ret.failedLoginAttempts;
        delete ret.lockUntil;
        if (ret.twoFactor) {
          delete ret.twoFactor.secretEncrypted;
          delete ret.twoFactor.recoveryCodeHashes;
        }
        return ret;
      },
    },
  },
);

// Search + admin listing + "suggested users" ranking
userSchema.index({ username: 'text', name: 'text' }, { weights: { username: 10, name: 5 }, name: 'user_text' });
userSchema.index({ status: 1, createdAt: -1 });
userSchema.index({ followersCount: -1 });

// Hash the password whenever it changes. Cost factor comes from env.
userSchema.pre('save', async function () {
  if (!this.isModified('password')) return;
  this.password = await bcrypt.hash(this.password, env.BCRYPT_ROUNDS);
  if (!this.isNew) {
    // Back-date by 1s so a token issued right after the change is still valid.
    this.passwordChangedAt = new Date(Date.now() - 1000);
  }
});

userSchema.method('comparePassword', async function (this: UserDocument, candidate: string) {
  if (!this.password) return false; // password wasn't selected
  return bcrypt.compare(candidate, this.password);
});

userSchema.method('isLocked', function (this: UserDocument) {
  return Boolean(this.lockUntil && this.lockUntil.getTime() > Date.now());
});

userSchema.method('passwordChangedAfter', function (this: UserDocument, issuedAtSeconds: number) {
  if (!this.passwordChangedAt) return false;
  return Math.floor(this.passwordChangedAt.getTime() / 1000) > issuedAtSeconds;
});

userSchema.method('toPublicProfile', function (this: UserDocument): PublicProfile {
  return {
    id: this.id as string,
    name: this.name,
    username: this.username,
    avatar: this.avatar,
    cover: this.cover,
    bio: this.bio,
    location: this.location,
    website: this.website,
    role: this.role,
    isVerified: this.isVerified,
    isPrivate: this.isPrivate,
    followersCount: this.followersCount,
    followingCount: this.followingCount,
    postsCount: this.postsCount,
    createdAt: this.createdAt,
  };
});

export const User = model<IUser, UserModelType>('User', userSchema);
