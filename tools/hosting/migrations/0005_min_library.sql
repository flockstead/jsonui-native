-- 中身ごとに、読めるライブラリの一番古い版（#1068。tools/editor の release-library.ts が能力表の since から出す）。
-- 配信は X-JsonUI-Library-Version を送るアプリに、これより古いライブラリなら読める一番新しい公開済みの版を返す。
-- この列より前に置いた中身は NULL で、最初の版（0.1.0）として扱う（その頃の能力はどれも since 0.1.0）。
ALTER TABLE blobs ADD COLUMN min_library TEXT;

-- 画面を消したときの、それまでの履歴の最後（events.id）。同じ名前で作り直した画面の古いライブラリ向けの版は、これより後の
-- 公開・巻き戻しからだけ選ぶ（消した画面の中身を端末へ黙って配らない。管理者が選ぶ巻き戻しは前の履歴も使える）。
CREATE TABLE screen_deletions (
  app TEXT NOT NULL DEFAULT 'default',
  name TEXT NOT NULL,
  last_event INTEGER NOT NULL,
  PRIMARY KEY (app, name)
);
