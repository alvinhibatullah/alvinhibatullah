import fs from "node:fs";
import path from "node:path";

const USERNAME = process.env.GITHUB_USERNAME || "alvinhibatullah";
const TOKEN = process.env.GITHUB_TOKEN || "";
const FORCE_REFRESH = process.env.FORCE_REFRESH === "true";
const README_PATH = path.resolve("README.md");

const STATS_START = "<!-- AUTO-STATS:START -->";
const STATS_END = "<!-- AUTO-STATS:END -->";
const STATE_RE = /<!-- PROFILE_STATE:(\{.*?\}) -->/;

function apiHeaders() {
  const headers = {
    Accept: "application/vnd.github+json",
    "User-Agent": "alvinhibatullah-profile-updater"
  };
  if (TOKEN) headers.Authorization = `Bearer ${TOKEN}`;
  return headers;
}

async function fetchJson(url) {
  const res = await fetch(url, { headers: apiHeaders() });
  if (!res.ok) throw new Error(`GitHub API ${res.status} untuk ${url}`);
  return res.json();
}

async function fetchAllPublicRepos(username) {
  const all = [];
  for (let page = 1; page <= 10; page += 1) {
    const url = `https://api.github.com/users/${encodeURIComponent(username)}/repos?type=owner&sort=pushed&direction=desc&per_page=100&page=${page}`;
    const batch = await fetchJson(url);
    all.push(...batch);
    if (batch.length < 100) break;
  }
  return all.filter((repo) => !repo.private);
}

async function fetchContributions(username) {
  if (!TOKEN) return null;
  try {
    const res = await fetch("https://api.github.com/graphql", {
      method: "POST",
      headers: {
        ...apiHeaders(),
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        query: `query($login: String!) {
          user(login: $login) {
            contributionsCollection {
              contributionCalendar {
                totalContributions
              }
            }
          }
        }`,
        variables: { login: username }
      })
    });
    if (!res.ok) return null;
    const data = await res.json();
    return data?.data?.user?.contributionsCollection?.contributionCalendar?.totalContributions ?? null;
  } catch {
    return null;
  }
}

function refreshGitSkinsUrls(content, stamp) {
  const urlsToWarm = new Set();
  const updated = content.replace(
    /(https:\/\/www\.gitskins\.com\/api\/section\/[^"'\s)]+)/g,
    (rawUrl) => {
      const hasAmpEntity = rawUrl.includes("&amp;");
      const normalized = rawUrl.replace(/&amp;/g, "&");
      const cleaned = normalized
        .replace(/([?&])_t=[^&]*/g, "$1")
        .replace(/\?&/, "?")
        .replace(/&&+/g, "&")
        .replace(/[?&]$/, "");
      const sep = cleaned.includes("?") ? "&" : "?";
      const nextUrl = `${cleaned}${sep}_t=${stamp}`;
      urlsToWarm.add(nextUrl);
      return hasAmpEntity ? nextUrl.replace(/&/g, "&amp;") : nextUrl;
    }
  );
  return { updated, urlsToWarm: [...urlsToWarm] };
}

async function warmUrls(urls) {
  await Promise.allSettled(
    urls.map((url) =>
      fetch(url, { signal: AbortSignal.timeout(10000) }).catch(() => {})
    )
  );
}

async function main() {
  const original = fs.readFileSync(README_PATH, "utf8");

  const [user, repos, contributions] = await Promise.all([
    fetchJson(`https://api.github.com/users/${encodeURIComponent(USERNAME)}`),
    fetchAllPublicRepos(USERNAME),
    fetchContributions(USERNAME)
  ]);

  const totalStars = repos.reduce((sum, repo) => sum + (repo.stargazers_count || 0), 0);
  const latestPush = repos[0]?.pushed_at || "";

  const nextState = {
    repos: user.public_repos,
    stars: totalStars,
    followers: user.followers,
    contributions,
    latestPush
  };

  let prevState = {};
  const stateMatch = original.match(STATE_RE);
  if (stateMatch) {
    try {
      prevState = JSON.parse(stateMatch[1]);
    } catch {
      prevState = {};
    }
  }

  const statsChanged = JSON.stringify(prevState) !== JSON.stringify(nextState);
  if (!statsChanged && !FORCE_REFRESH) {
    console.log("Tidak ada perubahan statistik.");
    return;
  }

  const now = new Date();
  const stamp = now.toISOString().replace(/[-:T]/g, "").slice(0, 12);
  const dateLabel =
    new Intl.DateTimeFormat("id-ID", {
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "Asia/Jakarta"
    }).format(now) + " WIB";

  let nextReadme = original;
  const startIdx = nextReadme.indexOf(STATS_START);
  const endIdx = nextReadme.indexOf(STATS_END);
  if (startIdx !== -1 && endIdx !== -1 && endIdx > startIdx) {
    const contribPart = typeof contributions === "number" ? ` · Kontribusi (1 thn): <strong>${contributions}</strong>` : "";
    const summaryLine = `<p align="center"><sub>Repositori publik: <strong>${user.public_repos}</strong> · Stars diterima: <strong>${totalStars}</strong>${contribPart} · Followers: <strong>${user.followers}</strong> · <a href="https://github.com/${USERNAME}?tab=repositories">Lihat semua repositori &rarr;</a><br />Diperbarui: ${dateLabel}</sub></p>`;
    nextReadme =
      nextReadme.slice(0, startIdx) +
      `${STATS_START}\n${summaryLine}\n${STATS_END}` +
      nextReadme.slice(endIdx + STATS_END.length);
  }

  const stateComment = `<!-- PROFILE_STATE:${JSON.stringify(nextState)} -->`;
  if (STATE_RE.test(nextReadme)) {
    nextReadme = nextReadme.replace(STATE_RE, stateComment);
  } else {
    nextReadme = `${nextReadme.trimEnd()}\n\n${stateComment}\n`;
  }

  const { updated, urlsToWarm } = refreshGitSkinsUrls(nextReadme, stamp);
  fs.writeFileSync(README_PATH, updated, "utf8");
  await warmUrls(urlsToWarm);

  console.log(`README.md diperbarui (repos=${user.public_repos}, stars=${totalStars}, followers=${user.followers}, contributions=${contributions}, stamp=${stamp}).`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
