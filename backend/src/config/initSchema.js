import pool from './db.js';

/**
 * Ensures required tables and upgrade columns exist for multi-user chats,
 * search, and deep research metadata without breaking existing databases.
 */
export async function ensureSchema() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      google_sub VARCHAR(255) NOT NULL UNIQUE,
      email VARCHAR(255) NOT NULL,
      name VARCHAR(255) NOT NULL,
      avatar_url TEXT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS chats (
      id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      user_id INT UNSIGNED NULL,
      title VARCHAR(255) NOT NULL DEFAULT 'New chat',
      mode ENUM('chat', 'deep_research', 'codex') NOT NULL DEFAULT 'chat',
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      INDEX idx_chats_user_updated (user_id, updated_at)
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS conversations (
      id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      chat_id INT UNSIGNED NULL,
      role ENUM('user', 'assistant') NOT NULL,
      content MEDIUMTEXT NOT NULL,
      mode ENUM('chat', 'deep_research', 'codex') NOT NULL DEFAULT 'chat',
      sources_json MEDIUMTEXT NULL,
      token_count INT UNSIGNED NOT NULL DEFAULT 0,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_conversations_chat_id (chat_id, id)
    )
  `);

  const [cols] = await pool.query(
    `SELECT COLUMN_NAME, DATA_TYPE
     FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'conversations'`,
  );

  const existingCols = new Map(
    cols.map(c => [c.COLUMN_NAME.toLowerCase(), c.DATA_TYPE.toLowerCase()]),
  );

  if (!existingCols.has('chat_id')) {
    await pool.query(
      `ALTER TABLE conversations ADD COLUMN chat_id INT UNSIGNED NULL AFTER id`,
    );
  }
  if (!existingCols.has('mode')) {
    await pool.query(
      `ALTER TABLE conversations ADD COLUMN mode ENUM('chat', 'deep_research', 'codex') NOT NULL DEFAULT 'chat' AFTER content`,
    );
  }
  if (!existingCols.has('sources_json')) {
    await pool.query(
      `ALTER TABLE conversations ADD COLUMN sources_json MEDIUMTEXT NULL AFTER mode`,
    );
  }
  if (existingCols.get('content') === 'text') {
    await pool.query(
      `ALTER TABLE conversations MODIFY COLUMN content MEDIUMTEXT NOT NULL`,
    );
  }

  // Migrate any legacy flat conversations without a chat_id into a default chat
  const [orphans] = await pool.query(
    `SELECT id FROM conversations WHERE chat_id IS NULL LIMIT 1`,
  );
  if (orphans.length > 0) {
    const [chatInsert] = await pool.query(
      `INSERT INTO chats (user_id, title, mode) VALUES (NULL, 'Previous chat', 'chat')`,
    );
    await pool.query(
      `UPDATE conversations SET chat_id = ? WHERE chat_id IS NULL`,
      [chatInsert.insertId],
    );
  }
}
