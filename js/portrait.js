// 小克的臉：只把影片裡真實的畫面排在一起、淡入淡出，不改她的五官。
const W = 720, H = 1280;
const BASE = {
  calm: "img/faces/calm.webp", smile: "img/faces/smile.webp", think: "img/faces/think.webp",
  tender: "img/faces/tender.webp", shy: "img/faces/shy.webp", oh: "img/talk/24.webp"
};
// 說話那一段的連續畫面。前段是平常說話，後段是帶笑說話。
const TALK = Array.from({ length: 21 }, (_, i) => `img/talk/${String(i * 2).padStart(2, "0")}.webp`);
// 兩段各自在頭部穩定的範圍裡來回，不會滑過中間轉頭的畫面。
const PLAIN = { rest: 0, open: 9 };
const SMILY = { rest: 20, open: 16 };
const TICK = 1000 / 24;

export class Portrait {
  constructor(canvas, extra, { loadImage, now, raf }) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.extra = extra || {};
    this.loadImage = loadImage; this.now = now; this.raf = raf;
    this.img = {}; this.talk = [];
    this.face = "smile"; this.talking = false; this.smily = false;
    this.pos = 0; this.level = 0; this.wantSmily = false;
    this.volume = () => 0;
    this.back = canvas.ownerDocument.createElement("canvas");
    this.back.width = W; this.back.height = H;
    this.fadeStart = -1e9; this.fadeMs = 1; this.lastTick = 0; this.drawn = "";
  }

  async load() {
    const get = async (src) => { try { return await this.loadImage(src); } catch { return null; } };
    this.img.smile = await get(BASE.smile);
    this.paint(true);
    await Promise.all(Object.keys(BASE).map(async (k) => { this.img[k] ||= await get(BASE[k]); }));
    this.talk = (await Promise.all(TALK.map(get))).filter(Boolean);
    this.loop();
    // 之後放進資料夾的新表情，有就用，沒有就算了
    for (const key of Object.keys(this.extra)) {
      for (const ext of ["jpg", "png", "webp"]) {
        const im = await get(`img/faces/${key}.${ext}`);
        if (im) { this.img[key] = im; break; }
      }
    }
  }

  resolve(key) {
    if (this.img[key]) return key;
    const f = this.extra[key]?.fallback;
    return this.img[f] ? f : (this.img[key === "calm" ? "calm" : "smile"] ? "smile" : "calm");
  }

  hasOwnPicture(key) { return Boolean(this.img[key]); }

  show(key, ms = 520) {
    const face = this.resolve(key);
    if (!this.talking && face === this.face) return;
    this.startFade(ms);
    this.talking = false; this.face = face;
  }

  speak(smily, ms = 320) {
    if (!this.talk.length) return;
    this.wantSmily = smily;
    if (this.talking) return;      // 講到一半不硬切，等嘴巴閉上再換
    this.startFade(ms);
    this.talking = true; this.smily = smily;
    this.pos = (smily ? SMILY : PLAIN).rest;
    this.level = 0;
  }

  startFade(ms) {
    const b = this.back.getContext("2d");
    b.drawImage(this.canvas, 0, 0, W, H);
    this.fadeStart = this.now(); this.fadeMs = ms; this.drawn = "";
  }

  step() {
    if (!this.talking) return;
    if (this.wantSmily !== this.smily && this.level < 0.08 && this.now() - this.fadeStart > this.fadeMs) {
      this.startFade(320);
      this.smily = this.wantSmily; this.pos = (this.smily ? SMILY : PLAIN).rest;
    }
    const set = this.smily ? SMILY : PLAIN;
    const v = Math.max(0, Math.min(1, this.volume()));
    this.level += (v - this.level) * (v > this.level ? 0.5 : 0.35);
    const goal = set.rest + (set.open - set.rest) * Math.min(1, this.level * 1.25);
    const max = 2.2, d = goal - this.pos;
    this.pos += Math.max(-max, Math.min(max, d));
    this.pos = Math.max(0, Math.min(this.talk.length - 1, this.pos));
  }

  put(im, key) {
    const a = this.extra[key] || {}, z = a.zoom || 1;
    const iw = im.naturalWidth || im.width, ih = im.naturalHeight || im.height;
    const s = Math.max(W / iw, H / ih) * z;
    this.ctx.drawImage(im, (W - iw * s) / 2 + (a.x || 0) * W / 100, (H - ih * s) / 2 + (a.y || 0) * H / 100, iw * s, ih * s);
  }

  paint(force) {
    const t = Math.min(1, (this.now() - this.fadeStart) / this.fadeMs);
    const at = Math.round(this.pos * 4) / 4;
    const id = (this.talking ? `t${at}` : this.face) + (t < 1 ? `@${t}` : "");
    if (!force && id === this.drawn) return;
    this.drawn = id;
    const c = this.ctx;
    c.globalAlpha = 1;
    if (this.talking) {
      const lo = Math.floor(at), mix = at - lo;
      c.drawImage(this.talk[lo], 0, 0, W, H);
      if (mix && this.talk[lo + 1]) { c.globalAlpha = mix; c.drawImage(this.talk[lo + 1], 0, 0, W, H); }
    } else if (this.img[this.face]) this.put(this.img[this.face], this.face);
    if (t < 1) { c.globalAlpha = 1 - t; c.drawImage(this.back, 0, 0, W, H); }
    c.globalAlpha = 1;
  }

  loop() {
    const run = () => {
      const n = this.now();
      if (n - this.lastTick >= TICK - 2) { this.lastTick = n; this.step(); this.paint(); }
      this.raf(run);
    };
    this.raf(run);
  }
}
