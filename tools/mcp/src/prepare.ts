// 取り込む前にページを整える、ページの中で動かす関数（#1038）。Playwright の evaluate に文字列で渡すので、外の名前を使わない。
// 実在のページを一括で取り込んで詰めた手順（リポジトリ外の道具）を、MCP の道具に移したもの。どれもページの見た目の「最初の形」に寄せるため。

/**
 * 配送先・クッキー・会員登録などの窓を閉じる。窓や帯（固定の層・dialog）の中の「閉じる・同意・いいえ」のボタンを押す。
 * ページを移る a（# 以外の href）は押さない。押したものの名前を返す。
 */
export function clickDismissButtons(): string[] {
  const out: string[] = [];
  const visible = (el: Element): boolean => {
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && cs.visibility !== "hidden" && cs.display !== "none" && Number(cs.opacity) > 0.05;
  };
  const inLayer = (el: Element): boolean => {
    for (let e: Element | null = el; e !== null && e !== document.body; e = e.parentElement) {
      const cs = getComputedStyle(e);
      if (cs.position === "fixed" || cs.position === "sticky" || e.matches("dialog,[role=dialog],[role=alertdialog],[aria-modal=true]")) return true;
    }
    return false;
  };
  const label =
    /^(?:×|✕|✖|x|close|閉じる|とじる|dismiss|no thanks|いいえ|accept( all)?( cookies)?|同意(する)?|すべて(に)?同意|すべて許可|allow all|ok|got it|reject( all)?|decline|拒否(する)?|continue|stay|このまま|続ける)$/i;
  for (const el of Array.from(document.querySelectorAll<HTMLElement>("button,a,[role=button],input[type=button],input[type=submit]"))) {
    if (!visible(el) || !inLayer(el)) continue;
    const aria = (el.getAttribute("aria-label") ?? el.getAttribute("title") ?? "").trim();
    const text = (el.innerText || (el as HTMLInputElement).value || "").trim().replace(/\s+/g, " ");
    const href = el.getAttribute("href");
    if (href !== null && !href.startsWith("#") && !href.startsWith("javascript")) continue;
    const className = typeof el.className === "string" ? el.className : "";
    if (label.test(text) || /close|閉じる|dismiss/i.test(aria) || (text === "" && /close|modal__close|popup__close|drawer__close/i.test(className))) {
      try {
        el.click();
        out.push(aria || text || className.slice(0, 40));
      } catch {
        // 押せないボタンは飛ばす。
      }
    }
  }
  for (const d of Array.from(document.querySelectorAll<HTMLDialogElement>("dialog[open]"))) {
    try {
      d.close();
      out.push("dialog");
    } catch {
      // 閉じられない dialog は次の手順で隠す。
    }
  }
  return out;
}

/**
 * 閉じても残った、窓の 4 割以上を覆う手前の固定の層（z-index が正か dialog で、色か文字のあるもの）を隠す。
 * 背景として敷いた固定の層・透明な受け皿は残す。スクロールを止めた html・body も戻す。隠したものの名前を返す。
 */
export function hideCoveringLayers(): string[] {
  const out: string[] = [];
  const vw = innerWidth;
  const vh = innerHeight;
  for (const el of Array.from(document.querySelectorAll<HTMLElement>("body *"))) {
    const cs = getComputedStyle(el);
    if (cs.position !== "fixed" || cs.display === "none" || cs.visibility === "hidden") continue;
    const r = el.getBoundingClientRect();
    const w = Math.max(0, Math.min(r.right, vw) - Math.max(r.left, 0));
    const h = Math.max(0, Math.min(r.bottom, vh) - Math.max(r.top, 0));
    if (w * h < vw * vh * 0.4 || Number(cs.opacity) < 0.05) continue;
    if (!(Number(cs.zIndex) > 0) && !el.matches("dialog,[role=dialog],[role=alertdialog],[aria-modal=true]")) continue;
    const bg = cs.backgroundColor;
    const painted = !(bg === "transparent" || /rgba\(.*,\s*0\)$/.test(bg)) || el.innerText.trim().length > 0;
    if (!painted) continue;
    el.style.setProperty("display", "none", "important");
    out.push((el.id ? "#" + el.id : "") + "." + (typeof el.className === "string" ? el.className : "").split(/\s+/).slice(0, 2).join("."));
  }
  for (const e of [document.documentElement, document.body]) {
    if (e === null) continue;
    const cs = getComputedStyle(e);
    if (cs.overflow === "hidden" || cs.overflowY === "hidden") e.style.setProperty("overflow", "visible", "important");
  }
  return out;
}

