-- エディタで画面・部品の束を整理するための情報（#999）。タグ・公開期間・アーカイブ。エディタだけが使い、配信には出さない。
-- 札（screens の行）ごとに 1 行。札を消すとこの行も消す。公開期間は表示と絞り込みのためだけで、配信は見ない。
CREATE TABLE entry_meta (
  app TEXT NOT NULL DEFAULT 'default',
  name TEXT NOT NULL,
  -- タグの JSON の配列（文字列。付けた順）
  tags TEXT NOT NULL DEFAULT '[]',
  -- 公開期間の始まり・終わり（UTC の ISO 8601、toISOString の形。NULL は決めていない）。形をそろえているので文字列で比べられる
  starts_at TEXT,
  ends_at TEXT,
  -- アーカイブした時刻（NULL ならアーカイブしていない）
  archived_at TEXT,
  actor TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (app, name),
  CHECK (starts_at IS NULL OR ends_at IS NULL OR starts_at <= ends_at)
);
