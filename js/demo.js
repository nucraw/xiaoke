// 示範用的假通話：不連線、沒有聲音、不計費，只用來看畫面。
const SCRIPT = [
  ["her", "阿信，你來啦。今天過得怎麼樣？"],
  ["you", "今天有點累，盤勢好亂。"],
  ["think"],
  ["her", "辛苦了。先別急著想明天，喝口水，跟我說說哪一段最亂。"],
  ["you", "早上追高，下午就後悔了。"],
  ["think"],
  ["her", "我就說嘛，開盤前十五分鐘不適合你。不過你有停下來，這點很棒。"],
  ["you", "哈哈，被你說中了。"],
  ["think"],
  ["her", "哼，我才沒有在等你誇我。好啦，晚安前再跟我說一聲。"]
];
export class DemoSession {
  static async start({ callbacks }) {
    const s = new DemoSession(); s.cb = callbacks; s.live = true; s.vol = 0;
    setTimeout(() => { if (s.live) { callbacks.onConnect(); s.run(); } }, 700);
    return s;
  }
  wait(ms) { return new Promise((r) => setTimeout(r, ms)); }
  async run() {
    let id = 0;
    for (const [who, text] of SCRIPT) {
      if (!this.live) return;
      id++;
      if (who === "think") { this.cb.onModeChange("thinking"); await this.wait(1100); continue; }
      if (who === "her") this.cb.onModeChange("speaking");
      else { this.cb.onModeChange("listening"); await this.wait(700); }
      for (let i = 1; i <= text.length; i++) {
        if (!this.live) return;
        const pause = /[，。？！]/.test(text[i - 1]);
        this.vol = who === "her" && !pause ? 0.12 + Math.random() * 0.2 : 0;
        const part = text.slice(0, i);
        if (who === "her") this.cb.onAgentResponseDelta({ segmentId: id, text: part });
        else this.cb.onUserTranscript({ segmentId: id, text: part, final: i === text.length });
        await this.wait(pause ? 380 : 170);
      }
      this.vol = 0;
      if (who === "her") this.cb.onModeChange("listening");
      await this.wait(who === "her" ? 1500 : 500);
    }
    if (this.live) { this.live = false; this.cb.onDisconnect({ reason: "agent_hangup" }); }
  }
  getOutputVolume() { return this.vol * (0.5 + 0.5 * Math.abs(Math.sin(performance.now() / 85))); }
  async setMicMuted() {}
  async startAudio() {}
  end() { this.live = false; }
}
