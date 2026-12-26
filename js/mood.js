// 從字幕文字猜表情：比對關鍵字，最長的字詞優先，一樣長就取後面出現的。
export function readMood(text, table) {
  let best = null;
  for (const [mood, words] of Object.entries(table || {})) {
    for (const w of words) {
      const at = text.lastIndexOf(w);
      if (at < 0) continue;
      if (!best || w.length > best.len || (w.length === best.len && at > best.at)) best = { mood, len: w.length, at };
    }
  }
  return best ? best.mood : null;
}

// 只有簡體才會出現的常用字。看到才載入簡轉繁，平常不用下載。
const SIMPLIFIED = /[们这说对时会来个为过还没发现让问题觉话开关见听谢应该样经实认识长间门车东书买卖钱涨仓势图转进远边达运动离难写给绝红纸细练结总乐战场块坏声处备复够头奖妈孙学宁宝实审宫宽宾寻导将尔层岁岛币师带帮广庆库归录彻忆忧怀态怜恋恶恼惊惯戏户执扩扫扬择护报拥]/;
let convert = null, loading = null;
export function toTraditional(text, onReady) {
  if (convert) return convert(text);
  if (!SIMPLIFIED.test(text)) return text;
  loading ||= import("./cn2t.js").then((m) => { convert = m.convert; }).catch(() => { loading = null; });
  loading.then(() => { if (convert && onReady) onReady(); });
  return text;
}
