-- エディタのキャンバスに置いた画面の枠の位置（エディタだけが使う。配信には出さない）。
-- 画面ごとに 1 行なので、別の人が別の画面を動かしても互いに上書きしない。
CREATE TABLE board_positions (
  app TEXT NOT NULL DEFAULT 'default',
  name TEXT NOT NULL,
  x REAL NOT NULL,
  y REAL NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (app, name)
);
