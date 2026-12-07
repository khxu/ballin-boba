import { Hono, type Context } from "hono";
import { getViewer, signInPath, type Viewer } from "../auth/session.ts";
import { Layout } from "../components/Layout.tsx";
import {
  deleteModeratedContentByLogId,
  getModerationSummaryStats,
  listModerationLogs,
  type ModerationLogFilter,
  type ModerationLogRow,
  updateModerationHumanReview,
} from "../db/moderation.ts";
import { getActiveCity, getCities } from "../lib/city-context.ts";
import { formatTimestamp } from "../lib/dates.ts";
import { displayName } from "../lib/format.ts";
import {
  type HumanReviewStatus,
  MAX_MODERATION_REVIEW_NOTES_LENGTH,
  MODERATION_CONTENT_TYPE_LABELS,
  type ModerationContentType,
  parseModerationMode,
} from "../lib/moderation.ts";
import type { AppEnv } from "../types.ts";

export const adminRoutes = new Hono<AppEnv>();

const VALID_MODERATION_FILTERS = new Set<ModerationLogFilter>([
  "queue",
  "blocked",
  "flagged",
  "errors",
  "all",
]);

const VALID_CONTENT_TYPES = new Set<ModerationContentType>(
  Object.keys(MODERATION_CONTENT_TYPE_LABELS) as ModerationContentType[],
);

const VALID_HUMAN_REVIEW_STATUSES = new Set<HumanReviewStatus>([
  "unreviewed",
  "confirmed_safe",
  "confirmed_violation",
  "dismissed",
]);

function requireAdmin(
  c: Context<AppEnv>,
): { viewer: Viewer } | { response: Response | Promise<Response> } {
  const viewer = getViewer(c);
  if (!viewer) {
    return { response: c.redirect(signInPath(c.req.path)) };
  }
  if (!viewer.isAdmin) {
    return {
      response: c.html(
        <Layout
          title="Admin access required"
          viewer={viewer}
          currentPath={c.req.path}
          activeCity={getActiveCity(c)}
          cities={getCities(c)}
        >
          <div class="mx-auto max-w-lg rounded-xl border border-rose-200 bg-white p-6">
            <h1 class="text-xl font-bold text-neutral-900">Admin access required</h1>
            <p class="mt-2 text-sm text-neutral-600">
              Your account (<code>{viewer.email}</code>) doesn't have permission to access the
              admin console.
            </p>
            <p class="mt-4 text-sm">
              <a href="/" class="underline hover:text-neutral-900">Back to boba shops</a>
            </p>
          </div>
        </Layout>,
        403,
      ),
    };
  }
  return { viewer };
}

function moderationConsoleUrl(
  filter: ModerationLogFilter,
  contentType: ModerationContentType | "all",
  extra: { notice?: string; error?: string } = {},
): string {
  const params = new URLSearchParams();
  if (filter !== "queue") params.set("filter", filter);
  if (contentType !== "all") params.set("type", contentType);
  if (extra.notice) params.set("notice", extra.notice);
  if (extra.error) params.set("error", extra.error);
  const qs = params.toString();
  return qs ? `/admin/moderation?${qs}` : "/admin/moderation";
}

function formatProb(value: number | null): string {
  if (value === null) return "—";
  return `${Math.round(value * 100)}%`;
}

function scoreBadgeClass(value: number | null, triggered: boolean): string {
  if (triggered || (value !== null && value >= 0.8)) {
    return "border-rose-300 bg-rose-50 text-rose-900 font-semibold";
  }
  if (value !== null && value >= 0.5) {
    return "border-amber-300 bg-amber-50 text-amber-950 font-medium";
  }
  return "border-neutral-200 bg-neutral-50 text-neutral-600";
}

