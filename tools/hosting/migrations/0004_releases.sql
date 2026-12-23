-- リリース（#719）。いくつかの札（画面・テーマ・アプリの骨格）の公開をまとめて 1 回で行い、まとめて戻すための記録。
-- 札の張り替えそのものは screens と events に今までどおり書き、ここには「どの札をどの版からどの版へ動かしたか」だけを置く。
CREATE TABLE releases (
  id TEXT PRIMARY KEY,
  app TEXT NOT NULL DEFAULT 'default',
  -- publish: まとめて公開した。rollback: 別のリリースをまとめて戻した（reverts がそのリリース）
  kind TEXT NOT NULL CHECK (kind IN ('publish', 'rollback')),
  note TEXT NOT NULL DEFAULT '',
  reverts TEXT REFERENCES releases(id),
  -- このリリースを戻したリリース（戻せるのは 1 回だけ）
  reverted_by TEXT REFERENCES releases(id),
  actor TEXT NOT NULL,
  at TEXT NOT NULL
);
CREATE INDEX releases_by_time ON releases (app, at);

-- リリースで動かした札。hash・previous_hash が NULL なのは「公開していない」（初めて公開した札を戻すと、公開をやめる）。
CREATE TABLE release_entries (
  release_id TEXT NOT NULL REFERENCES releases(id),
  name TEXT NOT NULL,
  hash TEXT REFERENCES blobs(hash),
  previous_hash TEXT REFERENCES blobs(hash),
  PRIMARY KEY (release_id, name)
);

-- まとめての公開・戻すの途中で、条件に合わない札が 1 つでもあれば、NOT NULL の違反でトランザクションごと取り消すための表。
-- 行は同じトランザクションの中で消すので、いつも空。
CREATE TABLE release_guard (
  ok INTEGER NOT NULL
);
