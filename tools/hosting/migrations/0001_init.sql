-- 画面ドキュメントの中身（版ごとに不変。中身の sha256 が名前）。
CREATE TABLE blobs (
  hash TEXT PRIMARY KEY,
  body TEXT NOT NULL,
  version INTEGER NOT NULL,
  size INTEGER NOT NULL,
  created_at TEXT NOT NULL
);

-- 画面ごとの「下書き」と「公開中」の札。app は複数のアプリを扱うときのための列で、今は 'default' だけ。
CREATE TABLE screens (
  app TEXT NOT NULL DEFAULT 'default',
  name TEXT NOT NULL,
  draft_hash TEXT REFERENCES blobs(hash),
  published_hash TEXT REFERENCES blobs(hash),
  updated_at TEXT NOT NULL,
  PRIMARY KEY (app, name)
);

-- 誰がいつ何をしたかの履歴。巻き戻しの行き先は、ここで公開されたことのある版に限る。
CREATE TABLE events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  app TEXT NOT NULL DEFAULT 'default',
  name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('draft', 'publish', 'rollback')),
  hash TEXT NOT NULL REFERENCES blobs(hash),
  actor TEXT NOT NULL,
  at TEXT NOT NULL
);
CREATE INDEX events_by_screen ON events (app, name, id);
CREATE INDEX events_by_hash ON events (hash, kind);

-- 下書きを読むためのプレビュー用トークン。元の値は持たず、sha256 だけを置く。
CREATE TABLE preview_tokens (
  token_hash TEXT PRIMARY KEY,
  expires_at TEXT NOT NULL,
  created_by TEXT NOT NULL
);