function decisionBadge(log: ModerationLogRow) {
  if (log.status === "error") {
    return (
      <span class="rounded-full border border-purple-300 bg-purple-50 px-2.5 py-0.5 text-[11px] font-semibold uppercase text-purple-900">
        Error (fail-open)
      </span>
    );
  }
  if (log.status === "skipped") {
    return (
      <span class="rounded-full border border-neutral-300 bg-neutral-100 px-2.5 py-0.5 text-[11px] font-semibold uppercase text-neutral-700">
        Skipped
      </span>
    );
  }
  if (log.decision === "block") {
    return (
      <span class="rounded-full border border-rose-300 bg-rose-100 px-2.5 py-0.5 text-[11px] font-semibold uppercase text-rose-900">
        Blocked
      </span>
    );
  }
  if (log.decision === "flag") {
    return (
      <span class="rounded-full border border-amber-300 bg-amber-100 px-2.5 py-0.5 text-[11px] font-semibold uppercase text-amber-950">
        Flagged
      </span>
    );
  }
  return (
    <span class="rounded-full border border-emerald-300 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold uppercase text-emerald-900">
      Allowed
    </span>
  );
}

adminRoutes.get("/admin", (c) => c.redirect("/admin/moderation", 302));

adminRoutes.get("/admin/moderation", async (c) => {
  const auth = requireAdmin(c);
  if ("response" in auth) return auth.response;

  const rawFilter = (c.req.query("filter") ?? "queue").toLowerCase() as ModerationLogFilter;
  const filter: ModerationLogFilter = VALID_MODERATION_FILTERS.has(rawFilter) ? rawFilter : "queue";

  const rawType = (c.req.query("type") ?? "all").toLowerCase();
  const contentType: ModerationContentType | "all" =
    rawType !== "all" && VALID_CONTENT_TYPES.has(rawType as ModerationContentType)
      ? (rawType as ModerationContentType)
      : "all";

  const [stats, logs] = await Promise.all([
    getModerationSummaryStats(c.env.DB),
    listModerationLogs(c.env.DB, { filter, contentType, limit: 75 }),
  ]);

  const mode = parseModerationMode(c.env.MODERATION_MODE);
  const notice = c.req.query("notice");
  const error = c.req.query("error");

  const filterTabs: Array<{ key: ModerationLogFilter; label: string; count?: number }> = [
    { key: "queue", label: "Needs review", count: stats.unreviewedQueueCount },
    { key: "blocked", label: "Blocked", count: stats.blockCount },
    { key: "flagged", label: "Flagged", count: stats.flagCount },
    { key: "errors", label: "Errors", count: stats.errorCount },
    { key: "all", label: "All recent", count: stats.totalCount },
  ];

  return c.html(
    <Layout
      title="Admin · Content Moderation"
      viewer={auth.viewer}
      currentPath="/admin/moderation"
      activeCity={getActiveCity(c)}
      cities={getCities(c)}
    >
      <div class="space-y-6">
        <div class="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p class="text-xs font-semibold uppercase tracking-wide text-emerald-800">
              Admin Console
            </p>
            <h1 class="text-2xl font-bold tracking-tight">AI Content Moderation</h1>
            <p class="mt-1 text-sm text-neutral-600">
              Real-time submission classifications powered by{" "}
              <code class="text-xs">@cf/cloudflare/clef-flash</code>. Review flagged/blocked items
              and label verdicts to calibrate thresholds over time.
            </p>
          </div>
          <div class="flex flex-wrap items-center gap-2 text-xs">
            <span class="rounded-full border border-neutral-300 bg-white px-3 py-1 font-medium text-neutral-800">
              Mode: <code class="font-semibold">{mode}</code>
            </span>
            <span class="rounded-full border border-neutral-300 bg-white px-3 py-1 font-medium text-neutral-800">
              Avg latency:{" "}
              <span class="font-semibold tabular-nums">
                {stats.avgLatencyMs == null ? "—" : `${stats.avgLatencyMs} ms`}
              </span>
            </span>
          </div>
        </div>

        {notice && (
          <p class="rounded-lg border border-emerald-300 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
            {notice}
          </p>
        )}
        {error && (
          <p class="rounded-lg border border-rose-300 bg-rose-50 px-4 py-3 text-sm text-rose-900">
            {error}
          </p>
        )}

        {/* Summary KPI Strip */}
        <section class="grid grid-cols-2 gap-3 sm:grid-cols-5">
          <div class="rounded-xl border border-neutral-200 bg-white p-3.5">
            <p class="text-[11px] font-medium uppercase tracking-wide text-neutral-500">
              Total checks
            </p>
            <p class="mt-1 text-2xl font-bold tabular-nums text-neutral-900">{stats.totalCount}</p>
            <p class="text-[11px] text-neutral-500">{stats.last7DaysCount} in last 7d</p>
          </div>
          <div class="rounded-xl border border-amber-200 bg-amber-50/40 p-3.5">
            <p class="text-[11px] font-medium uppercase tracking-wide text-amber-900">
              Needs review
            </p>
            <p class="mt-1 text-2xl font-bold tabular-nums text-amber-950">
              {stats.unreviewedQueueCount}
            </p>
            <p class="text-[11px] text-amber-900/80">Unreviewed flags &amp; blocks</p>
          </div>
          <div class="rounded-xl border border-rose-200 bg-rose-50/40 p-3.5">
            <p class="text-[11px] font-medium uppercase tracking-wide text-rose-900">Blocked</p>
            <p class="mt-1 text-2xl font-bold tabular-nums text-rose-950">{stats.blockCount}</p>
            <p class="text-[11px] text-rose-900/80">Rejected at submit</p>
          </div>
          <div class="rounded-xl border border-amber-200 bg-white p-3.5">
            <p class="text-[11px] font-medium uppercase tracking-wide text-neutral-500">Flagged</p>
            <p class="mt-1 text-2xl font-bold tabular-nums text-neutral-900">{stats.flagCount}</p>
            <p class="text-[11px] text-neutral-500">Published for review</p>
          </div>
          <div class="rounded-xl border border-emerald-200 bg-emerald-50/30 p-3.5">
            <p class="text-[11px] font-medium uppercase tracking-wide text-emerald-900">Allowed</p>
            <p class="mt-1 text-2xl font-bold tabular-nums text-emerald-950">{stats.allowCount}</p>
            <p class="text-[11px] text-emerald-900/80">
              {stats.errorCount > 0 ? `${stats.errorCount} AI errors` : "0 AI errors"}
            </p>
          </div>
        </section>

        {/* Sentiment Analytics Bar */}
        <section class="flex flex-wrap items-center gap-2 rounded-xl border border-neutral-200 bg-white px-4 py-3 text-xs text-neutral-700">
          <span class="font-semibold text-neutral-900">Sentiment distribution:</span>
          <span class="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-emerald-900">
            Positive: <strong class="tabular-nums">{stats.sentimentCounts.positive}</strong>
          </span>
          <span class="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-amber-950">
            Mixed: <strong class="tabular-nums">{stats.sentimentCounts.mixed}</strong>
          </span>
          <span class="rounded-full border border-rose-200 bg-rose-50 px-2.5 py-0.5 text-rose-900">
            Negative: <strong class="tabular-nums">{stats.sentimentCounts.negative}</strong>
          </span>
          <span class="rounded-full border border-neutral-200 bg-neutral-100 px-2.5 py-0.5 text-neutral-700">
            Neutral: <strong class="tabular-nums">{stats.sentimentCounts.neutral}</strong>
          </span>
        </section>

        {/* Filter Controls */}
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div class="flex flex-wrap items-center gap-1.5">
            {filterTabs.map((tab) => {
              const active = filter === tab.key;
              return (
                <a
                  key={tab.key}
                  href={moderationConsoleUrl(tab.key, contentType)}
                  class={`rounded-full px-3 py-1 text-xs font-medium ${
                    active
                      ? "bg-neutral-900 text-white"
                      : "border border-neutral-200 bg-white text-neutral-700 hover:bg-neutral-50"
                  }`}
                >
                  {tab.label}
                  {tab.count !== undefined && (
                    <span class={`ml-1.5 tabular-nums ${active ? "text-neutral-300" : "text-neutral-400"}`}>
                      {tab.count}
                    </span>
                  )}
                </a>
              );
            })}
          </div>

          <form method="get" action="/admin/moderation" class="flex items-center gap-2 text-xs">
            <input type="hidden" name="filter" value={filter} />
            <label for="moderation-type-filter" class="font-medium text-neutral-600">
              Surface:
            </label>
            <select
              id="moderation-type-filter"
              name="type"
              onchange="this.form.submit()"
              class="rounded border border-neutral-300 bg-white px-2.5 py-1 text-xs"
            >
              <option value="all" selected={contentType === "all"}>
                All surfaces
              </option>
              {(Object.entries(MODERATION_CONTENT_TYPE_LABELS) as [
                ModerationContentType,
                string,
              ][]).map(([key, label]) => (
                <option key={key} value={key} selected={contentType === key}>
                  {label}
                </option>
              ))}
            </select>
          </form>
        </div>

        {/* Log Entries */}
        {logs.length === 0
          ? (
            <div class="rounded-xl border border-dashed border-neutral-300 bg-white p-6 text-sm text-neutral-600">
              No moderation entries match this filter right now.
            </div>
          )
          : (
            <div class="space-y-4">
              {logs.map((log) => {
                const reasonSet = new Set(log.decisionReasons);
                const safetyPills: Array<{ key: string; label: string; score: number | null }> = [
                  { key: "is_spam", label: "spam", score: log.isSpam },
                  { key: "is_harassment", label: "harassment", score: log.isHarassment },
                  { key: "is_hate_speech", label: "hate", score: log.isHateSpeech },
                  { key: "is_sexual_or_nsfw", label: "nsfw", score: log.isSexualOrNsfw },
                  { key: "is_violence_or_threats", label: "threats", score: log.isViolenceOrThreats },
                  { key: "is_off_topic", label: "off-topic", score: log.isOffTopic },
                  { key: "is_prompt_injection", label: "injection", score: log.isPromptInjection },
                  { key: "has_pii_or_doxxing", label: "pii", score: log.hasPiiOrDoxxing },
                ];

                return (
                  <article
                    key={log.id}
                    class={`rounded-xl border bg-white p-4 shadow-sm ${
                      log.decision === "block"
                        ? "border-rose-200"
                        : log.decision === "flag"
                        ? "border-amber-200"
                        : "border-neutral-200"
                    }`}
                  >
                    <div class="flex flex-wrap items-start justify-between gap-2">
                      <div class="flex flex-wrap items-center gap-2">
                        {decisionBadge(log)}
                        <span class="rounded-full border border-neutral-200 bg-neutral-100 px-2.5 py-0.5 text-[11px] font-medium text-neutral-800">
                          {MODERATION_CONTENT_TYPE_LABELS[log.contentType]} · {log.action}
                        </span>
                        {log.photoCount > 0 && (
                          <span class="rounded-full border border-sky-200 bg-sky-50 px-2 py-0.5 text-[11px] text-sky-900">
                            📷 {log.photosEvaluated}/{log.photoCount} photo
                            {log.photoCount === 1 ? "" : "s"}
                          </span>
                        )}
                        {log.humanReviewStatus !== "unreviewed" && (
                          <span class="rounded-full border border-neutral-300 bg-neutral-50 px-2 py-0.5 text-[11px] font-medium text-neutral-700">
                            Verdict: {log.humanReviewStatus.replace("_", " ")}
                          </span>
                        )}
                      </div>

                      <div class="flex flex-wrap items-center gap-2 text-xs text-neutral-500">
                        <span>#{log.id}</span>
                        <span>·</span>
                        <span>{formatTimestamp(log.createdAt)}</span>
                        {log.latencyMs !== null && (
                          <>
                            <span>·</span>
                            <span class="tabular-nums">{log.latencyMs} ms</span>
                          </>
                        )}
                        {log.liveHref && (
                          <>
                            <span>·</span>
                            <a
                              href={log.liveHref}
                              class="font-medium text-emerald-800 underline hover:text-emerald-950"
                            >
                              View live →
                            </a>
                          </>
                        )}
                      </div>
                    </div>

                    <div class="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-neutral-600">
                      <span>
                        Author:{" "}
                        {log.userId
                          ? (
                            <>
                              <strong class="font-medium text-neutral-900">
                                {displayName(log.authorName)}
                              </strong>
                              {log.authorEmail ? <> (<code>{log.authorEmail}</code>)</> : null}
                            </>
                          )
                          : <span class="italic">Anonymous / signed out</span>}
                      </span>
                      {log.decisionReasons.length > 0 && (
                        <span>
                          Triggered:{" "}
                          <strong class="text-rose-900">{log.decisionReasons.join(", ")}</strong>
                        </span>
                      )}
                    </div>

                    {log.errorMessage && (
                      <p class="mt-2 rounded border border-purple-200 bg-purple-50 px-3 py-2 text-xs text-purple-900">
                        {log.errorMessage}
                      </p>
                    )}

                    <pre class="mt-3 max-h-48 overflow-auto whitespace-pre-wrap rounded-lg border border-neutral-200 bg-neutral-50 p-3 font-sans text-xs text-neutral-800">
                      {log.contentSnapshot}
                    </pre>

                    {/* Safety probability pills */}
                    <div class="mt-3 flex flex-wrap gap-1.5 text-[11px]">
                      {safetyPills.map((pill) => (
                        <span
                          key={pill.key}
                          class={`rounded border px-2 py-0.5 tabular-nums ${
                            scoreBadgeClass(pill.score, reasonSet.has(pill.key))
                          }`}
                        >
                          {pill.label}: {formatProb(pill.score)}
                        </span>
                      ))}
                    </div>

                    {/* Analytical signals */}
                    <div class="mt-2 flex flex-wrap gap-1.5 text-[11px] text-neutral-700">
                      {log.sentiment && (
                        <span class="rounded border border-neutral-200 bg-white px-2 py-0.5">
                          sentiment: <strong>{log.sentiment}</strong>{" "}
                          ({formatProb(log.sentimentConfidence)})
                        </span>
                      )}
                      {log.contentTone && (
                        <span class="rounded border border-neutral-200 bg-white px-2 py-0.5">
                          tone: <strong>{log.contentTone}</strong>{" "}
                          ({formatProb(log.contentToneConfidence)})
                        </span>
                      )}
                      {log.isConstructive !== null && (
                        <span class="rounded border border-neutral-200 bg-white px-2 py-0.5 tabular-nums">
                          constructive: {formatProb(log.isConstructive)}
                        </span>
                      )}
                      {log.hasFoodSafetyConcern !== null && (
                        <span
                          class={`rounded border px-2 py-0.5 tabular-nums ${
                            log.hasFoodSafetyConcern >= 0.75
                              ? "border-amber-300 bg-amber-50 font-semibold text-amber-950"
                              : "border-neutral-200 bg-white"
                          }`}
                        >
                          food safety: {formatProb(log.hasFoodSafetyConcern)}
                        </span>
                      )}
                      {log.isSuspectedShill !== null && (
                        <span
                          class={`rounded border px-2 py-0.5 tabular-nums ${
                            log.isSuspectedShill >= 0.7
                              ? "border-amber-300 bg-amber-50 font-semibold text-amber-950"
                              : "border-neutral-200 bg-white"
                          }`}
                        >
                          shill: {formatProb(log.isSuspectedShill)}
                        </span>
                      )}
                    </div>

                    {log.reviewNotes && (
                      <p class="mt-2 text-xs text-neutral-600">
                        Admin note ({log.reviewedByEmail ?? "admin"}): {log.reviewNotes}
                      </p>
                    )}

                    {/* Human review & takedown actions */}
                    <div class="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-neutral-100 pt-3">
                      <form
                        method="post"
                        action={`/admin/moderation/${log.id}/review`}
                        class="flex flex-wrap items-center gap-2"
                      >
                        <input type="hidden" name="filter" value={filter} />
                        <input type="hidden" name="type" value={contentType} />
                        <input
                          type="text"
                          name="reviewNotes"
                          maxlength={MAX_MODERATION_REVIEW_NOTES_LENGTH}
                          placeholder="Optional note..."
                          class="w-44 rounded border border-neutral-300 px-2 py-1 text-xs"
                        />
                        <button
                          type="submit"
                          name="status"
                          value="confirmed_safe"
                          class="rounded border border-emerald-300 bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-900 hover:bg-emerald-100"
                        >
                          ✓ Confirm safe
                        </button>
                        <button
                          type="submit"
                          name="status"
                          value="confirmed_violation"
                          class="rounded border border-rose-300 bg-rose-50 px-2.5 py-1 text-xs font-medium text-rose-900 hover:bg-rose-100"
                        >
                          Confirm violation
                        </button>
                        <button
                          type="submit"
                          name="status"
                          value="dismissed"
                          class="rounded border border-neutral-300 bg-white px-2.5 py-1 text-xs font-medium text-neutral-700 hover:bg-neutral-100"
                        >
                          Dismiss
                        </button>
                      </form>

                      {log.canDeleteLiveContent && (
                        <form
                          method="post"
                          action={`/admin/moderation/${log.id}/delete-content`}
                        >
                          <input type="hidden" name="filter" value={filter} />
                          <input type="hidden" name="type" value={contentType} />
                          <button
                            type="submit"
                            onclick="return confirm('Permanently delete this live content from the site and mark as a confirmed violation?')"
                            class="rounded bg-rose-700 px-2.5 py-1 text-xs font-medium text-white hover:bg-rose-800"
                          >
                            Delete live content
                          </button>
                        </form>
                      )}
                    </div>

                    {log.answersJson && (
                      <details class="mt-2">
                        <summary class="cursor-pointer text-[11px] text-neutral-500 hover:text-neutral-800">
                          Raw clef-flash answers JSON ({log.schemaVersion})
                        </summary>
                        <pre class="mt-1 max-h-48 overflow-auto rounded bg-neutral-900 p-2.5 text-[11px] text-neutral-100">
                          {log.answersJson}
                        </pre>
                      </details>
                    )}
                  </article>
                );
              })}
            </div>
          )}
      </div>
    </Layout>,
  );
});

