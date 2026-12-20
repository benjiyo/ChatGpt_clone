import * as service from '../services/conversation.service.js';

function initSse(res) {
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();
}

function sendSseEvent(res, payload) {
  if (res.writableEnded) return;
  res.write(`data: ${JSON.stringify(payload)}\n\n`);
}

export async function listChats(req, res, next) {
  try {
    const userId = req.user?.id ?? null;
    const q = typeof req.query.q === 'string' ? req.query.q : '';
    const chats = await service.listChats(userId, q);
    res.status(200).json({
      success: true,
      data: { chats },
    });
  } catch (err) {
    next(err);
  }
}

export async function createChat(req, res, next) {
  try {
    const userId = req.user?.id ?? null;
    const { title, mode } = req.body || {};
    const chat = await service.createChat({ userId, title, mode });
    res.status(201).json({
      success: true,
      data: { chat },
    });
  } catch (err) {
    next(err);
  }
}

export async function getChat(req, res, next) {
  try {
    const userId = req.user?.id ?? null;
    const data = await service.getChatWithMessages(req.params.chatId, userId);
    res.status(200).json({
      success: true,
      data,
    });
  } catch (err) {
    next(err);
  }
}

export async function renameChat(req, res, next) {
  try {
    const userId = req.user?.id ?? null;
    const chat = await service.renameChat(
      req.params.chatId,
      userId,
      req.body?.title,
    );
    res.status(200).json({
      success: true,
      data: { chat },
    });
  } catch (err) {
    next(err);
  }
}

export async function deleteChat(req, res, next) {
  try {
    const userId = req.user?.id ?? null;
    const data = await service.deleteChat(req.params.chatId, userId);
    res.status(200).json({
      success: true,
      data,
    });
  } catch (err) {
    next(err);
  }
}

export async function streamMessage(req, res) {
  initSse(res);
  try {
    const userId = req.user?.id ?? null;
    const chatId = req.params.chatId || req.body?.chatId || null;
    const { question, mode, model } = req.body;

    await service.streamChatMessage({
      chatId,
      userId,
      question,
      mode,
      model,
      onEvent: event => sendSseEvent(res, event),
    });
  } catch (err) {
    sendSseEvent(res, {
      type: 'error',
      message: err.message || 'Something went wrong try again later',
    });
  } finally {
    if (!res.writableEnded) {
      res.end();
    }
  }
}

export async function regenerateResponse(req, res) {
  initSse(res);
  try {
    const userId = req.user?.id ?? null;
    const { mode, model } = req.body || {};

    await service.regenerateLastResponse({
      chatId: req.params.chatId,
      userId,
      mode,
      model,
      onEvent: event => sendSseEvent(res, event),
    });
  } catch (err) {
    sendSseEvent(res, {
      type: 'error',
      message: err.message || 'Something went wrong try again later',
    });
  } finally {
    if (!res.writableEnded) {
      res.end();
    }
  }
}

// Legacy endpoints preserved for compatibility
export async function getConversations(req, res, next) {
  try {
    const userId = req.user?.id ?? null;
    const conversations = await service.getConversations(userId);
    res.status(200).json({
      success: true,
      message: 'Conversations fetched successfully.',
      data: { conversations },
    });
  } catch (err) {
    next(err);
  }
}

export async function postConversation(req, res, next) {
  try {
    const userId = req.user?.id ?? null;
    const data = await service.createConversation(req.body.question, userId);
    res.status(201).json({
      success: true,
      message: 'Conversation posted successfully.',
      data,
    });
  } catch (err) {
    next(err);
  }
}
