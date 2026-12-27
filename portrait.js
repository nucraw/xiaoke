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
// 有這兩段短片就用真的影片；沒有就用上面的圖。
const CLIPS = { idle: "video/idle.mp4", talk: "video/talk.mp4" };

export class Portrait {
  constructor(canvas, extra, { loadImage, loadClip, now, raf, still }) {
    this.canvas = canvas; this.still = still;
    this.ctx = canvas.getContext("2d");
    this.extra = extra || {};
    this.loadImage = loadImage; this.loadClip = loadClip; this.clips = null; this.clip = "idle"; this.quietAt = 0; this.live = false; this.nudgeAt = 0;
    this.now = now; this.raf = raf;
    this.img = {}; this.talk = [];
    this.face = "smile"; this.talking = false; this.smily = false;
    this.pos = 0; this.level = 0; this.wantSmily = false;
    this.volume = () => 0;
    this.back = canvas.ownerDocument.createElement("canvas");
    this.back.width = W; this.back.height = H;
    this.fadeStart = -1e9; this.fadeMs = 1; this.lastTick = 0; this.drawn = "";
  }

  async load() {
    if (this.still) {   // 靜態版：從頭到尾只有一張照片
      try { this.img.smile = await this.loadImage(BASE.smile); } catch { return; }
      this.face = "smile"; this.fadeMs = 0; this.fadeStart = -1e9; this.paint(true); return;
    }
    if (this.loadClip) {
      // 影片一開始就掛上，還沒載好以前先顯示圖；任何一段壞掉就整組改用圖
      const drop = () => { this.clips = null; this.live = false; this.drawn = ""; };
      this.clips = { idle: this.loadClip(CLIPS.idle, drop), talk: this.loadClip(CLIPS.talk, drop) };
      this.wake();
    }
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

  start(v) { const p = v.play?.(); p?.catch?.(() => {}); }

  // 手機可能要在按下按鈕的當下才准播影片，所以打電話時會再叫一次
  wake() { if (this.clips) this.start(this.clips[this.clip]); if (this.clips && !this.live) this.start(this.clips.talk); }

  // 兩段都有畫面就改用影片，之後不再退回圖，免得卡一下就閃回照片
  clipsReady() {
    if (!this.clips) return false;
    if (!this.live && this.clips.idle.readyState >= 2 && this.clips.talk.readyState >= 2) {
      this.live = true; this.startFade(200);
      this.rewind(this.clips[this.clip === "idle" ? "talk" : "idle"]);
    }
    return this.live;
  }

  // 沒在用的那段停在第一格等著；兩段第一格是同一張臉，接過去才不會有疊影
  rewind(v) { v.pause?.(); try { v.currentTime = 0; } catch { /* 下次再倒帶 */ } }

  resolve(key) {
    if (this.img[key]) return key;
    const f = this.extra[key]?.fallback;
    return this.img[f] ? f : (this.img[key === "calm" ? "calm" : "smile"] ? "smile" : "calm");
  }

  hasOwnPicture(key) { return Boolean(this.img[key]); }

  show(key, ms = 110) {
    if (this.still) return;
    if (this.live) { this.talking = false; this.face = this.resolve(key); return; }
    const face = this.resolve(key);
    if (!this.talking && face === this.face) return;
    this.startFade(ms);
    this.talking = false; this.face = face;
  }

  speak(smily, ms = 110) {
    if (this.still) return;
    if (this.live) { this.talking = true; return; }
    if (!this.talk.length) return;
    smily = false;                 // 帶笑那組背景和頭的位置不同，講話時不切過去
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
    if (this.clipsReady()) {
      // 真的有聲音才動嘴，句子中間停頓就回到安靜的那段
      const n = this.now();
      if (this.talking && this.volume() > 0.06) this.quietAt = n + 550;
      const want = this.talking && n < this.quietAt ? "talk" : "idle";
      if (want !== this.clip) {
        const old = this.clips[this.clip];
        this.startFade(150); this.clip = want;
        this.start(this.clips[want]); this.rewind(old);
      } else if (this.clips[want].paused && n > this.nudgeAt) {
        this.nudgeAt = n + 1000; this.start(this.clips[want]);   // 開麥克風或切出去時手機會把影片停掉
      }
      return;
    }
    if (!this.talking) return;
    if (this.wantSmily !== this.smily && this.level < 0.08 && this.now() - this.fadeStart > this.fadeMs) {
      this.startFade(320);
      this.smily = this.wantSmily; this.pos = (this.smily ? SMILY : PLAIN).rest;
    }
    const set = this.smily ? SMILY : PLAIN;
    const v = Math.max(0, Math.min(1, this.volume()));
    this.level += (v - this.level) * (v > this.level ? 0.7 : 0.5);
    const goal = set.rest + (set.open - set.rest) * Math.min(1, this.level * 1.8);
    const max = 3.2, d = goal - this.pos;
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
    const live = this.clipsReady();
    if (live && this.clips[this.clip].readyState < 2) return;   // 還沒有新畫面就留著上一格
    const id = live ? `v${this.now()}` : (this.talking ? `t${at}` : this.face) + (t < 1 ? `@${t}` : "");
    if (!force && id === this.drawn) return;
    this.drawn = id;
    const c = this.ctx;
    c.globalAlpha = 1;
    if (live) {
      const v = this.clips[this.clip], s = Math.max(W / v.videoWidth, H / v.videoHeight);
      c.drawImage(v, (W - v.videoWidth * s) / 2, (H - v.videoHeight * s) / 2, v.videoWidth * s, v.videoHeight * s);
    } else if (this.talking) {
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
