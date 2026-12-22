-- Link users to their stable Google account id ("sub" claim), which never changes even if the email does.
ALTER TABLE users ADD COLUMN google_sub TEXT;
CREATE UNIQUE INDEX idx_users_google_sub ON users(google_sub);
CREATE INDEX idx_sessions_expires ON sessions(expires_at);
