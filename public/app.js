(() => {
  const STORAGE_PROGRESS_KEY = "daily_vocab_progress_v1";
  const STORAGE_THEME_KEY = "daily_vocab_theme_v1";
  const RING_CIRCUMFERENCE = 2 * Math.PI * 50;

  const state = {
    words: [],
    progress: {
      words: {},
      stats: {
        sessions: 0,
        totalCorrect: 0,
        totalAnswered: 0,
        dailyStreak: 0,
        lastActiveDate: null,
      },
    },
    scope: "all",
    activeView: "home",
    quiz: {
      questions: [],
      index: 0,
      score: 0,
      answered: false,
      missed: [],
    },
    cards: {
      deck: [],
      index: 0,
      flipped: false,
    },
    type: {
      deck: [],
      index: 0,
      score: 0,
      answered: false,
    },
  };

  const $ = (id) => document.getElementById(id);

  function todayIso() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }

  function shuffle(list) {
    const copy = [...list];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }

  function speakWord(text) {
    if (!("speechSynthesis" in window) || !text) return;
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = "en-US";
    utter.rate = 0.95;
    window.speechSynthesis.speak(utter);
  }

  function getWordRecord(wordId) {
    return (
      state.progress.words[String(wordId)] || {
        box: 0,
        correct: 0,
        wrong: 0,
        lastSeen: null,
      }
    );
  }

  function getMasteryStatus(wordId) {
    const rec = getWordRecord(wordId);
    if (rec.box >= 3) return "mastered";
    if (rec.correct > 0 || rec.wrong > 0 || rec.box > 0) return "learning";
    return "unseen";
  }

  function updateStreak() {
    const today = todayIso();
    const last = state.progress.stats.lastActiveDate;
    if (last === today) return;

    if (!last) {
      state.progress.stats.dailyStreak = 1;
    } else {
      const prev = new Date(`${last}T00:00:00`);
      const curr = new Date(`${today}T00:00:00`);
      const diffDays = Math.round((curr - prev) / (1000 * 60 * 60 * 24));
      state.progress.stats.dailyStreak = diffDays === 1 ? (state.progress.stats.dailyStreak || 0) + 1 : 1;
    }
    state.progress.stats.lastActiveDate = today;
  }

  let saveTimer = null;
  let hasPendingCloudSync = false;

  function flushProgressToServer(useKeepalive = false) {
    if (saveTimer) {
      clearTimeout(saveTimer);
      saveTimer = null;
    }
    if (!hasPendingCloudSync) return;
    hasPendingCloudSync = false;

    const payload = JSON.stringify(state.progress);
    fetch("/api/progress", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: payload,
      keepalive: useKeepalive,
    }).catch(() => {
      hasPendingCloudSync = true;
    });
  }

  function persistProgress() {
    try {
      localStorage.setItem(STORAGE_PROGRESS_KEY, JSON.stringify(state.progress));
    } catch {
      // Ignore storage quota issues
    }
    hasPendingCloudSync = true;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      flushProgressToServer(false);
    }, 3000);
  }

  function recordAttempt(wordId, isCorrect, explicitBox = null) {
    const key = String(wordId);
    const rec = { ...getWordRecord(wordId) };
    if (explicitBox !== null) {
      rec.box = Math.max(0, Math.min(4, explicitBox));
    } else if (isCorrect) {
      rec.box = Math.min(4, (rec.box || 0) + 1);
    } else {
      rec.box = Math.max(0, (rec.box || 0) - 1);
    }

    if (isCorrect) {
      rec.correct = (rec.correct || 0) + 1;
      state.progress.stats.totalCorrect += 1;
    } else {
      rec.wrong = (rec.wrong || 0) + 1;
    }
    state.progress.stats.totalAnswered += 1;
    rec.lastSeen = new Date().toISOString();
    state.progress.words[key] = rec;
    updateStreak();
    persistProgress();
    renderDashboard();
  }

  function getScopedWords(scopeOverride = null) {
    const scope = scopeOverride || state.scope;
    if (scope === "all") return [...state.words];
    if (scope === "weak") {
      const weak = state.words.filter((w) => {
        const rec = getWordRecord(w.id);
        return rec.wrong > 0 && rec.box < 3;
      });
      return weak.length > 0 ? weak : state.words.filter((w) => getMasteryStatus(w.id) !== "mastered");
    }
    if (scope === "unseen") {
      return state.words.filter((w) => getMasteryStatus(w.id) === "unseen");
    }
    if (scope.startsWith("page-")) {
      const pageNum = Number(scope.slice(5));
      return state.words.filter((w) => w.page === pageNum);
    }
    return [...state.words];
  }

  function buildSprintWords(limit = 10) {
    const pool = getScopedWords();
    const unseen = shuffle(pool.filter((w) => getMasteryStatus(w.id) === "unseen"));
    const learning = shuffle(pool.filter((w) => getMasteryStatus(w.id) === "learning"));
    const mastered = shuffle(pool.filter((w) => getMasteryStatus(w.id) === "mastered"));
    return [...learning, ...unseen, ...mastered].slice(0, limit);
  }

  function populatePageSelectors() {
    const pages = [...new Set(state.words.map((w) => w.page))].sort((a, b) => a - b);

    const scopeSelect = $("scopeSelect");
    const prevScope = scopeSelect.value || state.scope;
    scopeSelect.innerHTML = `
      <option value="all">All Words (${state.words.length})</option>
      <option value="weak">Weak / Missed Words</option>
      <option value="unseen">Unseen Words</option>
    `;
    for (const p of pages) {
      const count = state.words.filter((w) => w.page === p).length;
      const opt = document.createElement("option");
      opt.value = `page-${p}`;
      opt.textContent = `Page ${p} (${count} words)`;
      scopeSelect.appendChild(opt);
    }
    if ([...scopeSelect.options].some((o) => o.value === prevScope)) {
      scopeSelect.value = prevScope;
    } else {
      scopeSelect.value = "all";
      state.scope = "all";
    }

    const pageFilter = $("wordPageFilter");
    const prevPage = pageFilter.value;
    pageFilter.innerHTML = `<option value="all">All Pages</option>`;
    for (const p of pages) {
      const opt = document.createElement("option");
      opt.value = String(p);
      opt.textContent = `Page ${p}`;
      pageFilter.appendChild(opt);
    }
    if ([...pageFilter.options].some((o) => o.value === prevPage)) {
      pageFilter.value = prevPage;
    }
  }

  function renderDashboard() {
    const total = state.words.length;
    let mastered = 0;
    let learning = 0;
    let unseen = 0;

    for (const w of state.words) {
      const status = getMasteryStatus(w.id);
      if (status === "mastered") mastered += 1;
      else if (status === "learning") learning += 1;
      else unseen += 1;
    }

    const pct = total > 0 ? Math.round((mastered / total) * 100) : 0;
    const offset = RING_CIRCUMFERENCE * (1 - pct / 100);
    $("masteryRingFill").style.strokeDashoffset = String(offset);
    $("masteryPercent").textContent = `${pct}%`;
    $("statMastered").textContent = String(mastered);
    $("statLearning").textContent = String(learning);
    $("statUnseen").textContent = String(unseen);

    const { totalAnswered, totalCorrect, dailyStreak } = state.progress.stats;
    $("statAccuracy").textContent = totalAnswered > 0 ? `${Math.round((totalCorrect / totalAnswered) * 100)}%` : "—";
    $("streakBadge").textContent = `🔥 ${dailyStreak || 0} day streak`;
    $("headerCount").textContent = `${total} words ready`;

    const scoped = getScopedWords();
    $("scopeCountLabel").textContent = `${scoped.length} words`;
  }

  function switchView(viewName) {
    state.activeView = viewName;
    document.querySelectorAll(".view").forEach((el) => {
      el.classList.toggle("active", el.id === `view-${viewName}`);
    });
    document.querySelectorAll(".nav-btn").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.view === viewName);
    });

    if (viewName === "cards" && state.cards.deck.length === 0) initFlashcards();
    if (viewName === "type" && state.type.deck.length === 0) initTypeRecall();
    if (viewName === "quiz" && state.quiz.questions.length === 0) startQuiz();
    if (viewName === "words") renderWordBank();
  }

  // ---------------- QUIZ ----------------
  function buildQuestion(wordObj, mode) {
    let qType = mode;
    if (qType === "mixed") {
      qType = Math.random() < 0.5 ? "word-to-meaning" : "meaning-to-word";
    }
    if (qType === "synonym" && (!wordObj.synonyms || wordObj.synonyms.length === 0)) {
      qType = "word-to-meaning";
    }

    const distractorPool = shuffle(state.words.filter((w) => w.id !== wordObj.id));
    let promptType = "";
    let promptText = "";
    let showSpeak = false;
    let correctLabel = "";
    let choices = [];

    if (qType === "meaning-to-word") {
      promptType = "Which word matches this meaning?";
      promptText = wordObj.meaning;
      correctLabel = wordObj.word;
      choices = [wordObj.word, ...distractorPool.slice(0, 3).map((d) => d.word)];
    } else if (qType === "synonym") {
      promptType = "Pick a synonym for this word";
      promptText = wordObj.word;
      showSpeak = true;
      correctLabel = wordObj.synonyms[0];
      const otherSyns = [];
      for (const candidate of distractorPool) {
        if (candidate.synonyms && candidate.synonyms.length > 0) {
          const syn = candidate.synonyms[0];
          if (!wordObj.synonyms.includes(syn) && !otherSyns.includes(syn)) {
            otherSyns.push(syn);
          }
        }
        if (otherSyns.length >= 3) break;
      }
      while (otherSyns.length < 3) {
        const fallback = distractorPool[otherSyns.length];
        if (fallback) otherSyns.push(fallback.word);
        else break;
      }
      choices = [correctLabel, ...otherSyns.slice(0, 3)];
    } else {
      promptType = "What does this word mean?";
      promptText = wordObj.word;
      showSpeak = true;
      correctLabel = wordObj.meaning;
      choices = [wordObj.meaning, ...distractorPool.slice(0, 3).map((d) => d.meaning)];
    }

    return {
      wordObj,
      promptType,
      promptText,
      showSpeak,
      correctLabel,
      choices: shuffle(choices),
    };
  }

  function startQuiz(customWords = null) {
    const mode = $("quizModeSelect").value;
    const lengthVal = $("quizLengthSelect").value;

    let pool = customWords ? [...customWords] : getScopedWords();
    if (mode === "synonym" && !customWords) {
      const withSyns = pool.filter((w) => w.synonyms && w.synonyms.length > 0);
      if (withSyns.length > 0) pool = withSyns;
    }

    if (pool.length === 0) pool = [...state.words];
    pool = shuffle(pool);
    if (!customWords && lengthVal !== "all") {
      pool = pool.slice(0, Number(lengthVal));
    }

    state.quiz = {
      questions: pool.map((w) => buildQuestion(w, mode)),
      index: 0,
      score: 0,
      answered: false,
      missed: [],
    };

    $("quizSummaryCard").classList.add("hidden");
    $("quizActiveCard").classList.remove("hidden");
    renderQuizQuestion();
  }

  function renderQuizQuestion() {
    const { questions, index, score } = state.quiz;
    const q = questions[index];
    if (!q) return;

    state.quiz.answered = false;
    $("quizCounter").textContent = `${index + 1} / ${questions.length}`;
    $("quizPageBadge").textContent = `Page ${q.wordObj.page}`;
    $("quizScorePill").textContent = `${score} correct`;
    $("quizProgressFill").style.width = `${((index + 1) / questions.length) * 100}%`;

    $("quizPromptType").textContent = q.promptType;
    $("quizPromptText").textContent = q.promptText;
    $("quizSpeakBtn").classList.toggle("hidden", !q.showSpeak);

    const choicesEl = $("quizChoices");
    choicesEl.innerHTML = "";
    q.choices.forEach((choiceText, idx) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "choice-btn";
      btn.innerHTML = `<span class="choice-key">${idx + 1}</span><span></span>`;
      btn.querySelector("span:last-child").textContent = choiceText;
      btn.addEventListener("click", () => handleQuizAnswer(choiceText, btn));
      choicesEl.appendChild(btn);
    });

    $("quizFeedback").classList.add("hidden");
  }

  function handleQuizAnswer(selectedText, clickedBtn) {
    if (state.quiz.answered) return;
    state.quiz.answered = true;

    const q = state.quiz.questions[state.quiz.index];
    const isCorrect = selectedText === q.correctLabel;

    document.querySelectorAll("#quizChoices .choice-btn").forEach((btn) => {
      const label = btn.querySelector("span:last-child").textContent;
      if (label === q.correctLabel) btn.classList.add("correct");
      else if (btn === clickedBtn && !isCorrect) btn.classList.add("wrong");
      btn.disabled = true;
    });

    if (isCorrect) {
      state.quiz.score += 1;
      $("quizFeedbackTitle").textContent = `✅ Correct — ${q.wordObj.word}`;
    } else {
      state.quiz.missed.push(q.wordObj);
      $("quizFeedbackTitle").textContent = `❌ ${q.wordObj.word}: ${q.wordObj.meaning}`;
    }

    recordAttempt(q.wordObj.id, isCorrect);
    $("quizScorePill").textContent = `${state.quiz.score} correct`;

    const synRow = $("quizSynonymsRow");
    synRow.innerHTML = "";
    (q.wordObj.synonyms || []).forEach((s) => {
      const chip = document.createElement("span");
      chip.className = "chip";
      chip.textContent = s;
      synRow.appendChild(chip);
    });

    $("quizNextBtn").textContent =
      state.quiz.index + 1 >= state.quiz.questions.length ? "View Results →" : "Next Question →";
    $("quizFeedback").classList.remove("hidden");
  }

  function nextQuizStep() {
    if (state.quiz.index + 1 >= state.quiz.questions.length) {
      showQuizSummary();
    } else {
      state.quiz.index += 1;
      renderQuizQuestion();
    }
  }

  function showQuizSummary() {
    state.progress.stats.sessions += 1;
    persistProgress();

    $("quizActiveCard").classList.add("hidden");
    $("quizSummaryCard").classList.remove("hidden");

    const total = state.quiz.questions.length;
    const score = state.quiz.score;
    const pct = total > 0 ? Math.round((score / total) * 100) : 0;

    $("quizSummaryEmoji").textContent = pct >= 80 ? "🏆" : pct >= 50 ? "👏" : "💪";
    $("quizSummaryTitle").textContent = `${score} / ${total} (${pct}%)`;
    $("quizSummarySubtitle").textContent =
      state.quiz.missed.length === 0
        ? "Perfect round! Every word answered correctly."
        : `${state.quiz.missed.length} word(s) added to review.`;

    const missedList = $("quizMissedList");
    missedList.innerHTML = "";
    state.quiz.missed.forEach((w) => {
      const div = document.createElement("div");
      div.className = "missed-item";
      div.innerHTML = `<strong></strong><small></small>`;
      div.querySelector("strong").textContent = w.word;
      div.querySelector("small").textContent = w.meaning;
      missedList.appendChild(div);
    });

    $("retryMissedBtn").classList.toggle("hidden", state.quiz.missed.length === 0);
  }

  // ---------------- FLASHCARDS ----------------
  function initFlashcards(customDeck = null) {
    const deck = customDeck ? [...customDeck] : shuffle(getScopedWords());
    state.cards = { deck, index: 0, flipped: false };
    renderFlashcard();
  }

  function renderFlashcard() {
    const { deck, index } = state.cards;
    if (deck.length === 0) {
      $("flashcardStage").classList.add("hidden");
      $("cardsEmptyState").classList.remove("hidden");
      $("cardsCounter").textContent = "0 / 0";
      return;
    }

    $("flashcardStage").classList.remove("hidden");
    $("cardsEmptyState").classList.add("hidden");

    const word = deck[index];
    state.cards.flipped = false;
    $("flashcardEl").classList.remove("flipped");

    $("cardsCounter").textContent = `${index + 1} / ${deck.length}`;
    $("cardPageBadge").textContent = `Page ${word.page}`;
    $("cardBackPage").textContent = `Page ${word.page}`;
    $("cardWord").textContent = word.word;
    $("cardBackWord").textContent = word.word;
    $("cardMeaning").textContent = word.meaning;

    const status = getMasteryStatus(word.id);
    const tagEl = $("cardMasteryTag");
    tagEl.textContent = status.charAt(0).toUpperCase() + status.slice(1);
    tagEl.className = `mastery-tag ${status}`;

    const synEl = $("cardSynonyms");
    synEl.innerHTML = "";
    (word.synonyms || []).forEach((s) => {
      const chip = document.createElement("span");
      chip.className = "chip";
      chip.textContent = s;
      synEl.appendChild(chip);
    });
  }

  function rateFlashcard(rating) {
    const { deck, index } = state.cards;
    const word = deck[index];
    if (!word) return;

    const currentBox = getWordRecord(word.id).box || 0;
    if (rating === "again") {
      recordAttempt(word.id, false, 0);
    } else if (rating === "hard") {
      recordAttempt(word.id, true, Math.max(1, currentBox));
    } else {
      recordAttempt(word.id, true, Math.min(4, currentBox + 1));
    }

    if (index + 1 >= deck.length) {
      state.cards.index = 0;
      state.cards.deck = shuffle(deck);
    } else {
      state.cards.index += 1;
    }
    renderFlashcard();
  }

  // ---------------- TYPE RECALL ----------------
  function levenshtein(a, b) {
    const dp = Array.from({ length: a.length + 1 }, () => Array(b.length + 1).fill(0));
    for (let i = 0; i <= a.length; i++) dp[i][0] = i;
    for (let j = 0; j <= b.length; j++) dp[0][j] = j;
    for (let i = 1; i <= a.length; i++) {
      for (let j = 1; j <= b.length; j++) {
        const cost = a[i - 1] === b[j - 1] ? 0 : 1;
        dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
      }
    }
    return dp[a.length][b.length];
  }

  function initTypeRecall(customDeck = null) {
    const deck = customDeck ? [...customDeck] : shuffle(getScopedWords());
    state.type = { deck, index: 0, score: 0, answered: false };
    renderTypeWord();
  }

  function renderTypeWord() {
    const { deck, index, score } = state.type;
    if (deck.length === 0) {
      $("typeCounter").textContent = "0 / 0";
      $("typeMeaningText").textContent = "No words in this scope. Pick another scope on Home.";
      $("typeAnswerInput").disabled = true;
      return;
    }

    $("typeAnswerInput").disabled = false;
    state.type.answered = false;
    const word = deck[index];

    $("typeCounter").textContent = `${index + 1} / ${deck.length}`;
    $("typeScorePill").textContent = `${score} correct`;
    $("typePageBadge").textContent = `Page ${word.page}`;
    $("typeMeaningText").textContent = word.meaning;
    $("typeHintText").classList.add("hidden");
    $("typeHintText").textContent = "";
    $("typeAnswerInput").value = "";
    $("typeFeedback").classList.add("hidden");
    $("typeAnswerInput").focus();
  }

  function showTypeHint() {
    const word = state.type.deck[state.type.index];
    if (!word) return;
    const first = word.word[0];
    const len = word.word.length;
    const synNote = word.synonyms && word.synonyms.length ? ` • Synonyms: ${word.synonyms.join(", ")}` : "";
    $("typeHintText").textContent = `Starts with "${first.toUpperCase()}" (${len} letters)${synNote}`;
    $("typeHintText").classList.remove("hidden");
  }

  function evaluateTypeAnswer(revealOnly = false) {
    if (state.type.answered) return;
    const word = state.type.deck[state.type.index];
    if (!word) return;

    const guess = $("typeAnswerInput").value.trim().toLowerCase();
    const target = word.word.trim().toLowerCase();

    if (!revealOnly && !guess) return;

    state.type.answered = true;
    const dist = levenshtein(guess, target);
    const exact = !revealOnly && guess === target;
    const almost = !revealOnly && !exact && target.length >= 5 && dist <= 1;

    if (exact) {
      state.type.score += 1;
      $("typeFeedbackTitle").textContent = `✅ Exact match: ${word.word}`;
      recordAttempt(word.id, true);
    } else if (almost) {
      state.type.score += 1;
      $("typeFeedbackTitle").textContent = `🟡 Almost! Check spelling: ${word.word}`;
      recordAttempt(word.id, true);
    } else {
      $("typeFeedbackTitle").textContent = `❌ Answer: ${word.word}`;
      recordAttempt(word.id, false);
    }

    $("typeScorePill").textContent = `${state.type.score} correct`;
    const synRow = $("typeSynonymsRow");
    synRow.innerHTML = "";
    (word.synonyms || []).forEach((s) => {
      const chip = document.createElement("span");
      chip.className = "chip";
      chip.textContent = s;
      synRow.appendChild(chip);
    });

    $("typeFeedback").classList.remove("hidden");
  }

  function nextTypeWord() {
    if (state.type.index + 1 >= state.type.deck.length) {
      state.type.index = 0;
      state.type.deck = shuffle(state.type.deck);
      state.type.score = 0;
    } else {
      state.type.index += 1;
    }
    renderTypeWord();
  }

  // ---------------- WORD BANK ----------------
  function renderWordBank() {
    const query = $("wordSearchInput").value.trim().toLowerCase();
    const pageFilter = $("wordPageFilter").value;
    const statusFilter = $("wordStatusFilter").value;

    const filtered = state.words.filter((w) => {
      if (pageFilter !== "all" && String(w.page) !== pageFilter) return false;
      if (statusFilter !== "all" && getMasteryStatus(w.id) !== statusFilter) return false;
      if (!query) return true;
      const inWord = w.word.toLowerCase().includes(query);
      const inMeaning = w.meaning.toLowerCase().includes(query);
      const inSyns = (w.synonyms || []).some((s) => s.toLowerCase().includes(query));
      return inWord || inMeaning || inSyns;
    });

    $("wordListCount").textContent = `${filtered.length} of ${state.words.length} words`;
    const listEl = $("wordBankList");
    listEl.innerHTML = "";

    filtered.forEach((w) => {
      const status = getMasteryStatus(w.id);
      const row = document.createElement("div");
      row.className = "word-row";
      row.innerHTML = `
        <div class="word-row-top">
          <div class="word-row-title">
            <strong></strong>
            <span class="badge subtle">Page ${w.page}</span>
            <span class="mastery-tag ${status}">${status}</span>
          </div>
          <div class="word-row-actions">
            <button class="speak-btn" type="button" aria-label="Pronounce ${w.word}">🔊</button>
            ${w.id > 118 ? '<button class="delete-btn" type="button">Delete</button>' : ""}
          </div>
        </div>
        <p class="word-row-meaning"></p>
        <div class="chip-row"></div>
      `;

      row.querySelector("strong").textContent = w.word;
      row.querySelector(".word-row-meaning").textContent = w.meaning;
      row.querySelector(".speak-btn").addEventListener("click", () => speakWord(w.word));

      const delBtn = row.querySelector(".delete-btn");
      if (delBtn) {
        delBtn.addEventListener("click", async () => {
          const res = await fetch(`/api/words/${w.id}`, { method: "DELETE" });
          if (res.ok) {
            state.words = state.words.filter((item) => item.id !== w.id);
            populatePageSelectors();
            renderDashboard();
            renderWordBank();
          }
        });
      }

      const chipRow = row.querySelector(".chip-row");
      (w.synonyms || []).forEach((s) => {
        const chip = document.createElement("span");
        chip.className = "chip";
        chip.textContent = s;
        chipRow.appendChild(chip);
      });

      listEl.appendChild(row);
    });
  }

  // ---------------- THEME & MODAL ----------------
  function applyTheme(theme) {
    document.documentElement.setAttribute("data-theme", theme);
    $("themeIcon").textContent = theme === "light" ? "🌙" : "☀️";
    localStorage.setItem(STORAGE_THEME_KEY, theme);
  }

  function openAddModal() {
    $("addWordError").classList.add("hidden");
    $("addWordModal").classList.remove("hidden");
    $("newWordInput").focus();
  }

  function closeAddModal() {
    $("addWordModal").classList.add("hidden");
  }

  function bindEvents() {
    document.querySelectorAll(".nav-btn").forEach((btn) => {
      btn.addEventListener("click", () => switchView(btn.dataset.view));
    });

    $("themeToggle").addEventListener("click", () => {
      const current = document.documentElement.getAttribute("data-theme") || "dark";
      applyTheme(current === "dark" ? "light" : "dark");
    });

    $("scopeSelect").addEventListener("change", (e) => {
      state.scope = e.target.value;
      renderDashboard();
      state.cards.deck = [];
      state.type.deck = [];
    });

    $("launchSprintBtn").addEventListener("click", () => {
      switchView("quiz");
      startQuiz(buildSprintWords(10));
    });
    $("launchQuizBtn").addEventListener("click", () => {
      switchView("quiz");
      startQuiz();
    });
    $("launchCardsBtn").addEventListener("click", () => {
      initFlashcards();
      switchView("cards");
    });
    $("launchTypeBtn").addEventListener("click", () => {
      initTypeRecall();
      switchView("type");
    });

    // Quiz
    $("startQuizBtn").addEventListener("click", () => startQuiz());
    $("restartQuizBtn").addEventListener("click", () => startQuiz());
    $("retryMissedBtn").addEventListener("click", () => startQuiz(state.quiz.missed));
    $("quizNextBtn").addEventListener("click", nextQuizStep);
    $("quizSpeakBtn").addEventListener("click", () => {
      const q = state.quiz.questions[state.quiz.index];
      if (q) speakWord(q.wordObj.word);
    });

    // Flashcards
    $("flashcardEl").addEventListener("click", (e) => {
      if (e.target.closest("button")) return;
      state.cards.flipped = !state.cards.flipped;
      $("flashcardEl").classList.toggle("flipped", state.cards.flipped);
    });
    $("cardSpeakBtn").addEventListener("click", (e) => {
      e.stopPropagation();
      const word = state.cards.deck[state.cards.index];
      if (word) speakWord(word.word);
    });
    $("rateAgainBtn").addEventListener("click", () => rateFlashcard("again"));
    $("rateHardBtn").addEventListener("click", () => rateFlashcard("hard"));
    $("rateGoodBtn").addEventListener("click", () => rateFlashcard("good"));
    $("shuffleCardsBtn").addEventListener("click", () => initFlashcards(shuffle(state.cards.deck)));
    $("resetCardsBtn").addEventListener("click", () => initFlashcards());

    let touchStartX = 0;
    $("flashcardEl").addEventListener(
      "touchstart",
      (e) => {
        touchStartX = e.changedTouches[0].clientX;
      },
      { passive: true }
    );
    $("flashcardEl").addEventListener(
      "touchend",
      (e) => {
        const dx = e.changedTouches[0].clientX - touchStartX;
        if (Math.abs(dx) > 65) {
          rateFlashcard(dx > 0 ? "good" : "again");
        }
      },
      { passive: true }
    );

    // Type Recall
    $("typeHintBtn").addEventListener("click", showTypeHint);
    $("typeRevealBtn").addEventListener("click", () => evaluateTypeAnswer(true));
    $("typeForm").addEventListener("submit", (e) => {
      e.preventDefault();
      if (state.type.answered) nextTypeWord();
      else evaluateTypeAnswer(false);
    });
    $("typeNextBtn").addEventListener("click", nextTypeWord);
    $("typeSpeakBtn").addEventListener("click", () => {
      const word = state.type.deck[state.type.index];
      if (word) speakWord(word.word);
    });
    $("restartTypeBtn").addEventListener("click", () => initTypeRecall());

    // Word Bank
    $("wordSearchInput").addEventListener("input", renderWordBank);
    $("wordPageFilter").addEventListener("change", renderWordBank);
    $("wordStatusFilter").addEventListener("change", renderWordBank);

    // Modal
    $("openAddWordBtn").addEventListener("click", openAddModal);
    $("closeAddModalBtn").addEventListener("click", closeAddModal);
    $("addWordModal").addEventListener("click", (e) => {
      if (e.target === $("addWordModal")) closeAddModal();
    });
    $("addWordForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const errEl = $("addWordError");
      errEl.classList.add("hidden");

      const payload = {
        word: $("newWordInput").value.trim(),
        meaning: $("newMeaningInput").value.trim(),
        synonyms: $("newSynonymsInput").value
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean),
        page: Number($("newPageInput").value) || 10,
      };

      try {
        const res = await fetch("/api/words", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        const data = await res.json();
        if (!res.ok) {
          errEl.textContent = data.error || "Failed to add word.";
          errEl.classList.remove("hidden");
          return;
        }
        state.words.push(data);
        $("addWordForm").reset();
        $("newPageInput").value = String(data.page);
        closeAddModal();
        populatePageSelectors();
        renderDashboard();
        if (state.activeView === "words") renderWordBank();
      } catch {
        errEl.textContent = "Network error while saving word.";
        errEl.classList.remove("hidden");
      }
    });

    // Keyboard shortcuts for desktop quiz
    document.addEventListener("keydown", (e) => {
      if (state.activeView !== "quiz" || $("quizActiveCard").classList.contains("hidden")) return;
      if (["1", "2", "3", "4"].includes(e.key) && !state.quiz.answered) {
        const btns = document.querySelectorAll("#quizChoices .choice-btn");
        const target = btns[Number(e.key) - 1];
        if (target) target.click();
      } else if (e.key === "Enter" && state.quiz.answered) {
        nextQuizStep();
      }
    });

    // Flush pending cloud progress when switching apps or closing the tab
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden" && hasPendingCloudSync) {
        flushProgressToServer(true);
      }
    });
    window.addEventListener("pagehide", () => {
      if (hasPendingCloudSync) {
        flushProgressToServer(true);
      }
    });
  }

  async function init() {
    applyTheme(localStorage.getItem(STORAGE_THEME_KEY) || "dark");
    bindEvents();

    try {
      const localRaw = localStorage.getItem(STORAGE_PROGRESS_KEY);
      if (localRaw) {
        const parsed = JSON.parse(localRaw);
        if (parsed && typeof parsed === "object") state.progress = parsed;
      }
    } catch {
      // Ignore invalid localStorage
    }

    const [wordsRes, progRes] = await Promise.all([
      fetch("/api/words", { cache: "no-store" }),
      fetch("/api/progress", { cache: "no-store" }).catch(() => null),
    ]);

    if (wordsRes.ok) {
      state.words = await wordsRes.json();
    }

    if (progRes && progRes.ok) {
      const serverProg = await progRes.json();
      if (serverProg && serverProg.words) {
        const localWords = state.progress.words || {};
        const serverWords = serverProg.words || {};
        const mergedWords = {};
        const allIds = new Set([...Object.keys(localWords), ...Object.keys(serverWords)]);

        for (const id of allIds) {
          const localRec = localWords[id];
          const serverRec = serverWords[id];
          if (!localRec) {
            mergedWords[id] = serverRec;
            continue;
          }
          if (!serverRec) {
            mergedWords[id] = localRec;
            continue;
          }
          const localCount = (localRec.correct || 0) + (localRec.wrong || 0);
          const serverCount = (serverRec.correct || 0) + (serverRec.wrong || 0);
          if (serverCount > localCount) {
            mergedWords[id] = serverRec;
          } else if (localCount > serverCount) {
            mergedWords[id] = localRec;
          } else {
            const localTime = localRec.lastSeen || "";
            const serverTime = serverRec.lastSeen || "";
            mergedWords[id] = serverTime >= localTime ? serverRec : localRec;
          }
        }

        const useServerStats =
          (serverProg.stats?.totalAnswered || 0) >= (state.progress.stats?.totalAnswered || 0);
        state.progress = {
          words: mergedWords,
          stats: useServerStats ? serverProg.stats : state.progress.stats,
        };
      }
    }

    populatePageSelectors();
    renderDashboard();
  }

  init();
})();
