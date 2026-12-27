import { Portrait } from "./portrait.js?v=4";
import { readMood, toTraditional } from "./mood.js";
import { explain, farewell } from "./messages.js";

const PASS_KEY = "xiaoke-pass", CC_KEY = "xiaoke-captions";
const STATUS = { idle: "小克", connecting: "接通中", reconnecting: "重新連線中", listening: "在聽你說", thinking: "想一下", speaking: "說話中" };

const fail = (code, statusCode) => Object.assign(new Error(code), { code, statusCode });

export function boot(env = {}) {
  const win = env.window || window, doc = win.document;
  const cfg = { extraFaces: {}, herWords: {}, yourWords: {}, ...(win.XIAOKE || {}) };
  const loadSdk = env.loadSdk || (() => import("./fish-sdk.js"));
  const loadDemo = env.loadDemo || (() => import("./demo.js"));
  const $ = (id) => doc.getElementById(id);
  const ui = Object.fromEntries(["statusText", "clock", "you", "her", "notice", "noticeText", "demoBtn", "door", "pass", "main", "mainText", "mute", "cc"].map((k) => [k, $(k)]));
  const now = () => win.performance.now();
  const store = {
    get(k) { try { return win.localStorage.getItem(k); } catch { return null; } },
    set(k, v) { try { v === null ? win.localStorage.removeItem(k) : win.localStorage.setItem(k, v); } catch { /* 無痕模式：不記就好 */ } }
  };

  const portrait = new Portrait($("portrait"), cfg.extraFaces, {
    still: true, now, raf: (f) => win.requestAnimationFrame(f),
    loadImage: env.loadImage || ((src) => new Promise((ok, no) => {
      const im = new win.Image(); im.decoding = "async";
      im.onload = () => ok(im); im.onerror = () => no(new Error(src)); im.src = src;
    })),
    loadClip: env.loadClip || ((src, onFail) => {
      const v = doc.createElement("video");
      v.muted = true; v.loop = true; v.playsInline = true; v.preload = "auto";
      v.setAttribute("muted", ""); v.setAttribute("playsinline", "");
      v.style.cssText = "position:fixed;left:0;top:0;width:2px;height:2px;opacity:.01;pointer-events:none";
      v.onerror = () => { v.remove(); onFail(); };
      v.src = src; doc.body.append(v); v.load();
      return v;
    })
  });
  const pictures = portrait.load();

  let call = null;      // 目前這通電話；每通一個新物件，舊的回呼就不會影響新的
  let sdkReady = null;
  const warm = () => (sdkReady ||= loadSdk().catch((e) => { sdkReady = null; throw e; }));
  if (cfg.doorUrl || cfg.agentId) warm().catch(() => {});

  // ---------- 畫面 ----------
  function setState(s) {
    doc.body.dataset.state = s;
    ui.statusText.textContent = STATUS[s];
  }
  function setInCall(on) {
    doc.body.dataset.incall = on ? "yes" : "no";
    ui.mainText.textContent = on ? "掛斷" : "打給小克";
    ui.main.setAttribute("aria-label", on ? "掛斷" : "打給小克");
    ui.clock.hidden = !on;
    if (on) ui.clock.textContent = "0:00";
    if (!on) setMuteLook(false);
  }
  function setMuteLook(m) {
    ui.mute.setAttribute("aria-pressed", String(m));
    ui.mute.lastElementChild.textContent = m ? "已靜音" : "靜音";
  }
  function say(text, offerDemo) {
    ui.notice.hidden = !text; ui.noticeText.textContent = text || "";
    ui.demoBtn.hidden = !offerDemo;
  }
  const raw = { you: "", her: "" };
  function caption(who, text) {
    raw[who] = text;
    const t = toTraditional(text, () => caption(who, raw[who])).trim();
    const el = ui[who];
    el.hidden = !t;
    const small = win.innerHeight < 620;
    el.textContent = who === "you" ? tail(t, small ? 14 : 18) : tail(t, small ? 26 : 30);
    return t;
  }
  // 太長時只留最後幾句，字才不會擋到臉
  function tail(t, max) {
    if (t.length <= max) return t;
    const cut = t.slice(-max), m = cut.search(/[。！？!?，,、\s]/);
    return "…" + (m >= 0 && m < max / 2 ? cut.slice(m + 1) : cut).trim();
  }
  const length = (c) => {
    if (!c?.since) return "";
    const s = Math.round((now() - c.since) / 1000);
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
  };

  // ---------- 表情 ----------
  const SMILY = new Set(["smile", "laugh", "smug"]);
  function look(c) {
    if (c !== call) return;
    const t = now();
    if (c.mode === "speaking") {
      // 講話時只動嘴，不換成別張臉；表情留到這句講完再出現
      portrait.speak(SMILY.has(c.mood));
    } else if (c.mode === "thinking") {
      portrait.show(c.yourMood || "calm");
    } else {
      // 剛說完，表情多留一下再回到聽的樣子
      portrait.show(c.faceUntil > t ? c.mood : c.yourMood || "calm");
    }
  }
  function herMood(c, text) {
    const fresh = text.slice(c.readTo);
    const m = readMood(fresh, cfg.herWords);
    // 留最後三個字下次再看，關鍵字才不會剛好被切成兩半
    c.readTo = Math.max(c.readTo, text.length - 3);
    if (!m || (m === c.mood && c.moodSegment === c.segment)) return;
    // 同一段話裡已經有更鮮明的表情，就不被一般的微笑蓋掉
    if (m === "smile" && c.moodSegment === c.segment && c.mood !== "calm") return;
    c.readTo = text.length;
    c.mood = m; c.moodSegment = c.segment;
    look(c);
  }

  // ---------- 音量 ----------
  function volumeOf(c) {
    let v = 0;
    try { v = c.session?.getOutputVolume?.() || 0; } catch { /* 拿不到就用備用節奏 */ }
    if (v > 0.004) { c.heard = true; c.peak = Math.max(c.peak * 0.995, v, 0.05); return v / c.peak; }
    // 有些瀏覽器量不到遠端聲音：整通都量不到時，用平均語速的節奏代替
    if (!c.heard && now() - c.speakAt > 500) {
      const t = now() / 1000;
      return Math.max(0, Math.sin(t * 13) * 0.5 + Math.sin(t * 7.3 + 1) * 0.35 + 0.2);
    }
    return 0;
  }

  // ---------- 通話 ----------
  async function openMic() {
    if (!win.isSecureContext) throw fail("no_secure");
    try { return await win.navigator.mediaDevices.getUserMedia({ audio: true }); }
    catch (e) {
      const n = e?.name;
      throw fail(n === "NotAllowedError" || n === "SecurityError" ? "mic_permission_denied"
        : n === "NotFoundError" || n === "OverconstrainedError" ? "no_microphone"
        : n === "NotReadableError" || n === "AbortError" ? "mic_busy" : "mic_permission_denied");
    }
  }
  async function knock() {
    let r;
    try {
      r = await win.fetch(cfg.doorUrl, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pass: pendingPass || store.get(PASS_KEY) })
      });
    } catch { throw fail("door_unreachable"); }
    const data = await r.json().catch(() => null);
    if (!r.ok || !data) throw fail(data?.code || "door_unreachable", r.status);
    return data;
  }
  let pendingPass = "";

  async function dial(demo) {
    if (call) return;
    portrait.wake();
    if (!demo) {
      if (!cfg.doorUrl && !cfg.agentId) { say(explain({ code: "not_configured" }), true); return; }
      if (cfg.doorUrl && !(store.get(PASS_KEY) || pendingPass)) { say(""); ui.door.hidden = false; ui.pass.focus(); return; }
    }
    const c = call = { mode: "listening", mood: "smile", yourMood: null, segment: null, moodSegment: null, readTo: 0, faceUntil: 0, peak: 0.05, heard: false, speakAt: 0, since: 0, demo };
    say(""); caption("you", ""); caption("her", "");
    ui.door.hidden = true;
    setState("connecting"); setInCall(true);
    portrait.volume = () => volumeOf(c);
    let mic = null;
    try {
      let Session, ticket = {};
      if (demo) Session = (await loadDemo()).DemoSession;
      else {
        mic = await openMic();          // 先問麥克風，被拒絕就不會開始計費
        if (c.over) return;
        const sdk = warm();
        ticket = cfg.doorUrl ? { sessionToken: await knock() } : { agentId: cfg.agentId };
        Session = (await sdk).AgentSession;
        if (cfg.doorUrl && pendingPass) { store.set(PASS_KEY, pendingPass); pendingPass = ""; }
      }
      if (c.over) return;
      const session = await Session.start({ ...ticket, callbacks: hooks(c) });
      c.session = session;
      if (c.over) { session.end(); return; }
      if (c.mute) session.setMicMuted(true);
      session.startAudio?.().catch(() => { c.needsTap = true; });
    } catch (e) {
      if (c.over) return;
      if (e?.code === "wrong_pass") { store.set(PASS_KEY, null); pendingPass = ""; }
      hang(c);
      say(explain(e, win.location.origin, Boolean(cfg.doorUrl)) || explain({}));
      if (e?.code === "wrong_pass") { ui.pass.value = ""; ui.door.hidden = false; }
    } finally {
      mic?.getTracks().forEach((t) => t.stop());
    }
  }

  function hooks(c) {
    const mine = (f) => (...a) => { if (c === call && !c.over) f(...a); };
    return {
      onConnect: mine(() => { c.since = now(); setState("listening"); look(c); }),
      onStatusChange: mine((s) => {
        if (s === "reconnecting") setState("reconnecting");
        if (s === "connected") setState(c.mode);
      }),
      onModeChange: mine((m) => {
        c.mode = m; setState(m);
        if (m === "speaking") c.speakAt = now();
        if (m === "listening") {
          // 句子之間會短暫停頓：先閉嘴等一下，確定講完才換表情
          const turn = c.turn = (c.turn || 0) + 1;
          win.setTimeout(() => {
            if (c.turn !== turn || c.mode !== "listening") return;
            if (c.mood !== "calm") { c.faceUntil = now() + 2600; win.setTimeout(() => look(c), 2620); }
            look(c);
          }, 450);
          return;
        }
        c.turn = (c.turn || 0) + 1;
        look(c);
      }),
      onUserTranscript: mine(({ text }) => {
        const t = caption("you", text);
        if (ui.her.textContent && c.lastBy !== "you") caption("her", "");
        c.lastBy = "you";
        c.yourMood = readMood(t, cfg.yourWords);
        c.mood = "calm";              // 換你說話了，上一句的表情不帶到下一句
        if (c.mode === "listening") { c.faceUntil = 0; look(c); }
      }),
      onAgentResponseDelta: mine(({ segmentId, text }) => her(c, segmentId, text)),
      onAgentResponse: mine(({ segmentId, text }) => her(c, segmentId, text)),
      onError: mine((e) => {
        if (e?.recovered) return;
        const m = explain(e, win.location.origin, Boolean(cfg.doorUrl));
        if (m && e?.code !== "internal_error" && e?.code !== "provider_error") say(m);
      }),
      onDisconnect: mine(({ reason } = {}) => { const len = length(c); hang(c); say(c.demo ? "示範結束。" : farewell(reason, len)); })
    };
  }
  function her(c, id, text) {
    if (id !== c.segment) { c.segment = id; c.readTo = 0; }
    c.lastBy = "her";
    herMood(c, caption("her", text));
  }

  // 收拾畫面；真的掛斷由 session.end() 做
  function hang(c) {
    c.over = true;
    if (call === c) call = null;
    portrait.volume = () => 0;
    setState("idle"); setInCall(false); portrait.show("smile");
  }

  // ---------- 按鈕 ----------
  ui.main.addEventListener("click", () => {
    if (!call) { dial(false); return; }
    const c = call, len = length(c);
    hang(c);
    c.session?.end?.();
    say(c.demo ? "示範結束。" : len ? farewell("user_hangup", len) : "已取消。");
  });
  ui.mute.addEventListener("click", () => {
    if (!call) return;
    const c = call, m = !c.mute;
    c.mute = m; setMuteLook(m);
    Promise.resolve(c.session?.setMicMuted(m)).catch(() => { c.mute = !m; if (c === call) setMuteLook(!m); });
  });
  function setCaptions(on) {
    doc.body.dataset.captions = on ? "on" : "off";
    ui.cc.setAttribute("aria-pressed", String(on));
    store.set(CC_KEY, on ? "on" : "off");
  }
  ui.cc.addEventListener("click", () => setCaptions(doc.body.dataset.captions === "off"));
  setCaptions(store.get(CC_KEY) !== "off");
  ui.demoBtn.addEventListener("click", () => dial(true));
  ui.door.addEventListener("submit", (e) => {
    e.preventDefault();
    pendingPass = ui.pass.value.trim();
    if (!pendingPass) return;
    ui.pass.value = ""; ui.pass.blur();
    dial(false);
  });
  // 有些手機要多碰一下才放聲音
  doc.addEventListener("click", () => { if (call?.needsTap) { call.needsTap = false; call.session?.startAudio?.().catch(() => {}); } });
  // 關掉網頁就掛斷，免得繼續計費
  win.addEventListener("pagehide", () => { if (call) { const c = call; hang(c); c.session?.end?.(); } });

  win.setInterval(() => { if (call?.since) ui.clock.textContent = length(call); }, 500);
  setState("idle"); setInCall(false);
  if (/[?&]demo\b/.test(win.location.search)) say("這是示範，沒有聲音，也不會計費。", true);
  return { portrait, pictures, get call() { return call; } };
}
