// 所有給人看的錯誤說明。code 是 Fish 網頁套件或門口 Worker 給的代號。
export function explain(error, origin, viaDoor) {
  const code = error?.code, http = error?.statusCode;
  switch (code) {
    case "mic_permission_denied":
      return "麥克風沒有開。\n點網址列旁邊的選單 →「網站設定」→ 麥克風選「允許」，再打一次。";
    case "no_microphone":
      return "找不到麥克風。請用手機打開，或接上有麥克風的耳機。";
    case "mic_busy":
      return "麥克風正被別的 App 用。先關掉那個 App 或正在通的電話，再打一次。";
    case "no_secure":
      return "這個網址不是 https 開頭，瀏覽器不給用麥克風。請用正式網址打開。";
    case "not_configured":
      return "還差一步：config.js 裡還沒填門口網址或小克的編號。";
    case "origin_forbidden":
      return viaDoor
        ? "門口不認得這個網址。\n到 Cloudflare 打開門口 Worker，把第一段的 PAGE 改成：\n" + origin
        : "Fish 不認得這個網址。\n到 Fish 的 Deploy 頁，在 Restrict origins 加上：\n" + origin;
    case "agent_not_public":
      return viaDoor
        ? "Fish 不接受門口的金鑰。\n到 Fish 重做一把有 Voice Agents 權限的金鑰，貼回門口 Worker。"
        : "小克還沒對外開放。\n到 Fish 的 Deploy 頁打開 Public access。";
    case "not_published":
      return "小克還沒發布。\n到 Fish 按 Publish，再打一次。";
    case "agent_missing":
      return "Fish 找不到這個小克。請檢查 agent id 有沒有貼錯。";
    case "insufficient_credit":
      return "Fish 的額度用完了。到 Fish 看一下餘額。";
    case "wrong_pass":
      return "通關密碼不對，再輸入一次。";
    case "door_unset":
      return "門口 Worker 還沒設好 FISH_KEY 或 PASS。";
    case "door_unreachable":
      return "連不到門口 Worker。\n先看網路通不通；通的話，檢查 config.js 的門口網址，和門口 Worker 裡的 PAGE 是不是：\n" + origin;
    case "session_expired":
      return "等太久，這次的通話證過期了。再打一次就好。";
    case "tool_failed": case "tool_timeout":
      return null;
  }
  if (http === 409) return "小克還沒發布。\n到 Fish 按 Publish，再打一次。";
  if (http === 404) return "Fish 找不到這個小克。請檢查 agent id 有沒有貼錯。";
  if (http === 429) return "現在打的人太多，或剛剛打得太快。等一分鐘再試。";
  if (http >= 500) return "Fish 那邊暫時有問題，過幾分鐘再試。";
  if (code === "unsupported_transport") return "Fish 改版了，這個網頁要更新才能通話。跟 Claude 說一聲。";
  return "沒接通。看一下網路，再打一次。";
}

export function farewell(reason, length) {
  const t = length ? `通話 ${length}` : "";
  switch (reason) {
    case "user_hangup": return `已掛斷。${t}`;
    case "agent_hangup": return `小克先掛了。${t}`;
    case "conversation_timeout": return `到了單次通話的時間上限，自動結束。${t}\n想繼續就再打一次。`;
    case "llm_endpoint_failure": return "小克的大腦沒有回應，通話中斷。\n檢查 Claude 的額度，還有 Cloudflare 上那支記憶 Worker。";
    case "connection_lost": return "網路斷了，通話中斷。再打一次就好。";
    default: return `通話結束了。${t}`;
  }
}
