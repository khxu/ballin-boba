/* Progressive enhancement for the unified Score Explorer:
 * Hovering, focusing, or clicking any dimension in the index or SVG dot plot
 * enlarges its dot and updates the cross-shop comparison panel.
 */
(() => {
  const explorers = document.querySelectorAll("[data-score-explorer='true']");
  if (explorers.length === 0) return;

  function scoreToPercent(score) {
    const clamped = Math.max(1, Math.min(10, score));
    return ((clamped - 1) / 9) * 100;
  }

  function pluralize(count, singular) {
    return `${count} ${singular}${count === 1 ? "" : "s"}`;
  }

  function createEl(tag, className, text) {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (text != null) el.textContent = text;
    return el;
  }

  explorers.forEach((root) => {
    const dataScript = root.querySelector("script[data-se-data='true']");
    if (!dataScript || !dataScript.textContent) return;

    let payload;
    try {
      payload = JSON.parse(dataScript.textContent);
    } catch {
      return;
    }

    const indexButtons = Array.from(root.querySelectorAll(".se-index-btn[data-metric-key]"));
    const svgRows = Array.from(root.querySelectorAll(".se-row[data-metric-key]"));
    const compDot = root.querySelector("[data-se-comp-dot='true']");
    const compTitle = root.querySelector("[data-se-comp-title='true']");
    const compBlurb = root.querySelector("[data-se-comp-blurb='true']");
    const compRank = root.querySelector("[data-se-comp-rank='true']");
    const compBreakdown = root.querySelector("[data-se-comp-breakdown='true']");
    const compList = root.querySelector("[data-se-comp-list='true']");
    const liveRegion = root.querySelector("[data-se-live='true']");

    const metricKeys = indexButtons.map((btn) => btn.getAttribute("data-metric-key"));
    let activeKey = payload.defaultKey || metricKeys[0];
    let pinnedKey = null;

    root.classList.add("has-active");

    function renderComparison(metric) {
      if (!metric) return;
      if (compDot) compDot.style.backgroundColor = metric.color;
      if (compTitle) {
        compTitle.textContent = `${metric.label} across ${payload.comparisonScopeLabel || "shops"}`;
      }
      if (compBlurb) compBlurb.textContent = metric.blurb;

      const comps = Array.isArray(metric.comparisons) ? metric.comparisons : [];
      const currentIdx = comps.findIndex((c) => c.isCurrent);
      if (compRank) {
        compRank.textContent =
          currentIdx >= 0 && comps.length > 1
            ? `Rank #${currentIdx + 1} of ${comps.length}`
            : pluralize(metric.count || 0, "drinker");
      }

      if (compBreakdown) {
        if (metric.min != null && metric.max != null) {
          compBreakdown.textContent =
            metric.min === metric.max
              ? `All scored ${metric.min}`
              : `Range ${metric.min}–${metric.max}`;
        } else {
          compBreakdown.textContent = "No ratings yet";
        }
      }

      if (!compList) return;
      compList.textContent = "";

      if (comps.length === 0) {
        compList.appendChild(
          createEl(
            "p",
            "text-xs text-neutral-500",
            "No shop comparisons available yet for this dimension.",
          ),
        );
        return;
      }

      const frag = document.createDocumentFragment();
      for (const entry of comps) {
        const pct = scoreToPercent(entry.score);
        const delta =
          metric.average != null && !entry.isCurrent ? entry.score - metric.average : null;
        const deltaLabel =
          delta == null
            ? null
            : Math.abs(delta) < 0.05
              ? "same"
              : `${delta > 0 ? "+" : "−"}${Math.abs(delta).toFixed(1)}`;

        const row = createEl(
          "div",
          `se-comp-row grid items-center gap-2 rounded-lg border px-3 py-2 sm:grid-cols-[12.5rem_minmax(0,1fr)_5.5rem] ${
            entry.isCurrent
              ? "border-neutral-900/20 bg-white shadow-sm"
              : "border-neutral-200/70 bg-white/70"
          }`,
        );

        const left = createEl("div", "min-w-0");
        const titleLine = createEl("div", "flex items-center gap-1.5");
        if (entry.href) {
          const link = createEl(
            "a",
            "truncate text-xs font-semibold text-neutral-800 hover:underline",
            entry.label,
          );
          link.href = entry.href;
          titleLine.appendChild(link);
        } else {
          titleLine.appendChild(
            createEl("span", "truncate text-xs font-bold text-neutral-950", entry.label),
          );
        }
        if (entry.isCurrent) {
          titleLine.appendChild(
            createEl(
              "span",
              "shrink-0 rounded bg-neutral-900 px-1.5 py-0.5 text-[10px] font-medium text-white",
              "this order",
            ),
          );
        }
        left.appendChild(titleLine);
        const sub = entry.sublabel || payload.defaultSublabel || "";
        left.appendChild(
          createEl(
            "p",
            "truncate text-[11px] text-neutral-500",
            `${sub ? `${sub} · ` : ""}${pluralize(entry.reviewersCount, "rating")}`,
          ),
        );
        row.appendChild(left);

        const trackWrap = createEl("div", "relative flex h-6 items-center");
        trackWrap.setAttribute("aria-hidden", "true");
        trackWrap.appendChild(createEl("div", "h-1.5 w-full rounded-full bg-neutral-200/80"));

        const fill = createEl("div", "absolute left-0 h-1.5 rounded-full");
        fill.style.width = `${pct}%`;
        fill.style.backgroundColor = metric.color;
        fill.style.opacity = entry.isCurrent ? "0.9" : "0.45";
        trackWrap.appendChild(fill);

        const dot = createEl(
          "span",
          "absolute top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-sm",
        );
        dot.style.left = `${pct}%`;
        dot.style.width = entry.isCurrent ? "14px" : "10px";
        dot.style.height = entry.isCurrent ? "14px" : "10px";
        dot.style.backgroundColor = metric.color;
        dot.style.opacity = entry.isCurrent ? "1" : "0.75";
        trackWrap.appendChild(dot);
        row.appendChild(trackWrap);

        const right = createEl(
          "div",
          "flex items-baseline justify-end gap-1.5 text-right tabular-nums",
        );
        right.appendChild(
          createEl("span", "text-sm font-bold text-neutral-900", entry.score.toFixed(1)),
        );
        if (deltaLabel) {
          const deltaClass =
            delta > 0.05
              ? "text-[11px] font-medium text-emerald-700"
              : delta < -0.05
                ? "text-[11px] font-medium text-rose-700"
                : "text-[11px] font-medium text-neutral-400";
          right.appendChild(createEl("span", deltaClass, deltaLabel));
        }
        row.appendChild(right);

        frag.appendChild(row);
      }

      compList.appendChild(frag);
    }

    function setActive(key, options = {}) {
      const { announce = false } = options;
      const metric = payload.metrics[key];
      if (!metric) return;
      activeKey = key;

      for (const btn of indexButtons) {
        const match = btn.getAttribute("data-metric-key") === key;
        btn.classList.toggle("is-active", match);
        btn.setAttribute("aria-pressed", match ? "true" : "false");
      }

      for (const row of svgRows) {
        const match = row.getAttribute("data-metric-key") === key;
        row.classList.toggle("is-active", match);
        row.setAttribute("aria-pressed", match ? "true" : "false");
      }

      renderComparison(metric);

      if (announce && liveRegion) {
        const scoreText =
          metric.average != null ? `${metric.average.toFixed(1)} out of 10` : "no ratings";
        const rankIdx = (metric.comparisons || []).findIndex((c) => c.isCurrent);
        const rankText =
          rankIdx >= 0 && metric.comparisons.length > 1
            ? `, ranked ${rankIdx + 1} of ${metric.comparisons.length} shops`
            : "";
        liveRegion.textContent = `${metric.label}: ${scoreText}${rankText}.`;
      }
    }

    function bindTarget(el, list) {
      const key = el.getAttribute("data-metric-key");
      if (!key) return;

      el.addEventListener("mouseenter", () => setActive(key, { announce: false }));
      el.addEventListener("focus", () => setActive(key, { announce: true }));
      el.addEventListener("click", () => {
        pinnedKey = pinnedKey === key ? null : key;
        setActive(key, { announce: true });
      });

      el.addEventListener("keydown", (event) => {
        const idx = list.indexOf(el);
        if (event.key === "ArrowDown" || event.key === "ArrowRight") {
          event.preventDefault();
          const next = list[(idx + 1) % list.length];
          if (next) next.focus();
        } else if (event.key === "ArrowUp" || event.key === "ArrowLeft") {
          event.preventDefault();
          const prev = list[(idx - 1 + list.length) % list.length];
          if (prev) prev.focus();
        } else if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          pinnedKey = pinnedKey === key ? null : key;
          setActive(key, { announce: true });
        }
      });
    }

    indexButtons.forEach((btn) => bindTarget(btn, indexButtons));
    svgRows.forEach((row) => bindTarget(row, svgRows));

    root.addEventListener("mouseleave", () => {
      if (pinnedKey && pinnedKey !== activeKey) {
        setActive(pinnedKey, { announce: false });
      }
    });
  });
})();
