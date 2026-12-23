// H! Voice settings window.
(function () {
  const { invoke } = window.__TAURI__.core;
  const { listen } = window.__TAURI__.event;
  const $ = (id) => document.getElementById(id);

  const T = {
    ar: {
      tagline: "تحچي، وهو يكتب. مجاني وبدون إنترنت.",
      try: "جرّب هسه",
      howTitle: "شلون تستخدمه",
      how1: "دوس الاختصار وخليه مدعوس، واحچي.",
      how2: "شيل إيدك، والكلام ينكتب بالمكان اللي واقف بيه المؤشر، بأي برنامج.",
      how3: "إذا تريد تلغي وأنت تحچي، دوس Esc.",
      howTap: "إذا دسته دوسة وحدة سريعة، يبقى يسمع لحد ما تدوسه مرة ثانية. زين للكلام الطويل.",
      modelTitle: "نموذج الكلام",
      modelHint: "ينزل مرة وحدة بس، وبعدها كلشي يشتغل بدون إنترنت. صوتك ما يطلع من حاسبتك أبداً.",
      download: "تنزيل",
      cancel: "إلغاء",
      oneAtATime: "دا ينزّل نموذج ثاني هسه. انتظره يخلص أو ألغيه.",
      remove: "حذف",
      installed: "منزّل",
      checking: "دا أتأكد من الملف…",
      dlError: "ما گدرت أنزله: ",
      dlDiskFull: "ما بقت مساحة على الجهاز. فضّي شوية مساحة ودوس تنزيل مرة ثانية، يكمل من وين وگف.",
      dlCantWrite: "ما أگدر أكتب بمجلد التطبيق. تأكد إنه مو للقراءة فقط ودوس تنزيل مرة ثانية.",
      dlWebPage: "النت فتح صفحة بدل الملف (يمكن صفحة تسجيل دخول للواي فاي). افتح المتصفح وسجّل، وبعدين دوس تنزيل مرة ثانية.",
      noNet: "ما گدرت أوصل للإنترنت. تأكد من النت ودوس تنزيل مرة ثانية، يكمل من وين وگف.",
      retrying: (a, n) => `انقطع النت. جاي أحاول مرة ثانية (${a} من ${n})، ويكمل من وين وگف…`,
      settingsTitle: "الإعدادات",
      language: "لغة الكلام",
      shortcut: "الاختصار",
      shortcutHint: "دوس على المربع، بعدين دوس الأزرار اللي تريدها سوا.",
      mode: "طريقة التسجيل",
      modeHold: "دوس وخليه مدعوس",
      modeToggle: "دوسة تبدي، دوسة توقف",
      output: "شنو يسوي بالنص",
      outPaste: "يلصقه مكان المؤشر",
      outClipboard: "ينسخه بس",
      outType: "يكتبه حرف حرف (للبرامج اللي تمنع اللصق)",
      quality: "السرعة والدقة",
      qFast: "أسرع",
      qAccurate: "أدق شوية (أبطأ)",
      mic: "المايك",
      micDefault: "المايك الأساسي",
      micTest: "اختبار",
      micTesting: "احچي هسه…",
      micGood: "المايك يشتغل زين.",
      micQuiet: "الصوت واطي كلش. قرّب من المايك أو اختار مايك ثاني.",
      vocab: "كلمات تريدها تنكتب صح",
      vocabHint: "أسماء أو كلمات خاصة بيك، بينهن فارزة. مثل: بلانسي، كربلاء، Hussien",
      iraqi: "اللهجة العراقية (يكتب شلونك، هسه، ماكو مثل ما نكتبها)",
      commands: "«سطر جديد» و«فقرة جديدة» تنزل سطر",
      restore: "يرجّع اللي چان منسوخ بعد اللصق",
      overlay: "يطلّع شريط صغير «دا أسمعك» وأنت تحچي",
      history: "يحفظ آخر 50 نص بحاسبتك",
      login: "يشتغل وحده من تفتح الحاسبة",
      gpu: "يستخدم كرت الشاشة إذا موجود (أسرع)",
      saved: "انحفظ ✓",
      historyTitle: "آخر اللي كتبته",
      clear: "مسح الكل",
      copy: "نسخ",
      noHistory: "بعد ما كتبت شي.",
      privacyTitle: "الخصوصية",
      privacy: "H! Voice يحول صوتك لكتابة داخل حاسبتك بس. ما يرفع صوتك ولا كلامك لأي مكان، ما بي حساب، ما بي إعلانات، وما يجمع أي معلومات. الإنترنت يحتاجه مرة وحدة لتنزيل النموذج.",
      version: "الإصدار",
      free: "مجاني ومفتوح المصدر",
      ready: (sc) => `جاهز. دوس ${sc} وخليه مدعوس واحچي.`,
      readyToggle: (sc) => `جاهز. دوس ${sc} مرة تبدي، ومرة توقف.`,
      needModel: "نزّل نموذج الكلام من تحت حتى يبدي يشتغل.",
      shortcutBusy: (sc) => `الاختصار ${sc} محجوز من برنامج ثاني. اختار غيره من الإعدادات.`,
      cpu: "معالج هالحاسبة قديم وما يدعم AVX2، فالتحويل ما يشتغل عليها.",
      macPerm: "بالماك: من أول استخدام راح يطلب إذن المايك وإذن «تسهيلات الاستخدام» (Accessibility) حتى يگدر يلصق. وافق عليهن.",
      linuxNote: "بلينكس: الاختصار واللصق يشتغلن على X11. على Wayland، اربط اختصار من إعدادات النظام على الأمر: h-voice --toggle",
      winNote: "بويندوز: إذا طلعت رسالة SmartScreen، اضغط «مزيد من المعلومات» بعدين «تشغيل على أي حال». هذا لأن التطبيق جديد وما موقّع بشهادة مدفوعة.",
      langNames: {},
    },
    en: {
      tagline: "You talk, it types. Free and offline.",
      try: "Try it now",
      howTitle: "How to use it",
      how1: "Hold the shortcut and speak.",
      how2: "Let go, and your words are typed wherever your cursor is, in any app.",
      how3: "Press Esc while speaking to cancel.",
      howTap: "Tap it quickly once and it keeps listening until you press it again, handy for long text.",
      modelTitle: "Speech model",
      modelHint: "Downloaded once; after that everything works offline. Your voice never leaves this computer.",
      download: "Download",
      cancel: "Cancel",
      oneAtATime: "Another model is downloading. Wait for it or cancel it.",
      remove: "Remove",
      installed: "Installed",
      checking: "Checking the file…",
      dlError: "Download failed: ",
      dlDiskFull: "The disk is full. Free some space and press Download again; it goes on from where it stopped.",
      dlCantWrite: "The app cannot write to its folder. Check that it is not read-only and press Download again.",
      dlWebPage: "The internet showed a web page instead of the file (maybe a Wi-Fi sign-in page). Open your browser, sign in, then press Download again.",
      noNet: "Could not reach the internet. Check your connection and press Download again; it goes on from where it stopped.",
      retrying: (a, n) => `The connection dropped. Trying again (${a} of ${n}); it goes on from where it stopped…`,
      settingsTitle: "Settings",
      language: "Spoken language",
      shortcut: "Shortcut",
      shortcutHint: "Click the box, then press the keys you want together.",
      mode: "Recording style",
      modeHold: "Hold to talk",
      modeToggle: "Press to start, press to stop",
      output: "What to do with the text",
      outPaste: "Paste at the cursor",
      outClipboard: "Only copy it",
      outType: "Type it letter by letter (for apps that block paste)",
      quality: "Speed and accuracy",
      qFast: "Faster",
      qAccurate: "A bit more accurate (slower)",
      mic: "Microphone",
      micDefault: "Default microphone",
      micTest: "Test",
      micTesting: "Speak now…",
      micGood: "The microphone works.",
      micQuiet: "Very quiet. Move closer or choose another microphone.",
      vocab: "Words to spell right",
      vocabHint: "Names or special words, separated by commas.",
      iraqi: "Iraqi dialect spelling (شلونك, هسه, ماكو)",
      commands: "Say \"new line\" or \"new paragraph\" for a line break",
      restore: "Put back what was in the clipboard after pasting",
      overlay: "Show a small \"Listening\" bar while you speak",
      history: "Keep the last 50 texts on this computer",
      login: "Start when the computer starts",
      gpu: "Use the graphics card if there is one (faster)",
      saved: "Saved ✓",
      historyTitle: "Recent",
      clear: "Clear all",
      copy: "Copy",
      noHistory: "Nothing yet.",
      privacyTitle: "Privacy",
      privacy: "H! Voice turns your speech into text on this computer only. It never uploads your voice or words, has no account, no ads, and collects nothing. It needs the internet once, to download the model.",
      version: "Version",
      free: "free and open source",
      ready: (sc) => `Ready. Hold ${sc} and speak.`,
      readyToggle: (sc) => `Ready. Press ${sc} to start and again to stop.`,
      needModel: "Download a speech model below to start.",
      shortcutBusy: (sc) => `${sc} is taken by another app. Pick another shortcut below.`,
      cpu: "This computer's processor is too old (no AVX2), so speech recognition cannot run on it.",
      macPerm: "On Mac: the first time, allow Microphone and Accessibility access so it can paste.",
      linuxNote: "On Linux: the shortcut and pasting work on X11. On Wayland, bind a system shortcut to the command: h-voice --toggle",
      winNote: "On Windows: if SmartScreen appears, choose \"More info\" then \"Run anyway\". The app is new and not signed with a paid certificate.",
    },
  };

  let ui = localStorage.getItem("ui") || "ar";
  let state = null;
  const t = (k, ...a) => {
    const v = T[ui][k];
    return typeof v === "function" ? v(...a) : v ?? k;
  };

  function applyText() {
    document.documentElement.lang = ui;
    document.documentElement.dir = ui === "ar" ? "rtl" : "ltr";
    document.querySelectorAll("[data-t]").forEach((el) => (el.textContent = t(el.dataset.t)));
    $("uiLang").textContent = ui === "ar" ? "English" : "العربي";
  }

  function langLabel(l) {
    return ui === "ar" ? l[1] : l[2];
  }

  function renderStatus() {
    const s = state.settings;
    const box = $("status");
    box.className = "card status";
    let msg;
    if (!state.cpu_supported) {
      msg = t("cpu");
      box.classList.add("err");
    } else if (state.shortcut_error) {
      msg = t("shortcutBusy", s.shortcut);
      box.classList.add("warn");
    } else if (!state.model_ready) {
      msg = t("needModel");
      box.classList.add("warn");
    } else {
      msg = s.mode === "hold" ? t("ready", s.shortcut) : t("readyToggle", s.shortcut);
      box.classList.add("ok");
    }
    $("statusText").textContent = msg;
    $("tryBtn").disabled = !state.model_ready || !state.cpu_supported;
    const os = state.os === "macos" ? "macPerm" : state.os === "linux" ? "linuxNote" : "winNote";
    $("osHint").textContent = t(os);
    $("version").textContent = state.version;
  }

  function renderModels() {
    const box = $("models");
    box.innerHTML = "";
    for (const m of state.models) {
      const row = document.createElement("div");
      row.className = "model" + (state.settings.model === m.id ? " selected" : "");
      const radio = document.createElement("input");
      radio.type = "radio";
      radio.name = "model";
      radio.checked = state.settings.model === m.id;
      radio.disabled = !m.installed;
      radio.setAttribute("aria-label", ui === "ar" ? m.name_ar : m.name_en);
      radio.onchange = () => {
        state.settings.model = m.id;
        save();
        renderModels();
      };
      const info = document.createElement("div");
      const name = document.createElement("div");
      name.className = "name";
      name.textContent = ui === "ar" ? m.name_ar : m.name_en;
      const note = document.createElement("div");
      note.className = "size";
      note.textContent = `${ui === "ar" ? m.note_ar : m.note_en} · \u2066${m.size_mb} MB\u2069`;
      info.append(name, note);
      const btn = document.createElement("button");
      btn.type = "button";
      btn.id = "btn-" + m.id;
      if (m.installed) {
        btn.textContent = t("remove");
        btn.className = "ghost";
        btn.onclick = async () => {
          await invoke("delete_model", { id: m.id });
          await refresh();
        };
      } else if (downloading === m.id) {
        btn.textContent = t("cancel");
        btn.className = "ghost";
        btn.onclick = () => startDownload(m.id);
      } else {
        btn.textContent = t("download");
        btn.className = "primary";
        // One download at a time. Pressing another model's Download used to stop
        // the one running, with no word why, and start nothing.
        if (downloading) {
          btn.disabled = true;
          btn.title = t("oneAtATime");
        }
        btn.onclick = () => startDownload(m.id);
      }
      const prog = document.createElement("div");
      prog.className = "progress";
      prog.id = "prog-" + m.id;
      prog.innerHTML = "<div></div>";
      const msg = document.createElement("small");
      msg.className = "hint";
      msg.id = "msg-" + m.id;
      msg.style.gridColumn = "1 / -1";
      if (downloading === m.id) {
        // Drawn again mid-download (for example after picking another model): keep showing it.
        prog.style.display = "block";
        prog.firstChild.style.width = (dlLast[m.id]?.pct || 0) + "%";
        msg.textContent = dlLast[m.id]?.msg || "";
      } else if (dlErrors[m.id]) {
        const e = dlErrors[m.id];
        msg.textContent = dlMessage(e);
      }
      row.append(radio, info, btn, prog, msg);
      box.append(row);
    }
  }

  function dlMessage(e) {
    if (e === "DISK_FULL") return t("dlDiskFull");
    if (e.startsWith("CANT_WRITE")) return t("dlCantWrite");
    if (/web page instead/i.test(e)) return t("dlWebPage");
    if (/sending request|dns|connect|timed out|no data|no answer|line closed|error decoding|connection|another part|did not name|other than the whole|could not go on/i.test(e)) return t("noNet");
    return t("dlError") + e;
  }

  let downloading = null;
  let dlAwaiting = false; // this page started the download and waits for it
  const dlErrors = {}; // model id -> last download error, kept across redraws
  const dlLast = {}; // model id -> { pct, msg } of the download running, kept across redraws
  async function startDownload(id) {
    if (downloading === id) {
      await invoke("cancel_download");
      return;
    }
    if (downloading) return; // another one is running; its button cancels it
    downloading = id;
    dlAwaiting = true;
    delete dlErrors[id];
    delete dlLast[id];
    renderModels();
    try {
      await invoke("download_model", { id });
      if (!state.model_ready || !state.models.find((m) => m.id === state.settings.model)?.installed) {
        state.settings.model = id;
        await save();
      }
    } catch (e) {
      const err = String(e);
      if (err.startsWith("busy:")) {
        // Already downloading (started before this page was reloaded): show that one.
        dlAwaiting = false;
        downloading = err.slice(5);
        return refresh();
      }
      if (err !== "cancelled") dlErrors[id] = err;
    }
    dlAwaiting = false;
    downloading = null;
    await refresh();
  }

  function fillSelect(sel, items, value) {
    sel.innerHTML = "";
    for (const [v, label] of items) {
      const o = document.createElement("option");
      o.value = v;
      o.textContent = label;
      sel.append(o);
    }
    sel.value = value;
  }

  function renderSettings() {
    const s = state.settings;
    fillSelect($("language"), state.languages.map((l) => [l[0], langLabel(l)]), s.language);
    $("mode").value = s.mode;
    $("output").value = s.output;
    $("quality").value = s.quality;
    $("shortcut").value = s.shortcut;
    $("vocabulary").value = s.vocabulary;
    fillSelect($("device"), [["", t("micDefault")], ...state.devices.map((d) => [d, d])], s.input_device || "");
    for (const k of ["iraqi_hint", "spoken_commands", "restore_clipboard", "show_overlay", "keep_history", "launch_at_login", "use_gpu"]) {
      $(k).checked = !!s[k];
    }
  }

  async function renderHistory() {
    const list = $("history");
    const items = await invoke("get_history");
    list.innerHTML = "";
    if (!items.length) {
      const li = document.createElement("li");
      li.className = "empty";
      li.textContent = t("noHistory");
      list.append(li);
      return;
    }
    for (const h of items) {
      const li = document.createElement("li");
      const left = document.createElement("div");
      const txt = document.createElement("div");
      txt.className = "t";
      txt.textContent = h.text;
      const meta = document.createElement("div");
      meta.className = "meta";
      meta.textContent = new Date(h.at * 1000).toLocaleString(ui === "ar" ? "ar-IQ" : "en-GB");
      left.append(txt, meta);
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = t("copy");
      b.onclick = () => invoke("copy_text", { text: h.text });
      li.append(left, b);
      list.append(li);
    }
  }

  let saveTimer = null;
  async function save() {
    const s = state.settings;
    try {
      await invoke("save_settings", { settings: s });
      $("saveMsg").textContent = t("saved");
      clearTimeout(saveTimer);
      saveTimer = setTimeout(() => ($("saveMsg").textContent = ""), 1500);
    } catch (e) {
      const err = String(e);
      $("saveMsg").textContent = err.startsWith("shortcut:") ? t("shortcutBusy", s.shortcut) : err;
    }
    await refresh(false);
    // A shortcut that could not be set is not kept: show the one in use, not the rejected one.
    if (document.activeElement !== $("shortcut")) $("shortcut").value = state.settings.shortcut;
  }

  async function refresh(full = true) {
    state = await invoke("get_state");
    // After a reload mid-download, the app is still downloading: show it.
    if (!dlAwaiting) downloading = state.downloading || null;
    renderStatus();
    if (full) {
      renderModels();
      renderSettings();
      await renderHistory();
    }
  }

  function bind() {
    // F5 or Ctrl+R (Cmd+R) would reload the window, which is never wanted here.
    document.addEventListener("keydown", (e) => {
      const k = e.key.toLowerCase();
      if (e.key === "F5" || ((e.ctrlKey || e.metaKey) && k === "r")) e.preventDefault();
    });
    for (const id of ["language", "mode", "output", "quality"]) {
      $(id).onchange = () => {
        state.settings[id] = $(id).value;
        save();
      };
    }
    $("device").onchange = () => {
      state.settings.input_device = $("device").value || null;
      save();
    };
    $("vocabulary").onchange = () => {
      state.settings.vocabulary = $("vocabulary").value;
      save();
    };
    for (const k of ["iraqi_hint", "spoken_commands", "restore_clipboard", "show_overlay", "keep_history", "launch_at_login", "use_gpu"]) {
      $(k).onchange = () => {
        state.settings[k] = $(k).checked;
        save();
      };
    }
    $("uiLang").onclick = () => {
      ui = ui === "ar" ? "en" : "ar";
      localStorage.setItem("ui", ui);
      state.settings.ui_language = ui;
      applyText();
      save().then(() => refresh());
    };
    $("tryBtn").onclick = () => invoke("toggle_dictation");
    $("clearHistory").onclick = async () => {
      await invoke("clear_history");
      renderHistory();
    };
    $("micTest").onclick = async () => {
      $("micResult").textContent = t("micTesting");
      $("micTest").disabled = true;
      try {
        const peak = await invoke("test_mic");
        $("micResult").textContent = peak > 0.02 ? t("micGood") : t("micQuiet");
      } catch (e) {
        $("micResult").textContent = String(e);
      }
      $("micTest").disabled = false;
      $("meterBar").style.width = "0";
    };
    // Shortcut capture
    const sc = $("shortcut");
    sc.onfocus = () => sc.classList.add("capturing");
    sc.onblur = () => {
      sc.classList.remove("capturing");
      sc.value = state.settings.shortcut;
    };
    sc.onkeydown = (e) => {
      e.preventDefault();
      const combo = shortcutFrom(e);
      if (combo) {
        state.settings.shortcut = combo;
        sc.value = combo;
        sc.blur();
        save();
      }
    };
    listen("download", (e) => {
      const p = e.payload;
      if (!dlAwaiting) {
        // A download this page did not start (it began before a reload).
        if (p.state === "done" || p.state === "error") {
          if (p.id === downloading) {
            if (p.state === "error" && p.error && p.error !== "cancelled") dlErrors[p.id] = p.error;
            downloading = null;
            refresh();
          }
          return;
        }
        if (downloading !== p.id) {
          downloading = p.id;
          renderModels();
        }
      }
      const bar = document.querySelector(`#prog-${p.id} div`);
      const msg = $("msg-" + p.id);
      const last = (dlLast[p.id] ||= { pct: 0, msg: "" });
      if (p.total) last.pct = Math.round((p.done / p.total) * 100);
      if (p.state === "downloading" && p.total) {
        // The numbers stay left to right inside the Arabic line ("56 / 57 MB", not "MB 57 / 56").
        last.msg = `\u2066${(p.done / 1048576).toFixed(0)} / ${(p.total / 1048576).toFixed(0)} MB\u2069`;
      }
      if (p.state === "checking") last.msg = t("checking");
      if (p.state === "retrying") last.msg = t("retrying", p.attempt, p.attempts);
      if (bar && p.total) bar.style.width = last.pct + "%";
      if (msg && p.id === downloading) msg.textContent = last.msg;
    });
    listen("level", (e) => {
      $("meterBar").style.width = Math.min(100, Math.round((e.payload || 0) * 1200)) + "%";
    });
    listen("history", () => renderHistory());
    // The microphone list came late (a Mac waits for its microphone question).
    listen("devices", () => refresh());
  }

  // Build a shortcut string the app understands, e.g. "Ctrl+Shift+Space".
  function shortcutFrom(e) {
    const mods = [];
    if (e.ctrlKey) mods.push("Ctrl");
    if (e.altKey) mods.push("Alt");
    if (e.shiftKey) mods.push("Shift");
    if (e.metaKey) mods.push("Super");
    const code = e.code;
    let key = null;
    if (/^Key[A-Z]$/.test(code)) key = code.slice(3);
    else if (/^Digit[0-9]$/.test(code)) key = code.slice(5);
    else if (/^F([1-9]|1[0-9]|2[0-4])$/.test(code)) key = code;
    else if (["Space", "Enter", "Tab", "Backquote", "Insert", "Home", "End", "PageUp", "PageDown", "Pause", "ScrollLock"].includes(code)) key = code;
    if (!key) return null;
    // A key on its own would fire while typing normally; F-keys and Pause are fine alone.
    if (!mods.length && !/^F\d+$|^Pause$|^ScrollLock$|^Insert$/.test(key)) return null;
    return [...mods, key].join("+");
  }

  // On a slow computer the window can load before the app has finished
  // starting; then the app isn't ready to answer yet. Ask again for a while
  // instead of showing a broken window.
  async function firstState() {
    for (let i = 0; ; i++) {
      try {
        return await invoke("get_state");
      } catch (e) {
        if (!/not managed/i.test(String(e)) || i >= 300) throw e;
        await new Promise((r) => setTimeout(r, 100));
      }
    }
  }

  // Only the Mac first-run test sets this (see test_click in lib.rs): press the
  // model's Download as a person would, and again (up to 3 times) when it stopped
  // with a message.
  async function testClick() {
    const id = await invoke("test_click").catch(() => null);
    if (!id) return;
    let presses = 0;
    const timer = setInterval(() => {
      const b = document.getElementById(id);
      if (!b || b.disabled || !/^(تنزيل|Download)$/.test(b.textContent.trim())) return;
      const m = document.getElementById("msg-" + id.slice(4));
      if (presses > 0 && !(m && m.textContent.trim())) return;
      if (presses >= 3) return clearInterval(timer);
      presses += 1;
      b.click();
    }, 1000);
  }

  bind();
  firstState()
    .then((st) => {
      // First run on this computer: follow the saved setting.
      if (!localStorage.getItem("ui") && st.settings.ui_language) {
        ui = st.settings.ui_language;
        localStorage.setItem("ui", ui);
      }
      applyText();
      return refresh();
    })
    .then(testClick)
    .catch((e) => ($("statusText").textContent = String(e)));
})();
