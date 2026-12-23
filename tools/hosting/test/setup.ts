// node --test は、テストのファイルごとの子のプロセスから結果を stdout 越しに v8 の直列化で親へ渡す。
// テストの中の console.info（API の記録）が同じ stdout に混ざると、親が読み違えて
// 「Unable to deserialize cloned data」で落ちることがある（#428。ログが多いほど起きやすい）。
// テストの間だけ stdout に書く console を stderr に向ける。記録はそのまま見える。
console.log = console.error;
console.info = console.error;
console.debug = console.error;
