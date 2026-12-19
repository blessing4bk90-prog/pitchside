"use strict";

/*
  Pitchside scores function.
  The website calls /api/scores. This function asks API-Sports for the data,
  turns every sport into one common shape, and lets Vercel's cache answer
  repeat visits so you stay inside your plan's daily request limit.
*/

const HOSTS = {
  football: "v3.football.api-sports.io",
  basketball: "v1.basketball.api-sports.io",
  hockey: "v1.hockey.api-sports.io",
  baseball: "v1.baseball.api-sports.io",
  americanfootball: "v1.american-football.api-sports.io",
  rugby: "v1.rugby.api-sports.io",
  handball: "v1.handball.api-sports.io",
  volleyball: "v1.volleyball.api-sports.io",
};

// How long (seconds) live results are cached. Raise it on a free plan.
const BASE_TTL = Math.max(15, parseInt(process.env.CACHE_SECONDS || "60", 10) || 60);

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

async function call(sport, path, params) {
  const key = process.env.SPORTS_API_KEY;
  if (!key) throw new HttpError(500, "The server has no SPORTS_API_KEY set yet.");
  const url = "https://" + HOSTS[sport] + path + "?" + new URLSearchParams(params);
  const r = await fetch(url, { headers: { "x-apisports-key": key } });
  if (!r.ok) throw new HttpError(502, "The scores provider answered with status " + r.status + ".");
  const j = await r.json();
  const errs = j.errors;
  const hasErrors = Array.isArray(errs) ? errs.length > 0 : !!errs && Object.keys(errs).length > 0;
  if (hasErrors) throw new HttpError(502, "Provider message: " + Object.values(errs).join(" "));
  return j.response || [];
}

/* ---------- football ---------- */

function normFootball(fx) {
  const s = fx.fixture.status.short;
  const el = fx.fixture.status.elapsed;
  let state;
  let label = "";
  if (s === "NS" || s === "TBD") {
    state = "scheduled";
  } else if (s === "FT" || s === "AET" || s === "PEN") {
    state = "finished";
    label = s === "FT" ? "FT" : s === "AET" ? "AET" : "Pens";
  } else if (s === "1H" || s === "2H") {
    state = "live";
    label = (el || "") + "'";
  } else if (s === "ET") {
    state = "live";
    label = el ? el + "'" : "ET";
  } else if (s === "HT") {
    state = "live";
    label = "HT";
  } else if (s === "BT") {
    state = "live";
    label = "Break";
  } else if (s === "P") {
    state = "live";
    label = "Pens";
  } else if (s === "LIVE" || s === "INT") {
    state = "live";
    label = el ? el + "'" : s === "INT" ? "Int." : "Live";
  } else {
    state = "other";
    label = { PST: "Postp.", CANC: "Canc.", SUSP: "Susp.", ABD: "Aband.", AWD: "Award.", WO: "W/O" }[s] || s;
  }
  return {
    id: String(fx.fixture.id),
    leagueId: fx.league.id,
    league: fx.league.name,
    region: fx.league.country || "World",
    home: fx.teams.home.name,
    away: fx.teams.away.name,
    homeId: String(fx.teams.home.id),
    ko: fx.fixture.timestamp * 1000,
    state,
    label,
    h: fx.goals.home,
    a: fx.goals.away,
    parts: [],
  };
}

function normEvents(list, homeId) {
  return list
    .filter((e) => e.type === "Goal" || e.type === "Card")
    .map((e) => {
      let type;
      let note;
      if (e.type === "Goal") {
        if (e.detail === "Missed Penalty") {
          type = "miss";
          note = "Missed penalty";
        } else {
          type = "goal";
          note = e.detail === "Own Goal" ? "Own goal" : e.detail === "Penalty" ? "Penalty" : "Goal";
        }
      } else if (/red/i.test(e.detail || "")) {
        type = "rc";
        note = "Red card";
      } else {
        type = "yc";
        note = "Yellow card";
      }
      return {
        min: (e.time && e.time.elapsed) || 0,
        extra: (e.time && e.time.extra) || 0,
        side: String(e.team.id) === homeId ? "h" : "a",
        type,
        note,
        who: (e.player && e.player.name) || "",
        team: e.team.name,
      };
    });
}

const STAT_MAP = [
  ["Ball Possession", "Possession", true],
  ["Total Shots", "Shots", false],
  ["Shots on Goal", "Shots on target", false],
  ["Corner Kicks", "Corners", false],
  ["Fouls", "Fouls", false],
];

function statValue(entry, type) {
  const f = ((entry && entry.statistics) || []).find((x) => x.type === type);
  if (!f || f.value == null) return 0;
  return parseInt(String(f.value), 10) || 0;
}

function normStats(list, homeId) {
  if (!list.length) return [];
  const home = list.find((e) => String(e.team.id) === homeId) || list[0];
  const away = list.find((e) => e !== home);
  return STAT_MAP.map(([type, label, pct]) => ({
    label,
    pct,
    h: statValue(home, type),
    a: statValue(away, type),
  }));
}

/* ---------- every other sport (they share one layout) ---------- */

const SCHEDULED = new Set(["NS", "TBD", "SCH"]);
const FINISHED = { FT: "FT", AOT: "OT", AET: "AET", AP: "SO", PEN: "Pens", AW: "FT" };
const OTHER = { PST: "Postp.", POST: "Postp.", CANC: "Canc.", SUSP: "Susp.", ABD: "Aband.", AWD: "Award.", WO: "W/O" };

