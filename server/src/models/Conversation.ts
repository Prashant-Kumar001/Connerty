import { Schema, model, type Types } from 'mongoose';

/** Canonical key for a pair of users, independent of who started the chat. */
export function buildParticipantsKey(a: Types.ObjectId | string, b: Types.ObjectId | string): string {
  return [String(a), String(b)].sort().join(':');
}

/** A 1-on-1 direct-message thread. */
export interface IConversation {
  /** Exactly two distinct users. */
  participants: Types.ObjectId[];
  /** "idA:idB" with ids sorted - the unique index stops duplicate threads. */
  participantsKey: string;
  lastMessage?: Types.ObjectId;
  lastMessageAt: Date;
  /** Unread message count per participant: { "<userId>": 3 } */
  unread: Map<string, number>;
  mutedBy: Types.ObjectId[];
  /** Users who "deleted" the thread from their own inbox (it reappears on a new message). */
  hiddenFor: Types.ObjectId[];
  createdAt: Date;
  updatedAt: Date;
}

const conversationSchema = new Schema<IConversation>(
  {
    participants: {
      type: [{ type: Schema.Types.ObjectId, ref: 'User' }],
      required: true,
    },
    participantsKey: { type: String, required: true, unique: true },
    lastMessage: { type: Schema.Types.ObjectId, ref: 'Message' },
    lastMessageAt: { type: Date, default: Date.now },
    unread: { type: Map, of: Number, default: {} },
    mutedBy: [{ type: Schema.Types.ObjectId, ref: 'User' }],
    hiddenFor: [{ type: Schema.Types.ObjectId, ref: 'User' }],
  },
  { timestamps: true },
);

conversationSchema.pre('validate', function () {
  const ids = this.participants ?? [];
  const first = ids[0];
  const second = ids[1];
  if (ids.length !== 2 || !first || !second || first.equals(second)) {
    this.invalidate('participants', 'A conversation needs exactly two different participants');
    return;
  }
  this.participantsKey = buildParticipantsKey(first, second);
});

// Inbox: my conversations, most recent activity first
conversationSchema.index({ participants: 1, lastMessageAt: -1 });

export const Conversation = model<IConversation>('Conversation', conversationSchema);
