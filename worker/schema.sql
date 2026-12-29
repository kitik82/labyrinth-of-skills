-- Cloudflare D1 schema for Labyrinth of Skills (shared leaderboard + IP-hashed rate limiting)
CREATE TABLE IF NOT EXISTS leaderboard (
  name_key TEXT PRIMARY KEY,
  display_name TEXT NOT NULL,
  max_floor INTEGER NOT NULL CHECK (max_floor >= 1 AND max_floor <= 100),
  difficulty TEXT NOT NULL DEFAULT 'true',
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_leaderboard_rank
  ON leaderboard (max_floor DESC, updated_at ASC, display_name ASC);

CREATE TABLE IF NOT EXISTS rate_limits (
  bucket TEXT PRIMARY KEY,
  window_start INTEGER NOT NULL,
  count INTEGER NOT NULL
);