function liveLabel(s) {
  if (s === "HT") return "HT";
  if (s === "BT") return "Break";
  if (s === "PT") return "SO";
  let m = /^IN(\d+)$/.exec(s);
  if (m) return "Inn " + m[1];
  m = /^S(\d)$/.exec(s);
  if (m) return "Set " + m[1];
  return s;
}

function score(x) {
  if (typeof x === "number") return x;
  if (x && typeof x === "object" && x.total != null) return x.total;
  return null;
}

const PART_NAMES = { over_time: "OT", overtime: "OT", first: "1", second: "2", third: "3", fourth: "4", fifth: "5", penalties: "SO" };

function partLabel(k) {
  if (PART_NAMES[k]) return PART_NAMES[k];
  let m = /^quarter_(\d)$/.exec(k);
  if (m) return "Q" + m[1];
  m = /^period_(\d)$/.exec(k);
  if (m) return "P" + m[1];
  m = /^set_(\d)$/.exec(k);
  if (m) return "S" + m[1];
  return String(k).replace(/_/g, " ");
}

function gameParts(g) {
  const out = [];
  if (g.periods && typeof g.periods === "object") {
    Object.keys(g.periods).forEach((k) => {
      const m = /^(\d+)-(\d+)$/.exec(String(g.periods[k] || ""));
      const n = PART_NAMES[k];
      const label = n && /^\d$/.test(n) ? "P" + n : partLabel(k);
      if (m) out.push({ label, h: +m[1], a: +m[2] });
    });
    if (out.length) return out;
  }
  const h = g.scores && g.scores.home;
  const a = g.scores && g.scores.away;
  if (!h || !a || typeof h !== "object") return out;
  Object.keys(h).forEach((k) => {
    if (k === "total") return;
    const hv = h[k];
    const av = a[k];
    if (hv && typeof hv === "object" && av && typeof av === "object") {
      Object.keys(hv).forEach((n) => {
        if (hv[n] != null && av[n] != null) out.push({ label: String(n), h: hv[n], a: av[n] });
      });
    } else if (typeof hv === "number" && typeof av === "number" && /quarter|period|set|over_time|overtime/.test(k)) {
      out.push({ label: partLabel(k), h: hv, a: av });
    }
  });
  return out;
}

function normGame(g) {
  const s = g.status.short;
  let state;
  let label = "";
  if (SCHEDULED.has(s)) {
    state = "scheduled";
  } else if (FINISHED[s]) {
    state = "finished";
    label = FINISHED[s];
  } else if (OTHER[s]) {
    state = "other";
    label = OTHER[s];
  } else {
    state = "live";
    label = liveLabel(s);
  }
  const ts = g.timestamp ? g.timestamp * 1000 : Date.parse(g.date);
  return {
    id: String(g.id),
    leagueId: g.league.id,
    league: g.league.name,
    region: (g.country && g.country.name) || "World",
    home: g.teams.home.name,
    away: g.teams.away.name,
    homeId: String(g.teams.home.id),
    ko: ts,
    state,
    label,
    h: score(g.scores && g.scores.home),
    a: score(g.scores && g.scores.away),
    parts: gameParts(g),
  };
}

/* ---------- the request handler ---------- */

function send(res, status, body, ttl) {
  res.setHeader("Cache-Control", ttl ? "public, s-maxage=" + ttl + ", stale-while-revalidate=" + ttl : "no-store");
  res.status(status).json(body);
}

module.exports = async function handler(req, res) {
  try {
    const q = req.query || {};
    const sport = String(q.sport || "");
    if (!HOSTS[sport]) throw new HttpError(400, "Unknown sport.");

    if (q.detail) {
      if (sport !== "football") throw new HttpError(400, "Details are only available for football.");
      const id = String(q.fixture || "");
      if (!/^\d+$/.test(id)) throw new HttpError(400, "Bad match id.");
      const home = /^\d+$/.test(String(q.home || "")) ? String(q.home) : "";
      const [events, stats] = await Promise.all([
        call("football", "/fixtures/events", { fixture: id }),
        call("football", "/fixtures/statistics", { fixture: id }),
      ]);
      return send(res, 200, { events: normEvents(events, home), stats: normStats(stats, home) }, q.live === "1" ? BASE_TTL : 3600);
    }

    const date = String(q.date || "");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new HttpError(400, "Bad date.");
    const tz = /^[A-Za-z_]+(\/[A-Za-z0-9_+\-]+){0,2}$/.test(String(q.tz || "")) ? String(q.tz) : "UTC";

    const raw = await call(sport, sport === "football" ? "/fixtures" : "/games", { date, timezone: tz });
    const matches = raw.map(sport === "football" ? normFootball : normGame);

    const anyLive = matches.some((m) => m.state === "live");
    const allDone = matches.length > 0 && matches.every((m) => m.state === "finished" || m.state === "other");
    const ttl = anyLive ? BASE_TTL : allDone ? 3600 : Math.max(BASE_TTL, 300);
    return send(res, 200, { sport, date, matches }, ttl);
  } catch (err) {
    const status = err instanceof HttpError ? err.status : 502;
    const message = err instanceof HttpError ? err.message : "Could not load scores.";
    return send(res, status, { error: message }, 0);
  }
};
