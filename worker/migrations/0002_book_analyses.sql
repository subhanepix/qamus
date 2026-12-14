-- Global shared grammar cache for fixed-curriculum texts (Qalam Web Option 1).
CREATE TABLE IF NOT EXISTS book_analyses (
  cache_key TEXT PRIMARY KEY,
  book_id TEXT NOT NULL,
  page INTEGER NOT NULL,
  token_idx INTEGER NOT NULL,
  word TEXT NOT NULL,
  harness_v TEXT NOT NULL,
  preset TEXT NOT NULL,
  model_id TEXT NOT NULL,
  analysis_json TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_book_analyses_page ON book_analyses(book_id, page);

-- User-submitted error/uncertainty flags for harness iteration.
CREATE TABLE IF NOT EXISTS analysis_flags (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  cache_key TEXT NOT NULL,
  book_id TEXT NOT NULL,
  page INTEGER NOT NULL,
  token_idx INTEGER NOT NULL,
  word TEXT NOT NULL,
  sentence TEXT NOT NULL,
  analysis_json TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_analysis_flags_created ON analysis_flags(created_at DESC);
