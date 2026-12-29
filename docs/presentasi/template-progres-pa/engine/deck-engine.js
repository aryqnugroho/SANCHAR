/* Interactive Offline Presentation Engine for PENS Progress & Defense Decks.
 * Features: directional transitions (glide/fade/depth), fragment stepping,
 * KPI count-up, Light/Dark toggle, Overview grid, Presenter Notes + Timer,
 * Image zoom lightbox, swipe gestures, URL query/hash state, 16:9 print PDF.
 */
(function () {
  "use strict";

  var STAGE_W = 1280;
  var STAGE_H = 720;
  var TRANSITIONS = ["glide", "fade", "depth"];
  var STORAGE_THEME = "pens_deck_theme";
  var STORAGE_TRANS = "pens_deck_transition";
  var STORAGE_DECK = "pens_deck_id";

  var state = {
    deckId: "sidang-progress",
    deck: null,
    index: 0,
    mainTotal: 0,
    theme: "light",
    transition: "glide",
    notesOpen: false,
    overviewOpen: false,
    zoomOpen: false,
    timerSec: 0,
    timerRunning: false,
    timerId: null,
    idleTimer: null,
  };

  var els = {};

  function qs(sel, root) {
    return (root || document).querySelector(sel);
  }
  function qsa(sel, root) {
    return Array.prototype.slice.call((root || document).querySelectorAll(sel));
  }

  function safeGetStorage(key) {
    try {
      return window.localStorage.getItem(key);
    } catch (_) {
      return null;
    }
  }

  function safeSetStorage(key, val) {
    try {
      window.localStorage.setItem(key, val);
    } catch (_) {
      // ignore on restricted file:// origins
    }
  }

  function parseInitialParams() {
    var params = new URLSearchParams(window.location.search || "");
    var decks = window.PENS_DECKS || {};

    var reqDeck = params.get("deck") || safeGetStorage(STORAGE_DECK) || "sidang-progress";
    if (!decks[reqDeck]) reqDeck = Object.keys(decks)[0] || "sidang-progress";
    state.deckId = reqDeck;

    var reqTheme = params.get("theme") || safeGetStorage(STORAGE_THEME) || "light";
    state.theme = reqTheme === "dark" ? "dark" : "light";

    var reqTrans = params.get("transition") || safeGetStorage(STORAGE_TRANS) || "glide";
    state.transition = TRANSITIONS.indexOf(reqTrans) >= 0 ? reqTrans : "glide";

    var hashNum = parseInt((window.location.hash || "").replace("#", ""), 10);
    if (!isNaN(hashNum) && hashNum >= 1) {
      state.index = hashNum - 1;
    }
  }

  function updateScale() {
    var vw = window.innerWidth;
    var vh = window.innerHeight;
    var scale = Math.min(vw / STAGE_W, vh / STAGE_H);
    els.stage.style.setProperty("--stage-scale", String(scale));
  }

  function applyTheme(theme) {
    state.theme = theme === "dark" ? "dark" : "light";
    document.documentElement.setAttribute("data-theme", state.theme);
    safeSetStorage(STORAGE_THEME, state.theme);
    if (els.themeLabel) {
      els.themeLabel.textContent = state.theme === "dark" ? "Light" : "Dark";
    }
    if (els.btnTheme) {
      els.btnTheme.setAttribute("aria-pressed", state.theme === "dark" ? "true" : "false");
    }
  }

  function applyTransition(mode) {
    state.transition = TRANSITIONS.indexOf(mode) >= 0 ? mode : "glide";
    els.viewport.setAttribute("data-transition", state.transition);
    safeSetStorage(STORAGE_TRANS, state.transition);
    if (els.transLabel) {
      els.transLabel.textContent = state.transition.charAt(0).toUpperCase() + state.transition.slice(1);
    }
  }

  function formatIdNumber(val, decimals) {
    var fixed = val.toFixed(decimals);
    var parts = fixed.split(".");
    parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ".");
    return decimals > 0 ? parts[0] + "," + parts[1] : parts[0];
  }

  function animateCounters(slideEl) {
    var nodes = qsa("[data-count-to]", slideEl);
    if (!nodes.length) return;
    var reduced = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    nodes.forEach(function (el) {
      var target = parseFloat(el.getAttribute("data-count-to"));
      var decimals = parseInt(el.getAttribute("data-decimals") || "0", 10);
      var prefix = el.getAttribute("data-prefix") || "";
      var suffix = el.getAttribute("data-suffix") || "";
      var unitEl = qs(".kpi-unit", el);
      var unitHtml = unitEl ? unitEl.outerHTML : "";
      if (isNaN(target)) return;
      if (reduced) {
        el.innerHTML = prefix + formatIdNumber(target, decimals) + suffix + unitHtml;
        return;
      }
      var start = performance.now();
      var duration = 520;
      function tick(now) {
        var t = Math.min(1, (now - start) / duration);
        var eased = 1 - Math.pow(1 - t, 3);
        var current = target * eased;
        el.innerHTML = prefix + formatIdNumber(current, decimals) + suffix + unitHtml;
        if (t < 1) {
          requestAnimationFrame(tick);
        } else {
          el.innerHTML = prefix + formatIdNumber(target, decimals) + suffix + unitHtml;
        }
      }
      requestAnimationFrame(tick);
    });
  }

  function loadDeck(deckId, startIdx) {
    var decks = window.PENS_DECKS || {};
    var deck = decks[deckId];
    if (!deck) return;

    state.deckId = deckId;
    state.deck = deck;
    safeSetStorage(STORAGE_DECK, deckId);

    var slides = deck.slides || [];
    state.mainTotal = slides.filter(function (s) {
      return !s.appendix;
    }).length;

    els.slidesLayer.innerHTML = slides
      .map(function (s, idx) {
        return window.PENS_RENDERERS.renderSlide(s, idx, state.mainTotal, deck);
      })
      .join("");

    if (els.deckSelect) els.deckSelect.value = deckId;
    document.title = (deck.title || deck.label || "Presentasi PENS") + " — PENS";

    buildOverviewGrid();
    var target = typeof startIdx === "number" ? startIdx : 0;
    goTo(target, { instant: true });
  }

  function getSlideEl(idx) {
    return qs('.slide[data-index="' + idx + '"]', els.slidesLayer);
  }

  function getFragments(slideEl) {
    if (!slideEl) return [];
    return qsa("[data-fragment]", slideEl).sort(function (a, b) {
      return parseInt(a.getAttribute("data-fragment"), 10) - parseInt(b.getAttribute("data-fragment"), 10);
    });
  }

  function updateNotes() {
    if (!state.deck || !els.notesBody) return;
    var slide = state.deck.slides[state.index];
    var next = state.deck.slides[state.index + 1];
    els.notesTitle.textContent = "Catatan — Slide " + (state.index + 1);
    els.notesText.textContent =
      (slide && slide.notes) || "Belum ada catatan pembicara untuk slide ini.";
    els.notesNext.innerHTML = next
      ? "Berikutnya: <strong>" + window.PENS_RENDERERS.esc(next.title || next.badge || next.layout) + "</strong>"
      : "<strong>Akhir deck presentasi.</strong>";
  }

  function updateHud() {
    if (!state.deck) return;
    var total = state.deck.slides.length;
    var slide = state.deck.slides[state.index];
    var label = slide && slide.displayNum
      ? slide.displayNum + " (" + (state.index + 1) + "/" + total + ")"
      : String(state.index + 1).padStart(2, "0") + " / " + String(state.mainTotal).padStart(2, "0");
    if (els.counter) els.counter.textContent = label;
    if (els.progressBar) {
      var pct = total > 1 ? ((state.index + 1) / total) * 100 : 100;
      els.progressBar.style.width = pct.toFixed(2) + "%";
    }
    if (els.btnPrev) els.btnPrev.disabled = state.index <= 0;
    if (els.btnNext) els.btnNext.disabled = state.index >= total - 1;
    qsa(".overview-tile", els.overviewGrid).forEach(function (tile) {
      var i = parseInt(tile.getAttribute("data-go"), 10);
      tile.classList.toggle("is-current", i === state.index);
    });
  }

  function goTo(targetIdx, opts) {
    if (!state.deck) return;
    var total = state.deck.slides.length;
    var idx = Math.max(0, Math.min(total - 1, targetIdx));
    var revealAll = !!(opts && opts.revealAll);
    var instant = !!(opts && opts.instant);

    if (instant) els.viewport.classList.add("no-motion");

    state.index = idx;
    var all = qsa(".slide", els.slidesLayer);
    all.forEach(function (el) {
      var si = parseInt(el.getAttribute("data-index"), 10);
      el.classList.remove("is-active", "is-prev", "is-next");
      if (si < idx) {
        el.classList.add("is-prev");
      } else if (si > idx) {
        el.classList.add("is-next");
      } else {
        el.classList.add("is-active");
      }
      var frags = getFragments(el);
      if (si === idx && revealAll) {
        frags.forEach(function (f) {
          f.classList.add("is-revealed");
        });
      } else if (si < idx) {
        frags.forEach(function (f) {
          f.classList.add("is-revealed");
        });
      } else {
        frags.forEach(function (f) {
          f.classList.remove("is-revealed");
        });
      }
    });

    if (instant) {
      // Force reflow before re-enabling motion
      void els.stage.offsetWidth;
      els.viewport.classList.remove("no-motion");
    }

    var activeEl = getSlideEl(idx);
    if (activeEl) animateCounters(activeEl);

    try {
      window.history.replaceState(null, "", "#" + (idx + 1));
    } catch (_) {
      // ignore
    }

    updateHud();
    updateNotes();
  }

  function next() {
    if (state.overviewOpen || state.zoomOpen) return;
    var activeEl = getSlideEl(state.index);
    var unrevealed = getFragments(activeEl).filter(function (f) {
      return !f.classList.contains("is-revealed");
    });
    if (unrevealed.length > 0) {
      unrevealed[0].classList.add("is-revealed");
      return;
    }
    if (state.index < state.deck.slides.length - 1) {
      goTo(state.index + 1);
    }
  }

  function prev() {
    if (state.overviewOpen || state.zoomOpen) return;
    var activeEl = getSlideEl(state.index);
    var revealed = getFragments(activeEl).filter(function (f) {
      return f.classList.contains("is-revealed");
    });
    if (revealed.length > 0) {
      revealed[revealed.length - 1].classList.remove("is-revealed");
      return;
    }
    if (state.index > 0) {
      goTo(state.index - 1, { revealAll: true });
    }
  }

  function buildOverviewGrid() {
    if (!state.deck || !els.overviewGrid) return;
    var esc = window.PENS_RENDERERS.esc;
    els.overviewTitle.textContent = "Peta Slide — " + (state.deck.label || state.deck.title);
    els.overviewGrid.innerHTML = state.deck.slides
      .map(function (s, idx) {
        var num = s.displayNum ? s.displayNum : String(idx + 1).padStart(2, "0");
        var ttl = s.title || s.badge || s.layout;
        return (
          '<button type="button" class="overview-tile' +
          (idx === state.index ? " is-current" : "") +
          '" data-go="' +
          idx +
          '">' +
          '<div class="overview-tile-top">' +
          '<span class="overview-tile-num">' +
          esc(num) +
          "</span>" +
          '<span class="overview-tile-sec">' +
          esc(s.section || (s.layout === "cover" ? "Sampul" : "")) +
          "</span>" +
          "</div>" +
          '<div class="overview-tile-title">' +
          esc(ttl) +
          "</div>" +
          '<div class="overview-tile-type">' +
          esc(s.layout) +
          "</div>" +
          "</button>"
        );
      })
      .join("");
  }

  function setOverview(open) {
    state.overviewOpen = !!open;
    els.overviewModal.hidden = !state.overviewOpen;
    els.btnOverview.classList.toggle("is-active", state.overviewOpen);
    if (state.overviewOpen) {
      buildOverviewGrid();
      wakeHud();
    }
  }

  function setNotes(open) {
    state.notesOpen = !!open;
    els.notesDrawer.hidden = !state.notesOpen;
    els.btnNotes.classList.toggle("is-active", state.notesOpen);
    if (state.notesOpen) {
      updateNotes();
      wakeHud();
    }
  }

  function openZoom(src, caption) {
    if (!src) return;
    state.zoomOpen = true;
    var existing = qs("#zoom-img", els.zoomPanel);
    if (existing) existing.remove();
    var img = document.createElement("img");
    img.id = "zoom-img";
    img.src = src;
    img.alt = caption || "";
    els.zoomPanel.insertBefore(img, els.zoomCaption);
    els.zoomCaption.textContent = caption || "";
    els.zoomModal.hidden = false;
  }

  function closeZoom() {
    state.zoomOpen = false;
    els.zoomModal.hidden = true;
    var existing = qs("#zoom-img", els.zoomPanel);
    if (existing) existing.remove();
  }

  function formatTimer(sec) {
    var m = Math.floor(sec / 60);
    var s = sec % 60;
    return String(m).padStart(2, "0") + ":" + String(s).padStart(2, "0");
  }

  function toggleTimer() {
    if (state.timerRunning) {
      clearInterval(state.timerId);
      state.timerId = null;
      state.timerRunning = false;
      els.btnTimer.textContent = "Mulai";
    } else {
      state.timerRunning = true;
      els.btnTimer.textContent = "Jeda";
      state.timerId = setInterval(function () {
        state.timerSec += 1;
        els.timerDisplay.textContent = formatTimer(state.timerSec);
      }, 1000);
    }
  }

  function resetTimer() {
    if (state.timerId) clearInterval(state.timerId);
    state.timerId = null;
    state.timerRunning = false;
    state.timerSec = 0;
    els.timerDisplay.textContent = "00:00";
    els.btnTimer.textContent = "Mulai";
  }

  function toggleFullscreen() {
    if (!document.fullscreenElement) {
      if (document.documentElement.requestFullscreen) {
        document.documentElement.requestFullscreen().catch(function () {});
      }
    } else if (document.exitFullscreen) {
      document.exitFullscreen().catch(function () {});
    }
  }

  function cycleTransition() {
    var idx = TRANSITIONS.indexOf(state.transition);
    applyTransition(TRANSITIONS[(idx + 1) % TRANSITIONS.length]);
  }

  function wakeHud() {
    els.hud.classList.remove("is-idle");
    if (state.idleTimer) clearTimeout(state.idleTimer);
    if (!state.notesOpen && !state.overviewOpen) {
      state.idleTimer = setTimeout(function () {
        els.hud.classList.add("is-idle");
      }, 2400);
    }
  }

  function bindEvents() {
    window.addEventListener("resize", updateScale);
    if (window.ResizeObserver) {
      new ResizeObserver(updateScale).observe(els.viewport);
    }

    document.addEventListener("mousemove", wakeHud, { passive: true });
    document.addEventListener("touchstart", wakeHud, { passive: true });

    els.deckSelect.addEventListener("change", function () {
      loadDeck(els.deckSelect.value, 0);
    });
    els.btnPrev.addEventListener("click", prev);
    els.btnNext.addEventListener("click", next);
    els.btnTheme.addEventListener("click", function () {
      applyTheme(state.theme === "dark" ? "light" : "dark");
    });
    els.btnTrans.addEventListener("click", cycleTransition);
    els.btnOverview.addEventListener("click", function () {
      setOverview(!state.overviewOpen);
    });
    els.btnNotes.addEventListener("click", function () {
      setNotes(!state.notesOpen);
    });
    els.btnPrint.addEventListener("click", function () {
      window.print();
    });
    els.btnFull.addEventListener("click", toggleFullscreen);

    els.overviewClose.addEventListener("click", function () {
      setOverview(false);
    });
    els.overviewModal.addEventListener("click", function (ev) {
      if (ev.target === els.overviewModal) setOverview(false);
      var tile = ev.target.closest("[data-go]");
      if (tile) {
        goTo(parseInt(tile.getAttribute("data-go"), 10));
        setOverview(false);
      }
    });

    els.notesClose.addEventListener("click", function () {
      setNotes(false);
    });
    els.btnTimer.addEventListener("click", toggleTimer);
    els.btnTimerReset.addEventListener("click", resetTimer);

    els.zoomModal.addEventListener("click", closeZoom);

    // Delegated clicks inside slides (zoom figures & Q&A appendix button)
    els.slidesLayer.addEventListener("click", function (ev) {
      var zoomTarget = ev.target.closest("[data-zoom-src]");
      if (zoomTarget) {
        openZoom(zoomTarget.getAttribute("data-zoom-src"), zoomTarget.getAttribute("data-zoom-caption"));
        return;
      }
      var ovBtn = ev.target.closest('[data-action="open-overview"]');
      if (ovBtn) {
        setOverview(true);
      }
    });

    els.slidesLayer.addEventListener("keydown", function (ev) {
      if (ev.key === "Enter" || ev.key === " ") {
        var zoomTarget = ev.target.closest("[data-zoom-src]");
        if (zoomTarget) {
          ev.preventDefault();
          openZoom(zoomTarget.getAttribute("data-zoom-src"), zoomTarget.getAttribute("data-zoom-caption"));
        }
      }
    });

    // Global keyboard shortcuts
    document.addEventListener("keydown", function (ev) {
      wakeHud();
      if (ev.metaKey || ev.ctrlKey || ev.altKey) return;
      var tag = (ev.target && ev.target.tagName) || "";
      if (tag === "SELECT" || tag === "INPUT" || tag === "TEXTAREA") return;

      var k = ev.key;
      if (k === "Escape") {
        if (state.zoomOpen) closeZoom();
        else if (state.overviewOpen) setOverview(false);
        else if (state.notesOpen) setNotes(false);
        return;
      }
      if (k === "ArrowRight" || k === "PageDown" || k === " ") {
        if (!state.overviewOpen && !state.zoomOpen) {
          ev.preventDefault();
          next();
        }
      } else if (k === "ArrowLeft" || k === "PageUp") {
        if (!state.overviewOpen && !state.zoomOpen) {
          ev.preventDefault();
          prev();
        }
      } else if (k === "Home") {
        ev.preventDefault();
        goTo(0);
      } else if (k === "End") {
        ev.preventDefault();
        goTo(state.deck.slides.length - 1, { revealAll: true });
      } else if (k === "t" || k === "T") {
        applyTheme(state.theme === "dark" ? "light" : "dark");
      } else if (k === "m" || k === "M") {
        cycleTransition();
      } else if (k === "o" || k === "O" || k === "g" || k === "G") {
        setOverview(!state.overviewOpen);
      } else if (k === "n" || k === "N") {
        setNotes(!state.notesOpen);
      } else if (k === "f" || k === "F") {
        toggleFullscreen();
      } else if (k === "p" || k === "P") {
        window.print();
      }
    });

    // Touch swipe navigation
    var touchX = null;
    els.viewport.addEventListener(
      "touchstart",
      function (ev) {
        if (ev.touches && ev.touches.length === 1) touchX = ev.touches[0].clientX;
      },
      { passive: true }
    );
    els.viewport.addEventListener(
      "touchend",
      function (ev) {
        if (touchX === null || !ev.changedTouches || !ev.changedTouches.length) return;
        var dx = ev.changedTouches[0].clientX - touchX;
        touchX = null;
        if (Math.abs(dx) > 48) {
          if (dx < 0) next();
          else prev();
        }
      },
      { passive: true }
    );
  }

  function populateDeckSelect() {
    var decks = window.PENS_DECKS || {};
    els.deckSelect.innerHTML = Object.keys(decks)
      .map(function (id) {
        return '<option value="' + window.PENS_RENDERERS.esc(id) + '">' + window.PENS_RENDERERS.esc(decks[id].label || id) + "</option>";
      })
      .join("");
  }

  function init() {
    els.viewport = qs("#deck-viewport");
    els.stage = qs("#deck-stage");
    els.slidesLayer = qs("#slides-layer");
    els.progressBar = qs("#progress-bar");
    els.hud = qs("#deck-hud");
    els.deckSelect = qs("#deck-select");
    els.btnPrev = qs("#btn-prev");
    els.btnNext = qs("#btn-next");
    els.counter = qs("#hud-counter");
    els.btnTheme = qs("#btn-theme");
    els.themeLabel = qs("#theme-label");
    els.btnTrans = qs("#btn-trans");
    els.transLabel = qs("#trans-label");
    els.btnOverview = qs("#btn-overview");
    els.btnNotes = qs("#btn-notes");
    els.btnPrint = qs("#btn-print");
    els.btnFull = qs("#btn-full");
    els.overviewModal = qs("#overview-modal");
    els.overviewTitle = qs("#overview-title");
    els.overviewGrid = qs("#overview-grid");
    els.overviewClose = qs("#overview-close");
    els.notesDrawer = qs("#notes-drawer");
    els.notesTitle = qs("#notes-title");
    els.notesBody = qs("#notes-body");
    els.notesText = qs("#notes-text");
    els.notesNext = qs("#notes-next");
    els.notesClose = qs("#notes-close");
    els.timerDisplay = qs("#timer-display");
    els.btnTimer = qs("#btn-timer");
    els.btnTimerReset = qs("#btn-timer-reset");
    els.zoomModal = qs("#zoom-modal");
    els.zoomPanel = qs("#zoom-panel");
    els.zoomCaption = qs("#zoom-caption");

    parseInitialParams();
    populateDeckSelect();
    applyTheme(state.theme);
    applyTransition(state.transition);
    updateScale();
    bindEvents();
    loadDeck(state.deckId, state.index);
    wakeHud();

    // Clean API for automated QA verification
    window.__DECK_API__ = {
      getState: function () {
        return {
          deckId: state.deckId,
          index: state.index,
          total: state.deck ? state.deck.slides.length : 0,
          mainTotal: state.mainTotal,
          theme: state.theme,
          transition: state.transition,
          notesOpen: state.notesOpen,
          overviewOpen: state.overviewOpen,
          zoomOpen: state.zoomOpen,
        };
      },
      loadDeck: loadDeck,
      goTo: goTo,
      next: next,
      prev: prev,
      applyTheme: applyTheme,
      applyTransition: applyTransition,
      setOverview: setOverview,
      setNotes: setNotes,
      openZoom: openZoom,
      closeZoom: closeZoom,
      deckIds: function () {
        return Object.keys(window.PENS_DECKS || {});
      },
    };
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
