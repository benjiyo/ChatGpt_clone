import { Router } from 'express';
import {
  createChat,
  deleteChat,
  getChat,
  getConversations,
  listChats,
  postConversation,
  regenerateResponse,
  renameChat,
  streamMessage,
} from '../controllers/conversation.controller.js';
import { optionalAuth } from '../middleware/auth.js';
import validateQuestion from '../middleware/validateQuestion.js';

const router = Router();

router.use(optionalAuth);

// Multi-chat & Deep Research routes
router.get('/chats', listChats);
router.post('/chats', createChat);
router.get('/chats/:chatId', getChat);
router.patch('/chats/:chatId', renameChat);
router.delete('/chats/:chatId', deleteChat);
router.post('/messages/stream', validateQuestion, streamMessage);
router.post('/chats/:chatId/messages/stream', validateQuestion, streamMessage);
router.post('/chats/:chatId/regenerate', regenerateResponse);

// Legacy compatibility routes
router.get('/conversations', getConversations);
router.post('/conversations', validateQuestion, postConversation);

export default router;
