-- プレビュー用トークンもアプリごとに分ける（1 つの D1 で別々のアプリの画面を持つとき、ほかのアプリの下書きを読めないように。#1642）。
ALTER TABLE preview_tokens ADD COLUMN app TEXT NOT NULL DEFAULT 'default';
