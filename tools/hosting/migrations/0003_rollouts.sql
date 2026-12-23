-- 段階的な公開（#223）。画面ごとに、公開中の版とは別の「試す版」を 1 つだけ持ち、条件に合う端末にだけ配信する。
-- 公開・巻き戻し・画面を消すと、この行も消える（試す版を公開に上げたら、全員に公開中の版として届く）。
CREATE TABLE rollouts (
  app TEXT NOT NULL DEFAULT 'default',
  name TEXT NOT NULL,
  hash TEXT NOT NULL REFERENCES blobs(hash),
  percent INTEGER NOT NULL CHECK (percent BETWEEN 1 AND 100),
  -- この版以上のアプリにだけ返す（NULL なら版を見ない）
  min_app_version TEXT,
  -- 返す OS を , で並べたもの（NULL なら OS を見ない）
  platforms TEXT,
  actor TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (app, name)
);
