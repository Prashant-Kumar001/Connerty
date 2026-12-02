import { Router } from 'express';
import * as c from '../controllers/chat.controller';
import { authenticate } from '../middleware/auth';
import { writeLimiter } from '../middleware/rateLimit';
import { validate } from '../middleware/validate';
import {
  conversationIdParam,
  deleteMessageQuery,
  editMessageBody,
  listConversationsQuery,
  listMessagesQuery,
  messageIdParam,
  muteBody,
  sendMessageBody,
  startConversationBody,
} from '../validators/chat';

/** Mounted at /api/chat */
const router = Router();
router.use(authenticate);

router.get('/conversations', validate({ query: listConversationsQuery }), c.getConversations);
router.get('/unread-count', c.unreadCount);
router.post('/conversations', writeLimiter, validate({ body: startConversationBody }), c.startConversation);

router.get('/conversations/:id', validate({ params: conversationIdParam }), c.getConversation);
router.delete('/conversations/:id', validate({ params: conversationIdParam }), c.hideConversation);
router.patch('/conversations/:id/mute', validate({ params: conversationIdParam, body: muteBody }), c.muteConversation);
router.post('/conversations/:id/read', validate({ params: conversationIdParam }), c.readConversation);

router.get(
  '/conversations/:id/messages',
  validate({ params: conversationIdParam, query: listMessagesQuery }),
  c.getMessages,
);
// REST fallback for sending (the app normally sends over the socket, with an ack).
router.post(
  '/conversations/:id/messages',
  writeLimiter,
  validate({ params: conversationIdParam, body: sendMessageBody }),
  c.postMessage,
);

router.patch('/messages/:id', writeLimiter, validate({ params: messageIdParam, body: editMessageBody }), c.patchMessage);
router.delete('/messages/:id', validate({ params: messageIdParam, query: deleteMessageQuery }), c.removeMessage);

export default router;