adminRoutes.post("/admin/moderation/:id/review", async (c) => {
  const auth = requireAdmin(c);
  if ("response" in auth) return auth.response;

  const id = Number(c.req.param("id"));
  const form = await c.req.formData().catch(() => new FormData());
  const rawFilter = String(form.get("filter") ?? "queue").toLowerCase() as ModerationLogFilter;
  const filter: ModerationLogFilter = VALID_MODERATION_FILTERS.has(rawFilter) ? rawFilter : "queue";
  const rawType = String(form.get("type") ?? "all").toLowerCase();
  const contentType: ModerationContentType | "all" =
    rawType !== "all" && VALID_CONTENT_TYPES.has(rawType as ModerationContentType)
      ? (rawType as ModerationContentType)
      : "all";

  if (!Number.isInteger(id) || id <= 0) {
    return c.redirect(
      moderationConsoleUrl(filter, contentType, { error: "Invalid moderation log ID." }),
      303,
    );
  }

  const rawStatus = String(form.get("status") ?? "").trim().toLowerCase() as HumanReviewStatus;
  if (!VALID_HUMAN_REVIEW_STATUSES.has(rawStatus)) {
    return c.redirect(
      moderationConsoleUrl(filter, contentType, { error: "Invalid review status." }),
      303,
    );
  }

  const reviewNotes = String(form.get("reviewNotes") ?? "").trim() || null;
  const updated = await updateModerationHumanReview(c.env.DB, {
    id,
    status: rawStatus,
    adminUserId: auth.viewer.id,
    reviewNotes,
  });

  if (!updated) {
    return c.redirect(
      moderationConsoleUrl(filter, contentType, { error: "Moderation log entry not found." }),
      303,
    );
  }

  return c.redirect(
    moderationConsoleUrl(filter, contentType, {
      notice: `Marked moderation entry #${id} as ${rawStatus.replace("_", " ")}.`,
    }),
    303,
  );
});

