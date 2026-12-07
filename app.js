(() => {
  "use strict";

  const GAME_KEY = "elias-hanuka-game";
  const CUSTOM_KEY = "elias-hanuka-custom";
  const SETTINGS_KEY = "elias-hanuka-settings";

  const $ = (id) => document.getElementById(id);

  // ---------- אחסון ----------
  const load = (key, fallback) => {
    try {
      const v = JSON.parse(localStorage.getItem(key));
      return v ?? fallback;
    } catch {
      return fallback;
    }
  };
  const store = (key, value) => {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* אחסון מלא או חסום */ }
  };

  let game = load(GAME_KEY, null);
  let custom = load(CUSTOM_KEY, []);
  let settings = Object.assign({ seconds: 60, sound: true, names: ["", ""] }, load(SETTINGS_KEY, {}));

  const saveGame = () => (game ? store(GAME_KEY, game) : localStorage.removeItem(GAME_KEY));

  const allWords = () => [...new Set([...window.BUILTIN_WORDS, ...custom])];

  // ---------- מסכים ----------
  function show(name) {
    document.querySelectorAll(".screen").forEach((s) => s.classList.remove("active"));
    $("screen-" + name).classList.add("active");
    window.scrollTo(0, 0);
  }

  let toastTimer;
  function toast(msg) {
    const t = $("toast");
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (t.hidden = true), 2400);
  }

  // ---------- צלילים ורטט ----------
  let audio;
  function ensureAudio() {
    if (!audio) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (Ctx) audio = new Ctx();
    }
    if (audio && audio.state === "suspended") audio.resume();
  }
  function tone(freq, dur, type = "sine", vol = 0.25, delay = 0) {
    if (!audio) return;
    const t0 = audio.currentTime + delay;
    const osc = audio.createOscillator();
    const gain = audio.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(vol, t0 + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(gain).connect(audio.destination);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }
  const soundOn = () => (game ? game.sound : settings.sound);
  const buzz = (pattern) => soundOn() && navigator.vibrate && navigator.vibrate(pattern);
  const sfx = {
    ok() { if (!soundOn()) return; tone(660, 0.12, "triangle"); tone(990, 0.18, "triangle", 0.25, 0.09); buzz(30); },
    skip() { if (!soundOn()) return; tone(200, 0.22, "sawtooth", 0.15); buzz([20, 40, 20]); },
    tick() { if (!soundOn()) return; tone(1000, 0.06, "square", 0.12); buzz(15); },
    end() { if (!soundOn()) return; tone(520, 0.25, "square", 0.2); tone(390, 0.5, "square", 0.2, 0.25); buzz([200, 80, 300]); },
    win() { if (!soundOn()) return; [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.25, "triangle", 0.25, i * 0.13)); buzz([60, 40, 60, 40, 200]); },
  };

  // ---------- מסך מנוחה (שהמסך לא ייכבה באמצע תור) ----------
  let wakeLock = null;
  async function keepAwake(on) {
    try {
      if (on && "wakeLock" in navigator && !wakeLock) {
        wakeLock = await navigator.wakeLock.request("screen");
        wakeLock.addEventListener("release", () => (wakeLock = null));
      } else if (!on && wakeLock) {
        await wakeLock.release();
        wakeLock = null;
      }
    } catch { /* לא נתמך */ }
  }

  // ---------- בית ----------
  function renderHome() {
    const hasGame = !!game;
    $("btn-continue").hidden = !hasGame;
    $("btn-new").className = "btn " + (hasGame ? "btn-ghost" : "btn-gold");
    const total = allWords().length;
    $("word-count").textContent = `${total} מילים במאגר` + (custom.length ? ` (${custom.length} משפחתיות)` : "");
    show("home");
  }

  // ---------- הגדרות ----------
  let setupSeconds = settings.seconds;
  let setupSound = settings.sound;

  function renderSetup() {
    $("team0").value = settings.names[0] || "";
    $("team1").value = settings.names[1] || "";
    setupSeconds = settings.seconds;
    setupSound = settings.sound;
    markSeg("seg-time", "sec", setupSeconds);
    markSeg("seg-sound", "sound", setupSound ? 1 : 0);
    show("setup");
  }
  function markSeg(id, attr, value) {
    $(id).querySelectorAll("button").forEach((b) => b.classList.toggle("on", String(b.dataset[attr]) === String(value)));
  }
  $("seg-time").addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    setupSeconds = Number(b.dataset.sec);
    markSeg("seg-time", "sec", setupSeconds);
  });
  $("seg-sound").addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    setupSound = b.dataset.sound === "1";
    markSeg("seg-sound", "sound", setupSound ? 1 : 0);
  });

  const emptyStats = () => ({ ok: 0, skip: 0, last: 0, best: null });
  // משחקים ששמרו לפני שנוסף מעקב הסטטיסטיקה
  const statsOf = (t) => (t.stats ||= emptyStats());

  function newGame(names, seconds, sound, used = []) {
    game = {
      teams: names.map((name) => ({ name, score: 0, turns: 0, stats: emptyStats() })),
      seconds,
      sound,
      current: 0,
      used,
      turn: null,
    };
    saveGame();
  }

  $("btn-start-game").addEventListener("click", () => {
    ensureAudio();
    const names = [
      $("team0").value.trim() || "המכבים",
      $("team1").value.trim() || "החשמונאים",
    ];
    if (names[0] === names[1]) names[1] += " 2";
    settings = { seconds: setupSeconds, sound: setupSound, names };
    store(SETTINGS_KEY, settings);
    newGame(names, setupSeconds, setupSound);
    renderReady();
  });

  // ---------- בין תורות ----------
  function scoreboardHTML(highlight) {
    return game.teams
      .map((t, i) => `
        <div class="score-box ${i === highlight ? "current" : ""}">
          <div class="name">${esc(t.name)}</div>
          <div class="pts">${t.score}</div>
          <div class="turns">${t.turns} תורות</div>
        </div>`)
      .join("");
  }

  function renderReady() {
    const [a, b] = game.teams;
    $("round-label").textContent = `סבב ${Math.min(a.turns, b.turns) + 1}`;
    $("scoreboard").innerHTML = scoreboardHTML(game.current);
    $("ready-team").textContent = game.teams[game.current].name;
    const canEnd = a.turns === b.turns && a.turns > 0;
    $("btn-end-game").disabled = !canEnd;
    $("end-note").textContent = canEnd
      ? ""
      : a.turns === 0 && b.turns === 0
        ? "אפשר לסיים אחרי ששתי הקבוצות שיחקו"
        : `כדי לסיים, ${game.teams[game.current].name} צריכים לשחק עוד תור`;
    show("ready");
  }

  $("btn-go").addEventListener("click", () => {
    ensureAudio();
    startTurn();
  });

  $("btn-end-game").addEventListener("click", () => {
    if (confirm("לסיים את המשחק?")) finishGame();
  });

  // ---------- חלוקת מילים ----------
  function drawWord() {
    const usedSet = new Set(game.used);
    let deck = allWords().filter((w) => !usedSet.has(w));
    if (deck.length === 0) {
      // כל המילים נגמרו: מתחילים מחדש, בלי המילים שכבר הופיעו בתור הנוכחי
      const inTurn = new Set(game.turn ? game.turn.words.map((x) => x.w) : []);
      game.used = [];
      deck = allWords().filter((w) => !inTurn.has(w));
      if (deck.length === 0) deck = allWords();
      toast("עברתם על כל המילים! מתחילים סבב מילים חדש");
    }
    const w = deck[Math.floor(Math.random() * deck.length)];
    game.used.push(w);
    return w;
  }

  // ---------- תור ----------
  let timerId = null;
  let endAt = 0;
  let lastSecond = null;
  let locked = false;

  function startTurn() {
    game.turn = { phase: "play", words: [], cur: null, last: null, remaining: game.seconds * 1000 };
    game.turn.cur = drawWord();
    saveGame();
    enterPlay(false);
  }

  function enterPlay(paused) {
    const t = game.turn;
    $("play-team").textContent = game.teams[game.current].name;
    updatePlayScore();
    showWord(t.cur, false);
    show("play");
    renderTimer(t.remaining);
    if (paused) {
      $("pause-overlay").hidden = false;
    } else {
      $("pause-overlay").hidden = true;
      runTimer();
    }
  }

  function runTimer() {
    stopTimer();
    endAt = Date.now() + game.turn.remaining;
    lastSecond = null;
    keepAwake(true);
    timerId = setInterval(tickTimer, 100);
    tickTimer();
  }

  function stopTimer() {
    if (timerId) clearInterval(timerId);
    timerId = null;
  }

  function tickTimer() {
    const remaining = Math.max(0, endAt - Date.now());
    game.turn.remaining = remaining;
    renderTimer(remaining);
    const sec = Math.ceil(remaining / 1000);
    if (sec !== lastSecond) {
      lastSecond = sec;
      if (sec <= 5 && sec > 0) sfx.tick();
      saveGame();
    }
    if (remaining <= 0) timeUp();
  }

  function renderTimer(ms) {
    const sec = Math.ceil(ms / 1000);
    const el = $("timer");
    el.textContent = sec;
    el.classList.toggle("warn", sec <= 10);
    $("timebar-fill").style.transform = `scaleX(${ms / (game.seconds * 1000)})`;
  }

  function pauseTurn() {
    if (!timerId) return;
    stopTimer();
    game.turn.remaining = Math.max(0, endAt - Date.now());
    saveGame();
    keepAwake(false);
    $("pause-overlay").hidden = false;
  }

  $("btn-pause").addEventListener("click", pauseTurn);
  $("btn-resume").addEventListener("click", () => {
    ensureAudio();
    $("pause-overlay").hidden = true;
    runTimer();
  });
  $("btn-abort-turn").addEventListener("click", () => {
    if (!confirm("לבטל את התור? הניקוד של התור לא יישמר והתור יתחיל מחדש.")) return;
    // מחזירים את המילים של התור הזה לחפיסה
    const back = new Set([game.turn.cur, ...game.turn.words.map((x) => x.w)]);
    game.used = game.used.filter((w) => !back.has(w));
    game.turn = null;
    saveGame();
    keepAwake(false);
    $("pause-overlay").hidden = true;
    renderReady();
  });

  document.addEventListener("visibilitychange", () => {
    if (document.hidden && game && game.turn && game.turn.phase === "play") pauseTurn();
  });

  function showWord(w, animate = true) {
    const card = $("card");
    card.classList.remove("fly-ok", "fly-skip");
    card.style.transform = "";
    card.style.opacity = "";
    $("word").textContent = w;
    if (animate) {
      card.classList.remove("enter");
      void card.offsetWidth;
      card.classList.add("enter");
    }
  }

  function updatePlayScore() {
    const n = game.turn.words.reduce((s, x) => s + (x.r === "ok" ? 1 : -1), 0);
    $("play-score").textContent = (n > 0 ? "+" : "") + n;
  }

  function answer(result) {
    if (locked || !timerId || game.turn.phase !== "play") return;
    locked = true;
    game.turn.words.push({ w: game.turn.cur, r: result });
    result === "ok" ? sfx.ok() : sfx.skip();
    updatePlayScore();
    const card = $("card");
    card.style.transform = "";
    card.classList.add(result === "ok" ? "fly-ok" : "fly-skip");
    game.turn.cur = drawWord();
    saveGame();
    setTimeout(() => {
      showWord(game.turn.cur);
      locked = false;
    }, 200);
  }

  $("btn-ok").addEventListener("click", () => answer("ok"));
  $("btn-skip").addEventListener("click", () => answer("skip"));

  // החלקה: ימינה = הצלחתי, שמאלה = דלג
  (() => {
    const area = $("card-area");
    const card = $("card");
    let startX = null, startY = 0, dx = 0;
    area.addEventListener("pointerdown", (e) => {
      if (locked || !timerId) return;
      startX = e.clientX; startY = e.clientY; dx = 0;
      card.style.transition = "none";
    });
    area.addEventListener("pointermove", (e) => {
      if (startX === null) return;
      dx = e.clientX - startX;
      if (Math.abs(e.clientY - startY) > Math.abs(dx) * 1.5) return;
      card.style.transform = `translateX(${dx}px) rotate(${dx / 18}deg)`;
    });
    const end = () => {
      if (startX === null) return;
      startX = null;
      card.style.transition = "";
      if (Math.abs(dx) > 90) answer(dx > 0 ? "ok" : "skip");
      else card.style.transform = "";
    };
    area.addEventListener("pointerup", end);
    area.addEventListener("pointercancel", end);
    area.addEventListener("pointerleave", end);
  })();

  function timeUp() {
    stopTimer();
    keepAwake(false);
    sfx.end();
    game.turn.phase = "last";
    game.turn.last = { w: game.turn.cur, to: null };
    game.turn.remaining = 0;
    saveGame();
    renderLast();
  }

  // ---------- מילה אחרונה ----------
  function renderLast() {
    $("last-word").textContent = game.turn.last.w;
    const c = game.current, o = 1 - c;
    $("last-buttons").innerHTML = `
      <button class="btn btn-team${c}" data-to="${c}">${esc(game.teams[c].name)} ניחשו</button>
      <button class="btn btn-team${o}" data-to="${o}">${esc(game.teams[o].name)} ניחשו</button>
      <button class="btn btn-ghost" data-to="-1">אף אחד לא ניחש</button>`;
    show("last");
  }

  $("last-buttons").addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    const to = Number(b.dataset.to);
    game.turn.last.to = to;
    if (to >= 0) sfx.ok();
    game.turn.phase = "summary";
    saveGame();
    renderSummary();
  });

  // ---------- סיכום תור ----------
  function turnPoints() {
    const t = game.turn, c = game.current;
    const pts = [0, 0];
    t.words.forEach((x) => (pts[c] += x.r === "ok" ? 1 : -1));
    if (t.last && t.last.to >= 0) pts[t.last.to] += 1;
    return pts;
  }

  function renderSummary() {
    const t = game.turn, c = game.current, o = 1 - c;
    const pts = turnPoints();
    let total = `${esc(game.teams[c].name)}: <bdi dir="ltr">${pts[c] > 0 ? "+" : ""}${pts[c]}</bdi>`;
    if (pts[o]) total += `<br><small style="font-size:1rem;color:var(--muted)">${esc(game.teams[o].name)}: <bdi dir="ltr">+${pts[o]}</bdi> (מילה אחרונה)</small>`;
    $("summary-total").innerHTML = total;

    const items = t.words.map((x, i) => `
      <li data-i="${i}">
        <span>${esc(x.w)}</span>
        <span class="tag ${x.r}">${x.r === "ok" ? "הצלחתי <bdi dir=ltr>+1</bdi>" : "דילגו <bdi dir=ltr>-1</bdi>"}</span>
      </li>`);
    if (t.last) {
      const to = t.last.to;
      const cls = to === c ? "ok" : to === o ? "other" : "none";
      const label = to >= 0 ? `${esc(game.teams[to].name)} <bdi dir="ltr">+1</bdi>` : "אף אחד";
      items.push(`
        <li data-last="1" class="last">
          <span>${esc(t.last.w)} <small style="color:var(--muted)">(אחרונה)</small></span>
          <span class="tag ${cls}">${label}</span>
        </li>`);
    }
    $("summary-list").innerHTML = items.length ? items.join("") : `<p class="tiny">לא היו מילים בתור הזה</p>`;
    show("summary");
  }

  $("summary-list").addEventListener("click", (e) => {
    const li = e.target.closest("li");
    if (!li) return;
    const t = game.turn;
    if (li.dataset.last) {
      // מחזוריות: הקבוצה ששיחקה ← הקבוצה השנייה ← אף אחד
      const c = game.current, o = 1 - c;
      t.last.to = t.last.to === c ? o : t.last.to === o ? -1 : c;
    } else {
      const x = t.words[Number(li.dataset.i)];
      x.r = x.r === "ok" ? "skip" : "ok";
    }
    saveGame();
    renderSummary();
  });

  $("btn-confirm-turn").addEventListener("click", () => {
    const pts = turnPoints();
    const t = game.turn, c = game.current;
    const st = statsOf(game.teams[c]);
    t.words.forEach((x) => (x.r === "ok" ? st.ok++ : st.skip++));
    st.best = st.best === null ? pts[c] : Math.max(st.best, pts[c]);
    if (t.last && t.last.to >= 0) statsOf(game.teams[t.last.to]).last++;
    game.teams[0].score += pts[0];
    game.teams[1].score += pts[1];
    game.teams[game.current].turns += 1;
    game.current = 1 - game.current;
    game.turn = null;
    saveGame();
    renderReady();
  });

  // ---------- סוף משחק ----------
  function finishGame() {
    const [a, b] = game.teams;
    if (a.score === b.score) {
      $("end-title").textContent = "תיקו!";
      $("end-winner").textContent = "כולם ניצחו 🎉";
    } else {
      $("end-title").textContent = "המנצחים הם";
      $("end-winner").textContent = (a.score > b.score ? a : b).name;
    }
    $("end-stats").innerHTML = statsHTML();
    sfx.win();
    show("end");
  }

  function statsHTML() {
    const [A, B] = game.teams.map((t) => {
      const s = statsOf(t);
      const tries = s.ok + s.skip;
      return {
        score: t.score,
        ok: s.ok,
        skip: s.skip,
        last: s.last,
        turns: t.turns,
        avg: t.turns ? Math.round((t.score / t.turns) * 10) / 10 : 0,
        best: s.best ?? 0,
        rate: tries ? Math.round((s.ok / tries) * 100) : 0,
      };
    });
    // better: "high" = המספר הגבוה מנצח, "low" = הנמוך מנצח, null = בלי הדגשה
    const rows = [
      ["נקודות", "score", "high"],
      ["ניחושים נכונים", "ok", "high"],
      ["דילוגים", "skip", "low"],
      ["מילים אחרונות", "last", "high"],
      ["אחוז הצלחה", "rate", "high", "%"],
      ["ממוצע לתור", "avg", "high"],
      ["התור הכי טוב", "best", "high"],
      ["תורות", "turns", null],
    ];
    const cell = (v, other, better, unit = "") => {
      const win = better && v !== other && (better === "high" ? v > other : v < other);
      return `<td class="${win ? "win" : ""}"><bdi dir="ltr">${v}${unit}</bdi></td>`;
    };
    return `
      <table class="stats">
        <thead><tr><th></th><th>${esc(game.teams[0].name)}</th><th>${esc(game.teams[1].name)}</th></tr></thead>
        <tbody>
          ${rows.map(([label, k, better, unit]) => `
            <tr class="${k === "score" ? "main" : ""}"><th>${label}</th>${cell(A[k], B[k], better, unit)}${cell(B[k], A[k], better, unit)}</tr>`).join("")}
        </tbody>
      </table>`;
  }

  $("btn-rematch").addEventListener("click", () => {
    // אותן קבוצות, ניקוד מאופס, והמילים שכבר יצאו לא חוזרות
    newGame(game.teams.map((t) => t.name), game.seconds, game.sound, game.used);
    renderReady();
  });

  // ---------- המילים שלנו ----------
  function renderWords() {
    $("custom-count").textContent = custom.length
      ? `המילים המשפחתיות (${custom.length})`
      : "עדיין לא הוספתם מילים משפחתיות";
    $("custom-list").innerHTML = custom
      .map((w, i) => ({ w, i }))
      .reverse()
      .map(({ w, i }) => `<li><span>${esc(w)}</span><button class="del" data-i="${i}" aria-label="מחק">✕</button></li>`)
      .join("");
    show("words");
  }

  $("btn-add-words").addEventListener("click", () => {
    const raw = $("new-words").value.split(/[\n,]+/).map((s) => s.trim().replace(/\s+/g, " ")).filter(Boolean);
    const existing = new Set([...window.BUILTIN_WORDS, ...custom]);
    let added = 0, dup = 0;
    raw.forEach((w) => {
      if (existing.has(w)) { dup++; return; }
      existing.add(w);
      custom.push(w);
      added++;
    });
    store(CUSTOM_KEY, custom);
    $("new-words").value = "";
    toast(added ? `נוספו ${added} מילים` + (dup ? ` (${dup} כבר היו)` : "") : dup ? "המילים האלה כבר קיימות" : "לא הוזנו מילים");
    renderWords();
  });

  $("custom-list").addEventListener("click", (e) => {
    const b = e.target.closest(".del");
    if (!b) return;
    custom.splice(Number(b.dataset.i), 1);
    store(CUSTOM_KEY, custom);
    renderWords();
  });

  // ---------- ניווט ----------
  document.addEventListener("click", (e) => {
    const b = e.target.closest("[data-go]");
    if (b && b.dataset.go === "home") renderHome();
  });
  $("btn-new").addEventListener("click", () => {
    if (game && !confirm("יש משחק שמור. להתחיל משחק חדש במקומו?")) return;
    renderSetup();
  });
  $("btn-continue").addEventListener("click", () => {
    ensureAudio();
    resume();
  });
  $("btn-words").addEventListener("click", renderWords);
  $("btn-rules").addEventListener("click", () => show("rules"));

  function resume() {
    if (!game) return renderHome();
    const t = game.turn;
    if (!t) return renderReady();
    if (t.phase === "play") return enterPlay(true);
    if (t.phase === "last") return renderLast();
    return renderSummary();
  }

  function esc(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }

  renderHome();
})();
