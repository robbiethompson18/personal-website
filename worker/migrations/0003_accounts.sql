-- Accounts, nested replies and votes. Anonymous comments stay (user_id NULL); see
-- worker/CLAUDE.md for the rules around them.

CREATE TABLE users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  username      TEXT NOT NULL UNIQUE COLLATE NOCASE,
  email         TEXT UNIQUE COLLATE NOCASE, -- verified only; trimmed, lowercased. NULL: no login link or reset
  password_hash TEXT,                       -- NULL: login-link-only account
  created       TEXT NOT NULL,              -- UTC, ISO 8601
  admin         INTEGER NOT NULL DEFAULT 0,
  banned        INTEGER NOT NULL DEFAULT 0  -- set by hand with wrangler d1 execute
);
-- Robbie's account exists from the start so nobody else can register his name first. He
-- logs in with a login link to NOTIFY_EMAIL and can set a password afterwards.
INSERT INTO users (username, email, created, admin)
  VALUES ('Robbie', 'robbiethompson2018@gmail.com', '2026-11-29T00:00:00.000Z', 1);

CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY, -- hex SHA-256 of the cookie value; the raw token is never stored
  user_id    INTEGER NOT NULL REFERENCES users(id),
  created    TEXT NOT NULL,
  expires    TEXT NOT NULL
) WITHOUT ROWID;

CREATE TABLE login_links (
  token_hash TEXT PRIMARY KEY, -- hex SHA-256 of the token in the emailed link
  email      TEXT NOT NULL,    -- trimmed and lowercased, like users.email
  -- NULL: a login link. Set: confirms this user's signup email; users.email is only set
  -- when it is redeemed, so nobody can claim an address they can't read.
  user_id    INTEGER REFERENCES users(id),
  expires    TEXT NOT NULL     -- 30 minutes; deleted on use
) WITHOUT ROWID;

CREATE TABLE votes (
  comment_id INTEGER NOT NULL REFERENCES comments(id),
  user_id    INTEGER NOT NULL REFERENCES users(id),
  value      INTEGER NOT NULL CHECK (value IN (-1, 1)),
  PRIMARY KEY (comment_id, user_id)
) WITHOUT ROWID;

ALTER TABLE comments ADD COLUMN parent_id INTEGER REFERENCES comments(id); -- NULL: top level
ALTER TABLE comments ADD COLUMN user_id INTEGER REFERENCES users(id);     -- NULL: anonymous
ALTER TABLE comments ADD COLUMN score INTEGER NOT NULL DEFAULT 0;         -- cached SUM(votes.value)
ALTER TABLE comments ADD COLUMN edited TEXT;                              -- UTC ISO of the last edit
ALTER TABLE comments ADD COLUMN deleted INTEGER NOT NULL DEFAULT 0;       -- soft delete; name and body ''