adminRoutes.post("/admin/moderation/:id/delete-content", async (c) => {
  const auth = requireAdmin(c);
  if ("response" in auth) return auth.response;

  const id = Number(c.req.param("id"));
  const form = await c.req.formData().catch(() => new FormData());
  const rawFilter = String(form.get("filter") ?? "queue").toLowerCase() as ModerationLogFilter;
  const filter: ModerationLogFilter = VALID_MODERATION_FILTERS.has(rawFilter) ? rawFilter : "queue";
  const rawType = String(form.get("type") ?? "all").toLowerCase();
  const contentType: ModerationContentType | "all" =
    rawType !== "all" && VALID_CONTENT_TYPES.has(rawType as ModerationContentType)
      ? (rawType as ModerationContentType)
      : "all";

  if (!Number.isInteger(id) || id <= 0) {
    return c.redirect(
      moderationConsoleUrl(filter, contentType, { error: "Invalid moderation log ID." }),
      303,
    );
  }

  const outcome = await deleteModeratedContentByLogId(c.env.DB, c.env.PHOTOS, {
    logId: id,
    adminUserId: auth.viewer.id,
    reviewNotes: null,
  });

  if (!outcome.ok) {
    return c.redirect(
      moderationConsoleUrl(filter, contentType, { error: outcome.error }),
      303,
    );
  }

  return c.redirect(
    moderationConsoleUrl(filter, contentType, { notice: outcome.message }),
    303,
  );
});
