-- AI plan builder: per-user daily count of AI requests, so the Gemini free quota can't be used up by accident.
CREATE TABLE ai_usage (
  user_id  TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day      TEXT NOT NULL,              -- 'YYYY-MM-DD' (UTC)
  count    INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, day)
);
