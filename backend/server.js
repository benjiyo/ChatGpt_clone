import 'dotenv/config';
import app from './src/app.js';
import pool from './src/config/db.js';
import { ensureSchema } from './src/config/initSchema.js';

const PORT = process.env.PORT || 3777;

try {
  await pool.query('SELECT 1');
  console.log('MySQL connected');
  await ensureSchema();
  console.log('Database schema verified');
} catch (err) {
  console.error('Database startup failed:', err.message);
  process.exit(1);
}

app.listen(PORT, () => console.log(`Server running on http://localhost:${PORT}`));
