/* Modular Academic Slide Layout Renderers for PENS Progress & Defense Decks.
 * Classic script (zero ES module / fetch / CORS issues on file:// double-click).
 * Provides 11 layout types: cover, section, kpi-grid, two-col, figure-insight,
 * table, demo-split, issues-roadmap, conclusion, references, appendix.
 */
(function () {
  "use strict";

  var LOGO_PATH = "assets/logo-pens.png";

  function esc(val) {
    return String(val == null ? "" : val)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  // Safely format inline `code` and **bold** inside plain text strings
  function fmt(val) {
    var safe = esc(val);
    safe = safe.replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
    safe = safe.replace(/`([^`]+)`/g, '<code class="mono">$1</code>');
    return safe;
  }

  function statusClass(tone) {
    var map = {
      teal: "status-teal",
      ok: "status-teal",
      amber: "status-amber",
      warn: "status-amber",
      danger: "status-danger",
      missing: "status-danger",
      blue: "status-blue",
      info: "status-blue",
      olive: "status-olive",
      accent: "status-olive",
    };
    return map[tone] || "";
  }

  function renderPill(label, tone) {
    return (
      '<span class="status-pill ' +
      statusClass(tone) +
      '"><span class="status-dot"></span>' +
      esc(label) +
      "</span>"
    );
  }

  function renderBullets(items, opts) {
    var large = opts && opts.large;
    var fragment = opts && opts.fragment;
    var baseStagger = (opts && opts.staggerStart) || 0;
    return (
      '<ul class="bullet-list">' +
      (items || [])
        .map(function (it, idx) {
          var attrs = "";
          if (fragment && it.fragment !== false) {
            attrs = ' data-fragment="' + (idx + 1) + '"';
          } else {
            attrs = ' data-stagger style="--i:' + (baseStagger + idx) + '"';
          }
          var lead = it.lead ? '<span class="bullet-lead">' + fmt(it.lead) + "</span> " : "";
          var text = typeof it === "string" ? fmt(it) : fmt(it.text || "");
          return (
            '<li class="bullet-item' +
            (large ? " is-lg" : "") +
            '"' +
            attrs +
            '><span class="bullet-marker" aria-hidden="true"></span><div>' +
            lead +
            text +
            "</div></li>"
          );
        })
        .join("") +
      "</ul>"
    );
  }

  function renderHeader(slide, deck, index) {
    var slides = deck.slides || [];
    var tabs = deck.navTabs || [];
    var primaryTabs = tabs.filter(function (t) { return !t.secondary; });
    var secondaryTabs = tabs.filter(function (t) { return !!t.secondary; });

    function makeTabBtn(tab) {
      var isCur = tab.activeOn
        ? tab.activeOn.indexOf(index) >= 0
        : tab.index === index;
      return (
        '<button type="button" class="breadcrumb-item' +
        (isCur ? " is-current" : "") +
        '" data-go="' +
        tab.index +
        '"' +
        (isCur ? ' aria-current="page"' : "") +
        ">" +
        esc(tab.label) +
        "</button>"
      );
    }

    var primaryHtml = primaryTabs.map(makeTabBtn).join("");
    var secondaryHtml = secondaryTabs.length
      ? '<div class="topnav-group topnav-secondary">' + secondaryTabs.map(makeTabBtn).join("") + "</div>"
      : "";

    var jumpsHtml = slides
      .map(function (s, i) {
        var sep = s.appendix && i > 0 && !slides[i - 1].appendix ? '<span class="jump-sep" aria-hidden="true"></span>' : "";
        var lbl = s.displayNum ? s.displayNum : String(i + 1).padStart(2, "0");
        var isCur = i === index;
        return (
          sep +
          '<button type="button" class="jump-btn' +
          (isCur ? " is-current" : "") +
          '" data-go="' +
          i +
          '" title="' +
          esc((lbl + " · " + (s.title || s.badge || s.layout))) +
          '"' +
          (isCur ? ' aria-current="page"' : "") +
          ">" +
          esc(lbl) +
          "</button>"
        );
      })
      .join("");

    var shortInst = deck.headerInst || "PENS · D4 Teknik Telekomunikasi";
    return (
      '<header class="slide-header">' +
      '<div class="topbar-row-1">' +
      '<button type="button" class="header-brand-btn" data-go="0" title="Ke Slide 1: Sampul">' +
      '<span class="pens-logo-wrap pens-logo-header">' +
      '<img src="' +
      LOGO_PATH +
      '" alt="Logo PENS">' +
      "</span>" +
      '<span class="header-brand-text">' +
      esc(shortInst) +
      "</span>" +
      "</button>" +
      '<nav class="slide-jumper" aria-label="Lompat ke slide">' +
      jumpsHtml +
      "</nav>" +
      "</div>" +
      '<nav class="topbar-row-2" aria-label="Navigasi utama">' +
      '<div class="topnav-group">' +
      primaryHtml +
      "</div>" +
      secondaryHtml +
      "</nav>" +
      "</header>"
    );
  }

  function renderFooter(slide, index, total) {
    var isAppendix = slide.appendix;
    var label;
    if (slide.displayNum) {
      label = slide.displayNum;
    } else if (isAppendix) {
      label = slide.appendixLabel || "Lampiran";
    } else {
      var pad = function (n) {
        return String(n).padStart(2, "0");
      };
      label = pad(index + 1) + " / " + pad(total);
    }
    return (
      '<footer class="slide-footer">' +
      '<div class="footer-source">' +
      fmt(slide.source || "") +
      "</div>" +
      '<div class="footer-right">' +
      '<span class="footer-num">' +
      esc(label) +
      "</span>" +
      "</div>" +
      "</footer>"
    );
  }

  function renderTitleGroup(slide) {
    if (!slide.title) return "";
    var kicker = slide.kicker ? '<div class="slide-kicker">' + esc(slide.kicker) + "</div>" : "";
    var subtitle = slide.subtitle ? '<p class="slide-subtitle">' + fmt(slide.subtitle) + "</p>" : "";
    return (
      '<div class="slide-title-group" data-stagger style="--i:0">' +
      kicker +
      '<h1 class="slide-title">' +
      fmt(slide.title) +
      "</h1>" +
      subtitle +
      "</div>"
    );
  }

  /* ---------- Individual Layout Body Renderers ---------- */

  function renderCover(slide) {
    var advisors = (slide.advisors || [])
      .map(function (a) {
        return (
          '<div class="cover-advisor-item">' +
          '<div class="cover-meta-primary">' +
          esc(a.name) +
          "</div>" +
          '<div class="cover-meta-sub">' +
          esc(a.id || "") +
          (a.role ? " · " + esc(a.role) : "") +
          "</div>" +
          "</div>"
        );
      })
      .join("");

    return (
      '<div class="cover-top" data-stagger style="--i:0">' +
      '<div class="cover-inst">' +
      '<span class="pens-logo-wrap pens-logo-cover">' +
      '<img src="' +
      LOGO_PATH +
      '" alt="Logo Politeknik Elektronika Negeri Surabaya">' +
      "</span>" +
      '<div class="cover-inst-text">' +
      '<div class="cover-inst-name">' +
      esc(slide.institution || "POLITEKNIK ELEKTRONIKA NEGERI SURABAYA") +
      "</div>" +
      '<div class="cover-inst-dept">' +
      esc(slide.department || "DEPARTEMEN TEKNIK ELEKTRO · PRODI D4 TEKNIK TELEKOMUNIKASI") +
      "</div>" +
      "</div>" +
      "</div>" +
      '<div class="cover-badge">' +
      esc(slide.badge || "Progres Proyek Akhir") +
      "</div>" +
      "</div>" +
      '<div class="cover-center" data-stagger style="--i:1">' +
      (slide.eyebrow ? '<div class="cover-eyebrow">' + fmt(slide.eyebrow) + "</div>" : "") +
      '<h1 class="cover-title">' +
      fmt(slide.title) +
      "</h1>" +
      (slide.lead ? '<p class="cover-lead">' + fmt(slide.lead) + "</p>" : "") +
      "</div>" +
      '<div data-stagger style="--i:2">' +
      '<div class="cover-rule"></div>' +
      '<div class="cover-meta">' +
      '<div class="cover-meta-col">' +
      '<div class="cover-meta-label">' +
      esc(slide.authorLabel || "Penyusun") +
      "</div>" +
      '<div class="cover-meta-primary">' +
      esc(slide.author || "") +
      "</div>" +
      '<div class="cover-meta-sub">' +
      esc(slide.authorId || "") +
      "</div>" +
      "</div>" +
      '<div class="cover-meta-col">' +
      '<div class="cover-meta-label">Dosen Pembimbing</div>' +
      '<div class="cover-advisor-list">' +
      advisors +
      "</div>" +
      "</div>" +
      '<div class="cover-meta-col">' +
      '<div class="cover-meta-label">' +
      esc(slide.dateLabel || "Tahun Akademik") +
      "</div>" +
      '<div class="cover-meta-primary">' +
      esc(slide.dateValue || "2026") +
      "</div>" +
      '<div class="cover-meta-sub">' +
      esc(slide.location || "Surabaya, Indonesia") +
      "</div>" +
      "</div>" +
      "</div>" +
      "</div>"
    );
  }

  function renderSection(slide) {
    return (
      '<div class="section-layout">' +
      '<div data-stagger style="--i:0">' +
      '<div class="section-number">' +
      esc(slide.number || "01") +
      "</div>" +
      '<h1 class="section-title">' +
      fmt(slide.title) +
      "</h1>" +
      (slide.lead ? '<p class="section-lead">' + fmt(slide.lead) + "</p>" : "") +
      "</div>" +
      '<div class="card" data-stagger style="--i:1">' +
      '<div class="card-eyebrow">' +
      esc(slide.previewLabel || "Fokus Pembahasan") +
      "</div>" +
      renderBullets(slide.points || [], { large: true, staggerStart: 2 }) +
      "</div>" +
      "</div>"
    );
  }

  function renderKpiGrid(slide) {
    var kpis = (slide.kpis || [])
      .map(function (k, idx) {
        var countAttrs = "";
        if (typeof k.countTo === "number") {
          countAttrs =
            ' data-count-to="' +
            k.countTo +
            '" data-decimals="' +
            (k.decimals || 0) +
            '" data-prefix="' +
            esc(k.prefix || "") +
            '" data-suffix="' +
            esc(k.suffix || "") +
            '"';
        }
        return (
          '<div class="kpi-card" data-stagger style="--i:' +
          (idx + 1) +
          '">' +
          '<div class="kpi-label"><span>' +
          esc(k.label) +
          "</span>" +
          (k.dotTone ? '<span class="kpi-status-dot tone-' + esc(k.dotTone) + '" aria-hidden="true"></span>' : "") +
          "</div>" +
          '<div class="kpi-value"' +
          countAttrs +
          ">" +
          esc(k.value) +
          (k.unit ? '<span class="kpi-unit">' + esc(k.unit) + "</span>" : "") +
          "</div>" +
          '<div class="kpi-sub">' +
          fmt(k.sub || "") +
          "</div>" +
          "</div>"
        );
      })
      .join("");

    var milestones = (slide.milestones || [])
      .map(function (m, idx) {
        var toneClass = m.tone ? " tone-" + m.tone : "";
        return (
          '<div class="milestone-item" data-stagger style="--i:' +
          (idx + 2) +
          '">' +
          '<div>' +
          '<div class="milestone-top">' +
          '<div class="milestone-name">' +
          esc(m.name) +
          "</div>" +
          renderPill(m.status, m.tone) +
          "</div>" +
          '<div class="milestone-desc" style="margin-top:5px">' +
          fmt(m.desc || "") +
          "</div>" +
          "</div>" +
          '<div class="meter-track" aria-label="Progres ' +
          esc(m.name) +
          '"><div class="meter-fill' +
          toneClass +
          '" style="width:' +
          Math.max(0, Math.min(100, m.pct || 0)) +
          '%"></div></div>' +
          "</div>"
        );
      })
      .join("");

    var milestoneSection = slide.milestones && slide.milestones.length
      ? '<div class="milestone-panel" data-stagger style="--i:2">' +
        '<div class="milestone-header">' +
        '<div class="card-title">' +
        esc(slide.milestoneTitle || "Status Milestone Proyek Akhir") +
        "</div>" +
        (slide.milestoneMeta ? '<span class="card-eyebrow">' + esc(slide.milestoneMeta) + "</span>" : "") +
        "</div>" +
        '<div class="milestone-grid">' +
        milestones +
        "</div>" +
        "</div>"
      : "";

    return '<div class="kpi-row">' + kpis + "</div>" + milestoneSection;
  }

  function renderTwoCol(slide) {
    var cols = (slide.columns || [])
      .map(function (c, idx) {
        var pill = c.badge ? renderPill(c.badge, c.tone) : "";
        var header =
          '<div style="display:flex;align-items:center;justify-content:space-between;gap:12px">' +
          '<div>' +
          (c.eyebrow ? '<div class="card-eyebrow" style="margin-bottom:4px">' + esc(c.eyebrow) + "</div>" : "") +
          '<h2 class="card-title">' +
          fmt(c.title || "") +
          "</h2>" +
          "</div>" +
          pill +
          "</div>";
        var callout = c.callout
          ? '<div class="callout' +
            (c.callout.tone ? " tone-" + c.callout.tone : "") +
            '" style="margin-top:auto">' +
            '<div class="callout-label">' +
            esc(c.callout.label) +
            "</div>" +
            '<div class="callout-text">' +
            fmt(c.callout.text) +
            "</div>" +
            "</div>"
          : "";
        return (
          '<div class="card" data-stagger style="--i:' +
          (idx + 1) +
          '">' +
          header +
          renderBullets(c.items || [], { large: !!c.large, fragment: !!slide.fragmentSteps, staggerStart: idx + 1 }) +
          callout +
          "</div>"
        );
      })
      .join("");

    var strip = slide.strip
      ? '<div class="strip-note" data-stagger style="--i:3"><span>' +
        fmt(slide.strip.text) +
        "</span></div>"
      : "";

    return '<div class="two-col-grid">' + cols + "</div>" + strip;
  }

  function renderFigureInsight(slide) {
    if (slide.figureTop) {
      var topCallout = slide.callout
        ? '<div class="callout callout-standalone' +
          (slide.callout.tone ? " tone-" + slide.callout.tone : "") +
          '" data-stagger style="--i:3;margin:0;justify-content:center">' +
          '<div class="callout-label">' +
          esc(slide.callout.label || "Inti Temuan") +
          "</div>" +
          '<div class="callout-text">' +
          fmt(slide.callout.text) +
          "</div>" +
          "</div>"
        : "";
      return (
        '<div class="fig-insight-stack">' +
        '<div class="figure-panel" data-stagger style="--i:1">' +
        '<div class="figure-stage" role="button" tabindex="0" data-zoom-src="' +
        esc(slide.figure) +
        '" data-zoom-caption="' +
        esc(slide.caption || slide.title) +
        '" aria-label="Perbesar gambar">' +
        '<img src="' +
        esc(slide.figure) +
        '" alt="' +
        esc(slide.alt || slide.caption || slide.title) +
        '">' +
        "</div>" +
        '<div class="figure-caption"><span>' +
        fmt(slide.caption || "") +
        '</span><span class="zoom-hint">[klik untuk perbesar]</span></div>' +
        "</div>" +
        '<div class="insight-card-row">' +
        '<div class="card" data-stagger style="--i:2">' +
        '<div class="card-eyebrow">' +
        esc(slide.insightTitle || "Aliran Data") +
        "</div>" +
        renderBullets(slide.insights || [], { fragment: !!slide.fragmentSteps, staggerStart: 2 }) +
        "</div>" +
        topCallout +
        "</div>" +
        "</div>"
      );
    }

    var styleCols = slide.figureRatio ? ' style="--fig-cols:' + esc(slide.figureRatio) + '"' : "";
    var mini = "";
    if (slide.metrics && slide.metrics.length) {
      mini =
        '<div class="mini-metrics" data-stagger style="--i:2">' +
        slide.metrics
          .map(function (m) {
            return (
              '<div class="mini-metric">' +
              '<span class="mini-metric-label">' +
              esc(m.label) +
              "</span>" +
              '<span class="mini-metric-val">' +
              fmt(m.value) +
              "</span>" +
              "</div>"
            );
          })
          .join("") +
        "</div>";
    }

    var callout = slide.callout
      ? '<div class="callout' +
        (slide.callout.tone ? " tone-" + slide.callout.tone : "") +
        '" ' +
        (slide.fragmentSteps ? 'data-fragment="99"' : 'data-stagger style="--i:3"') +
        ">" +
        '<div class="callout-label">' +
        esc(slide.callout.label || "Inti Temuan") +
        "</div>" +
        '<div class="callout-text">' +
        fmt(slide.callout.text) +
        "</div>" +
        "</div>"
      : "";

    return (
      '<div class="fig-insight-grid"' +
      styleCols +
      ">" +
      '<div class="figure-panel" data-stagger style="--i:1">' +
      '<div class="figure-stage" role="button" tabindex="0" data-zoom-src="' +
      esc(slide.figure) +
      '" data-zoom-caption="' +
      esc(slide.caption || slide.title) +
      '" aria-label="Perbesar gambar">' +
      '<img src="' +
      esc(slide.figure) +
      '" alt="' +
      esc(slide.alt || slide.caption || slide.title) +
      '">' +
      "</div>" +
      '<div class="figure-caption"><span>' +
      fmt(slide.caption || "") +
      '</span><span class="zoom-hint">[klik untuk perbesar]</span></div>' +
      "</div>" +
      '<div class="insight-panel">' +
      mini +
      '<div class="card insight-card" data-stagger style="--i:2">' +
      '<div class="card-eyebrow">' +
      esc(slide.insightTitle || "Interpretasi Utama") +
      "</div>" +
      renderBullets(slide.insights || [], { fragment: !!slide.fragmentSteps, staggerStart: 2 }) +
      callout +
      "</div>" +
      "</div>" +
      "</div>"
    );
  }

  function renderTableMarkup(tbl, compact) {
    var cols = tbl.columns || [];
    var ths = cols
      .map(function (c) {
        var cls = c.align === "right" ? ' class="cell-num"' : c.align === "center" ? ' class="cell-center"' : "";
        var w = c.width ? ' style="width:' + esc(c.width) + '"' : "";
        return "<th" + cls + w + ">" + fmt(c.label) + "</th>";
      })
      .join("");

    var rows = (tbl.rows || [])
      .map(function (row) {
        var tds = row
          .map(function (cell, ci) {
            var col = cols[ci] || {};
            var classes = [];
            if (col.align === "right") classes.push("cell-num");
            if (col.align === "center") classes.push("cell-center");
            if (col.strong) classes.push("cell-strong");
            var content;
            if (cell && typeof cell === "object") {
              if (cell.pill) {
                content = renderPill(cell.pill, cell.tone);
              } else {
                content = fmt(cell.text || "");
              }
              if (cell.strong) classes.push("cell-strong");
            } else {
              content = fmt(cell);
            }
            var clsAttr = classes.length ? ' class="' + classes.join(" ") + '"' : "";
            return "<td" + clsAttr + ">" + content + "</td>";
          })
          .join("");
        return "<tr>" + tds + "</tr>";
      })
      .join("");

    return (
      '<table class="data-table' +
      (compact ? " is-compact" : "") +
      '">' +
      "<thead><tr>" +
      ths +
      "</tr></thead>" +
      "<tbody>" +
      rows +
      "</tbody></table>"
    );
  }

  function renderTable(slide) {
    var note = slide.note ? '<div class="table-note">' + fmt(slide.note) + "</div>" : "";
    return (
      '<div class="table-card" data-stagger style="--i:1">' +
      renderTableMarkup(slide.table || {}, !!slide.compact) +
      note +
      "</div>"
    );
  }

  function renderDemoSplit(slide) {
    var screens = (slide.screens || [])
      .map(function (s, idx) {
        return (
          '<div class="demo-screen-col" data-stagger style="--i:' +
          (idx + 1) +
          '">' +
          '<div class="figure-stage" role="button" tabindex="0" data-zoom-src="' +
          esc(s.src) +
          '" data-zoom-caption="' +
          esc(s.caption || "") +
          '" aria-label="Perbesar tangkapan layar">' +
          '<img src="' +
          esc(s.src) +
          '" alt="' +
          esc(s.caption || "") +
          '">' +
          "</div>" +
          '<div class="figure-caption"><span>' +
          fmt(s.caption || "") +
          '</span><span class="zoom-hint">[zoom]</span></div>' +
          "</div>"
        );
      })
      .join("");

    var caps = (slide.capabilities || [])
      .map(function (c, idx) {
        return (
          '<div class="demo-cap-card" data-stagger style="--i:' +
          (idx + 2) +
          '">' +
          '<div class="card-eyebrow">' +
          esc(c.eyebrow || "") +
          "</div>" +
          '<div class="demo-cap-title">' +
          fmt(c.title) +
          "</div>" +
          '<div class="demo-cap-text">' +
          fmt(c.text) +
          "</div>" +
          "</div>"
        );
      })
      .join("");

    return (
      '<div class="demo-layout">' +
      '<div class="demo-screens">' +
      screens +
      "</div>" +
      '<div class="demo-caps">' +
      caps +
      "</div>" +
      "</div>"
    );
  }

  function renderIssuesRoadmap(slide) {
    var rows = (slide.items || [])
      .map(function (it, idx) {
        return (
          '<div class="roadmap-row" data-stagger style="--i:' +
          (idx + 1) +
          '">' +
          '<div class="roadmap-idx">' +
          String(idx + 1).padStart(2, "0") +
          "</div>" +
          '<div class="roadmap-issue">' +
          '<div class="roadmap-issue-title">' +
          fmt(it.title) +
          "</div>" +
          '<div class="roadmap-issue-ev">' +
          fmt(it.evidence || "") +
          "</div>" +
          "</div>" +
          '<div class="roadmap-action"><strong>' +
          esc(it.actionLabel || "Tindak lanjut:") +
          "</strong> " +
          fmt(it.action || "") +
          "</div>" +
          "<div>" +
          renderPill(it.status, it.tone) +
          "</div>" +
          "</div>"
        );
      })
      .join("");

    var strip = slide.strip
      ? '<div class="strip-note" data-stagger style="--i:6"><span>' +
        fmt(slide.strip.text) +
        "</span></div>"
      : "";

    return '<div class="roadmap-list">' + rows + "</div>" + strip;
  }

  function renderConclusion(slide) {
    var cards = (slide.takeaways || [])
      .map(function (t, idx) {
        return (
          '<div class="conclusion-card" data-stagger style="--i:' +
          (idx + 1) +
          '">' +
          '<div class="conclusion-card-top">' +
          '<div class="conclusion-num">0' +
          (idx + 1) +
          "</div>" +
          '<h2 class="conclusion-card-title">' +
          fmt(t.title) +
          "</h2>" +
          '<p class="conclusion-card-body">' +
          fmt(t.text) +
          "</p>" +
          "</div>" +
          (t.metric ? '<div class="conclusion-card-metric">' + esc(t.metric) + "</div>" : "") +
          "</div>"
        );
      })
      .join("");

    var qa = slide.qa || {};
    return (
      '<div class="conclusion-grid">' +
      cards +
      "</div>" +
      '<div class="conclusion-qa-bar" data-stagger style="--i:4">' +
      '<div>' +
      '<div class="qa-title">' +
      esc(qa.title || "Siap Diskusi & Tanya Jawab") +
      "</div>" +
      '<div class="qa-sub">' +
      fmt(qa.subtitle || "Slide kesimpulan tetap ditampilkan selama sesi Q&A.") +
      "</div>" +
      "</div>" +
      '<div class="qa-identity">' +
      fmt(qa.identity || "") +
      "</div>" +
      (qa.appendixBtn
        ? '<button type="button" class="qa-hint-btn" data-action="open-overview">' +
          esc(qa.appendixBtn) +
          "</button>"
        : "<div></div>") +
      "</div>"
    );
  }

  function renderReferences(slide) {
    var items = (slide.refs || [])
      .map(function (r, idx) {
        return (
          '<div class="ref-item" data-stagger style="--i:' +
          Math.min(idx + 1, 6) +
          '">' +
          '<div class="ref-num">[' +
          (idx + 1) +
          "]</div>" +
          "<div>" +
          "<div>" +
          esc(r.authors) +
          ' ("<span class="ref-title">' +
          esc(r.title) +
          '</span>")</div>' +
          '<div class="ref-meta">' +
          esc(r.venue) +
          "</div>" +
          "</div>" +
          "</div>"
        );
      })
      .join("");
    return '<div class="refs-grid">' + items + "</div>";
  }

  function renderAppendix(slide) {
    if (slide.variant === "multi-figure") {
      var figs = (slide.figures || [])
        .map(function (f, idx) {
          return (
            '<div class="multi-fig-col" data-stagger style="--i:' +
            (idx + 1) +
            '">' +
            '<div class="figure-stage" role="button" tabindex="0" data-zoom-src="' +
            esc(f.src) +
            '" data-zoom-caption="' +
            esc(f.caption || "") +
            '" aria-label="Perbesar diagram">' +
            '<img src="' +
            esc(f.src) +
            '" alt="' +
            esc(f.caption || "") +
            '">' +
            "</div>" +
            '<div class="figure-caption"><span>' +
            fmt(f.caption || "") +
            '</span><span class="zoom-hint">[zoom]</span></div>' +
            "</div>"
          );
        })
        .join("");

      var formulas = (slide.formulas || [])
        .map(function (fm, idx) {
          return (
            '<div class="formula-card" data-stagger style="--i:' +
            (idx + 2) +
            '">' +
            '<div class="formula-name">' +
            esc(fm.name) +
            "</div>" +
            '<div class="formula-expr">' +
            esc(fm.expr) +
            "</div>" +
            "</div>"
          );
        })
        .join("");

      return (
        '<div class="multi-fig-layout">' +
        figs +
        '<div class="formula-grid-2x2">' +
        formulas +
        "</div>" +
        "</div>"
      );
    }

    // Default appendix variant: compact table + key-value profile grid
    var kv = (slide.kvItems || [])
      .map(function (item) {
        return (
          '<div class="kv-row"><span class="kv-key">' +
          esc(item.k) +
          '</span><span class="kv-val">' +
          esc(item.v) +
          "</span></div>"
        );
      })
      .join("");

    return (
      '<div class="appendix-split">' +
      '<div class="table-card" data-stagger style="--i:1">' +
      renderTableMarkup(slide.table || {}, true) +
      (slide.note ? '<div class="table-note">' + fmt(slide.note) + "</div>" : "") +
      "</div>" +
      '<div class="card" data-stagger style="--i:2">' +
      '<div class="card-eyebrow">' +
      esc(slide.kvEyebrow || "Konfigurasi Teknis") +
      "</div>" +
      '<h2 class="card-title">' +
      esc(slide.kvTitle || "Profil Parameter") +
      "</h2>" +
      '<div class="kv-grid">' +
      kv +
      "</div>" +
      (slide.kvNote
        ? '<div class="callout" style="margin-top:auto"><div class="callout-label">Catatan</div><div class="callout-text">' +
          fmt(slide.kvNote) +
          "</div></div>"
        : "") +
      "</div>" +
      "</div>"
    );
  }

  var LAYOUTS = {
    cover: renderCover,
    section: renderSection,
    "kpi-grid": renderKpiGrid,
    "two-col": renderTwoCol,
    "figure-insight": renderFigureInsight,
    table: renderTable,
    "demo-split": renderDemoSplit,
    "issues-roadmap": renderIssuesRoadmap,
    conclusion: renderConclusion,
    references: renderReferences,
    appendix: renderAppendix,
  };

  function renderSlide(slide, index, mainTotal, deck) {
    var renderer = LAYOUTS[slide.layout] || renderTwoCol;
    var isCover = slide.layout === "cover";
    var cls = "slide slide-" + slide.layout + (slide.appendix ? " is-appendix" : "");
    var header = renderHeader(slide, deck, index);
    var footer = isCover ? "" : renderFooter(slide, index, mainTotal);
    var titleGroup = isCover || slide.layout === "section" ? "" : renderTitleGroup(slide);
    var bodyContent = renderer(slide);
    var bodyWrapped = isCover || slide.layout === "section"
      ? bodyContent
      : titleGroup + '<div class="slide-body">' + bodyContent + "</div>";

    return (
      '<section class="' +
      cls +
      '" data-index="' +
      index +
      '" data-layout="' +
      esc(slide.layout) +
      '" aria-label="Slide ' +
      (index + 1) +
      '">' +
      header +
      '<main class="slide-main">' +
      bodyWrapped +
      "</main>" +
      footer +
      "</section>"
    );
  }

  window.PENS_RENDERERS = {
    esc: esc,
    fmt: fmt,
    renderSlide: renderSlide,
  };
})();
