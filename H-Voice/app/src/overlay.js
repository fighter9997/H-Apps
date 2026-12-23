// The small bar shown while H! Voice listens or works.
(function () {
  const { listen } = window.__TAURI__.event;
  const pill = document.getElementById("pill");
  const label = document.getElementById("label");
  const bars = Array.from(document.querySelectorAll(".bars i"));
  const text = (ar) => ({
    starting: ar ? "دا أشغّل المايك…" : "Starting mic…",
    listening: ar ? "دا أسمعك…" : "Listening…",
    working: ar ? "دا أكتب…" : "Writing…",
    pasted: ar ? "انكتب ✓" : "Typed ✓",
    typed: ar ? "انكتب ✓" : "Typed ✓",
    copied: ar ? "انسخ، الصقه بنفسك" : "Copied, paste it",
    empty: ar ? "ما سمعت شي" : "Didn't hear anything",
    cancelled: ar ? "انلغى" : "Cancelled",
    no_model: ar ? "نزّل النموذج أول" : "Download a model first",
    mic: ar ? "المايك ما اشتغل" : "Microphone problem",
    mic_blocked: ar ? "اسمح بالمايك من الإعدادات" : "Allow the mic in Settings",
    error: ar ? "صار خطأ" : "Something went wrong",
  });
  listen("overlay", (e) => {
    const { state, text: detail, lang } = e.payload;
    // The language comes with each message, so a change in the app reaches the bar at once.
    const ar = (lang || "ar") !== "en";
    const words = text(ar);
    document.documentElement.lang = ar ? "ar" : "en";
    label.dir = ar ? "rtl" : "ltr";
    pill.className = "pill " + state;
    let key = state;
    if (state === "done") key = detail;
    if (state === "error") {
      if (detail === "no_model") key = "no_model";
      else if (detail === "mic:blocked") key = "mic_blocked";
      else key = detail.startsWith("mic:") ? "mic" : "error";
    }
    label.textContent = words[key] || "";
  });
  listen("level", (e) => {
    const lvl = Math.min(1, (e.payload || 0) * 12);
    bars.forEach((b, i) => {
      const k = [0.6, 0.85, 1, 0.85, 0.6][i];
      b.style.height = 4 + Math.round(lvl * k * 20) + "px";
    });
  });
})();