/** 下まで送る位置（CSS の px）の並び。遅れて読む中身（loading="lazy" の画像・見えたら入る商品の列）を出すため、Node の側で 1 つずつ送って待つ。 */
export function scrollStops(): number[] {
  const stops: number[] = [];
  const height = Math.min(document.documentElement.scrollHeight, 40000);
  for (let y = 0; y <= height; y += 700) stops.push(y);
  return stops;
}

/**
 * カルーセルの自動送りなどが読み取りの間に進まないよう、ページのタイマーと rAF を止め、CSS の動きを終わった形にする
 * （無限に繰り返す動きは止める）。止めたタイマーの数を返す。
 */
export function freezeMotion(): number {
  // ページの中（ブラウザ）で動く関数。node の型では setTimeout が Timeout を返すが、ブラウザでは数。
  const last = setTimeout(() => undefined, 0) as unknown as number;
  // ページが setTimeout を差し替えて大きな数を返しても止まるよう、消す数を切る。
  const end = Math.min(typeof last === "number" && Number.isFinite(last) ? last : 0, 100000);
  for (let i = 0; i <= end; i++) {
    clearTimeout(i);
    clearInterval(i);
  }
  window.requestAnimationFrame = () => 0;
  for (const a of document.getAnimations()) {
    try {
      a.finish();
    } catch {
      try {
        a.pause();
      } catch {
        // 止められない動きはそのまま読む。
      }
    }
  }
  return last;
}

/**
 * 窓の外へ引っ込めた固定の層（カートの引き出し・小窓）と visibility: hidden の固定の層を隠す。
 * 描いた窓では見えていないが、ページ全体を読むと窓が広がって中に入り、開いたまま写るため。
 */
export function hideOffscreenLayers(): string[] {
  const out: string[] = [];
  const vw = innerWidth;
  const vh = innerHeight;
  for (const el of Array.from(document.querySelectorAll<HTMLElement>("body *"))) {
    const cs = getComputedStyle(el);
    if (cs.position !== "fixed" || cs.display === "none") continue;
    const r = el.getBoundingClientRect();
    const outside = r.width > 0 && r.height > 0 && (r.top >= vh - 1 || r.bottom <= 1 || r.left >= vw - 1 || r.right <= 1);
    if (!outside && cs.visibility !== "hidden") continue;
    // hidden の層の中で visibility: visible に戻した子（浮かせたボタンなど）があれば見えているので残す。
    if (!outside && Array.from(el.querySelectorAll("*")).some((c) => getComputedStyle(c).visibility === "visible")) continue;
    el.style.setProperty("display", "none", "important");
    out.push((el.id ? "#" + el.id : "") + "." + (typeof el.className === "string" ? el.className : "").split(/\s+/).slice(0, 2).join("."));
  }
  return out;
}

/**
 * 画像の読み込みを待つ。遅れて読む画像も先に読ませる。ページのタイマーを使わない（JS を止めたページではタイマーが動かない）ので、
 * 上限は呼ぶ側（Node）で切る。
 */
export async function decodeImages(): Promise<void> {
  const images = Array.from(document.images);
  for (const img of images) img.loading = "eager";
  await Promise.all(images.map((img) => (img.complete ? null : img.decode().catch(() => null))));
}
