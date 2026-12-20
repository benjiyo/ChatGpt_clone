import pool from '../config/db.js';
import AppError from '../utils/AppError.js';
import {
  generateAnswer,
  generateChatTitle,
  resolveMode,
  streamAnswer,
} from './ai.service.js';

function parseSources(raw) {
  if (!raw) return null;
  if (typeof raw === 'object') return raw;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function formatMessage(row) {
  return {
    id: row.id,
    chatId: row.chat_id,
    role: row.role,
    content: row.content,
    mode: row.mode || 'chat',
    sources: parseSources(row.sources_json),
    tokenCount: row.token_count,
    createdAt: row.created_at,
  };
}

function formatChat(row, snippet = null) {
  return {
    id: row.id,
    title: row.title,
    mode: row.mode || 'chat',
    snippet,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function buildSnippet(content, query) {
  if (!content || !query) return null;
  const lower = content.toLowerCase();
  const idx = lower.indexOf(query.toLowerCase());
  if (idx === -1) return content.slice(0, 100);
  const start = Math.max(0, idx - 35);
  const end = Math.min(content.length, idx + query.length + 65);
  const prefix = start > 0 ? '...' : '';
  const suffix = end < content.length ? '...' : '';
  return `${prefix}${content.slice(start, end).replace(/\s+/g, ' ').trim()}${suffix}`;
}

function getUserScope(userId, alias = 'c') {
  if (typeof userId === 'number' && Number.isFinite(userId)) {
    return { sql: `${alias}.user_id = ?`, params: [userId] };
  }
  return { sql: `${alias}.user_id IS NULL`, params: [] };
}

async function getOwnedChatOrThrow(chatId, userId) {
  const id = Number(chatId);
  if (!Number.isInteger(id) || id <= 0) {
    throw new AppError('Invalid chat id.', 400);
  }
  const scope = getUserScope(userId, 'c');
  const [rows] = await pool.query(
    `SELECT c.id, c.title, c.mode, c.created_at, c.updated_at
     FROM chats c
     WHERE c.id = ? AND ${scope.sql}
     LIMIT 1`,
    [id, ...scope.params],
  );
  if (rows.length === 0) {
    throw new AppError('Chat not found.', 404);
  }
  return formatChat(rows[0]);
}

async function getMessageById(id) {
  const [rows] = await pool.query(
    `SELECT id, chat_id, role, content, mode, sources_json, token_count, created_at
     FROM conversations WHERE id = ? LIMIT 1`,
    [id],
  );
  return formatMessage(rows[0]);
}

export async function listChats(userId, searchQuery = '') {
  const scope = getUserScope(userId, 'c');
  const q = typeof searchQuery === 'string' ? searchQuery.trim() : '';

  if (q) {
    const escaped = q.replace(/[\\%_]/g, '\\$&');
    const pattern = `%${escaped}%`;
    const [rows] = await pool.query(
      `SELECT
         c.id,
         c.title,
         c.mode,
         c.created_at,
         c.updated_at,
         MAX(CASE WHEN m.content LIKE ? THEN m.content ELSE NULL END) AS match_content
       FROM chats c
       LEFT JOIN conversations m ON m.chat_id = c.id
       WHERE ${scope.sql} AND (c.title LIKE ? OR m.content LIKE ?)
       GROUP BY c.id, c.title, c.mode, c.created_at, c.updated_at
       ORDER BY c.updated_at DESC, c.id DESC
       LIMIT 50`,
      [pattern, ...scope.params, pattern, pattern],
    );

    return rows.map(row =>
      formatChat(row, buildSnippet(row.match_content, q)),
    );
  }

  const [rows] = await pool.query(
    `SELECT c.id, c.title, c.mode, c.created_at, c.updated_at
     FROM chats c
     WHERE ${scope.sql}
     ORDER BY c.updated_at DESC, c.id DESC
     LIMIT 100`,
    scope.params,
  );
  return rows.map(row => formatChat(row));
}

export async function createChat({ userId = null, title = 'New chat', mode = 'chat' }) {
  const resolvedMode = resolveMode(mode);
  const cleanTitle =
    typeof title === 'string' && title.trim()
      ? title.trim().slice(0, 255)
      : 'New chat';

  const [result] = await pool.query(
    `INSERT INTO chats (user_id, title, mode) VALUES (?, ?, ?)`,
    [userId ?? null, cleanTitle, resolvedMode],
  );
  return getOwnedChatOrThrow(result.insertId, userId);
}

export async function getChatWithMessages(chatId, userId) {
  const chat = await getOwnedChatOrThrow(chatId, userId);
  const [rows] = await pool.query(
    `SELECT id, chat_id, role, content, mode, sources_json, token_count, created_at
     FROM conversations
     WHERE chat_id = ?
     ORDER BY id ASC`,
    [chat.id],
  );
  return {
    chat,
    messages: rows.map(formatMessage),
  };
}

export async function renameChat(chatId, userId, title) {
  const chat = await getOwnedChatOrThrow(chatId, userId);
  const cleanTitle = typeof title === 'string' ? title.trim().slice(0, 255) : '';
  if (!cleanTitle) {
    throw new AppError('title is required', 400);
  }

  await pool.query(`UPDATE chats SET title = ? WHERE id = ?`, [
    cleanTitle,
    chat.id,
  ]);
  return getOwnedChatOrThrow(chat.id, userId);
}

export async function deleteChat(chatId, userId) {
  const chat = await getOwnedChatOrThrow(chatId, userId);
  await pool.query(`DELETE FROM conversations WHERE chat_id = ?`, [chat.id]);
  await pool.query(`DELETE FROM chats WHERE id = ?`, [chat.id]);
  return { deletedId: chat.id };
}

export async function streamChatMessage({
  chatId = null,
  userId = null,
  question,
  mode = 'chat',
  model,
  onEvent,
}) {
  const resolvedMode = resolveMode(mode);
  let isNewChat = false;
  let chat;

  if (chatId) {
    chat = await getOwnedChatOrThrow(chatId, userId);
  } else {
    isNewChat = true;
    const initialTitle = question.replace(/\s+/g, ' ').trim().slice(0, 60) || 'New chat';
    chat = await createChat({ userId, title: initialTitle, mode: resolvedMode });
  }

  // Load up to 10 recent messages for conversation context BEFORE inserting new question
  const [recent] = await pool.query(
    `SELECT role, content
     FROM conversations
     WHERE chat_id = ?
     ORDER BY id DESC
     LIMIT 10`,
    [chat.id],
  );
  const history = recent.reverse();

  // Save user message
  const [userInsert] = await pool.query(
    `INSERT INTO conversations (chat_id, role, content, mode) VALUES (?, 'user', ?, ?)`,
    [chat.id, question, resolvedMode],
  );
  const userConversation = await getMessageById(userInsert.insertId);

  onEvent?.({ type: 'init', chat, userConversation });

  // Start smart title generation in parallel for new chats
  const titlePromise = isNewChat
    ? generateChatTitle(question)
    : Promise.resolve(null);

  const { answer, tokenCount, sources } = await streamAnswer({
    history,
    question,
    mode: resolvedMode,
    model,
    onStatus: status => onEvent?.({ type: 'status', status }),
    onChunk: delta => onEvent?.({ type: 'delta', delta }),
  });

  const sourcesJson = sources ? JSON.stringify(sources) : null;
  const [assistantInsert] = await pool.query(
    `INSERT INTO conversations (chat_id, role, content, mode, sources_json, token_count)
     VALUES (?, 'assistant', ?, ?, ?, ?)`,
    [chat.id, answer, resolvedMode, sourcesJson, tokenCount],
  );
  const assistantConversation = await getMessageById(assistantInsert.insertId);

  const generatedTitle = await titlePromise;
  if (generatedTitle && generatedTitle !== chat.title) {
    await pool.query(
      `UPDATE chats SET title = ?, mode = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
      [generatedTitle, resolvedMode, chat.id],
    );
  } else {
    await pool.query(
      `UPDATE chats SET mode = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
      [resolvedMode, chat.id],
    );
  }

  const updatedChat = await getOwnedChatOrThrow(chat.id, userId);
  onEvent?.({
    type: 'done',
    chat: updatedChat,
    userConversation,
    assistantConversation,
  });

  return {
    chat: updatedChat,
    userConversation,
    assistantConversation,
  };
}

export async function regenerateLastResponse({
  chatId,
  userId = null,
  mode,
  model,
  onEvent,
}) {
  const chat = await getOwnedChatOrThrow(chatId, userId);
  const [latestRows] = await pool.query(
    `SELECT id, role, content, mode
     FROM conversations
     WHERE chat_id = ?
     ORDER BY id DESC
     LIMIT 2`,
    [chat.id],
  );

  if (latestRows.length === 0) {
    throw new AppError('No messages to regenerate.', 400);
  }

  let userMsg = latestRows.find(r => r.role === 'user');
  if (latestRows[0].role === 'assistant') {
    if (!userMsg) {
      throw new AppError('No preceding user prompt to regenerate.', 400);
    }
    await pool.query(`DELETE FROM conversations WHERE id = ?`, [
      latestRows[0].id,
    ]);
  } else {
    userMsg = latestRows[0];
  }

  const resolvedMode = resolveMode(mode || userMsg.mode || chat.mode);

  const [recent] = await pool.query(
    `SELECT role, content
     FROM conversations
     WHERE chat_id = ? AND id < ?
     ORDER BY id DESC
     LIMIT 10`,
    [chat.id, userMsg.id],
  );
  const history = recent.reverse();

  onEvent?.({ type: 'init', chat, userMessageId: userMsg.id });

  const { answer, tokenCount, sources } = await streamAnswer({
    history,
    question: userMsg.content,
    mode: resolvedMode,
    model,
    onStatus: status => onEvent?.({ type: 'status', status }),
    onChunk: delta => onEvent?.({ type: 'delta', delta }),
  });

  const sourcesJson = sources ? JSON.stringify(sources) : null;
  const [assistantInsert] = await pool.query(
    `INSERT INTO conversations (chat_id, role, content, mode, sources_json, token_count)
     VALUES (?, 'assistant', ?, ?, ?, ?)`,
    [chat.id, answer, resolvedMode, sourcesJson, tokenCount],
  );
  const assistantConversation = await getMessageById(assistantInsert.insertId);

  await pool.query(
    `UPDATE chats SET mode = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
    [resolvedMode, chat.id],
  );
  const updatedChat = await getOwnedChatOrThrow(chat.id, userId);

  onEvent?.({
    type: 'done',
    chat: updatedChat,
    assistantConversation,
  });

  return { chat: updatedChat, assistantConversation };
}

// Legacy compatibility helpers for /api/chat/conversations
export async function getConversations(userId = null) {
  const chats = await listChats(userId);
  if (chats.length === 0) return [];
  const { messages } = await getChatWithMessages(chats[0].id, userId);
  return messages;
}

export async function createConversation(question, userId = null) {
  const chats = await listChats(userId);
  const chatId = chats.length > 0 ? chats[0].id : null;
  return streamChatMessage({
    chatId,
    userId,
    question,
    mode: 'chat',
  });
}
