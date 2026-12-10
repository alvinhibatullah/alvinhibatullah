import fs from "node:fs";
import path from "node:path";

const USERNAME = process.env.GITHUB_USERNAME || "alvinhibatullah";
const TOKEN = process.env.GITHUB_TOKEN || "";
const FORCE_REFRESH = process.env.FORCE_REFRESH === "true";
const README_PATH = path.resolve("README.md");

const REPO_START = "<!-- AUTO-REPOS:START -->";
const REPO_END = "<!-- AUTO-REPOS:END -->";
const STATE_RE = /<!-- PROFILE_STATE:(\{.*?\}) -->/;

// Pertahankan label stack & deskripsi kurasi untuk repositori yang sudah ada
const CURATED = {
  "kicau-kicau_mania": {
    stack: "Python · OpenCV · MediaPipe",
    desc: "Filter webcam gestur jari menyentuh hidung dengan musik `kicau.mp3`, *warm glow*, GIF melayang, & ikon hati."
  },
  "foto_blur": {
    stack: "Python · OpenCV · MediaPipe",
    desc: "Filter webcam *real-time* yang otomatis menerapkan *Gaussian Blur* saat gestur *peace sign* terdeteksi."
  },
  "country-with-a-difficult-clock": {
    stack: "Laravel 12 · JavaScript",
    desc: "Aplikasi web **Jam Dunia Interaktif** dengan 5 zona waktu bawaan dan kartu *toggle* dinamis."
  },
  "gwe-modul-3": {
    stack: "Jupyter Notebook · Python",
    desc: "Penugasan Study Group GWE Modul 3 tentang *Exploratory Data Analysis* (EDA) data penjualan e-commerce (14 soal)."
  },
  "wad-tops-alvin-102022430022": {
    stack: "PHP · MySQL · Laravel",
    desc: "Kumpulan 4 Tugas Pendahuluan & 4 Jurnal praktikum *Web Application Development* (WAD)."
  },
  "week6": {
    stack: "PHP Native · MySQLi",
    desc: "CRUD Sistem Data Mahasiswa berpola MVC sederhana lengkap dengan unggah & hapus otomatis foto."
  },
  "mycrud": {
    stack: "PHP Native · MySQLi",
    desc: "Latihan dasar operasi CRUD data mahasiswa menggunakan PHP prosedural."
  },
  "week2": {
    stack: "PHP Native",
    desc: "Kumpulan latihan PHP dasar pekan ke-2 (variabel, kondisi, array, form `GET`/`POST`, & pola angka)."
  },
  "coba-all": {
    stack: "HTML · CSS",
    desc: "10 latihan bertahap dasar HTML & CSS dari struktur tag awal hingga halaman profil mahasiswa."
  },
  "alvinhibatullah.github.io": {
    stack: "HTML · CSS · GitHub Pages",
    desc: "Halaman web statis profil mahasiswa yang dipublikasikan melalui GitHub Pages."
  },
  "latihan": {
    stack: "Java · HTML",
    desc: "Program konsol Java *linear search* pada array beserta template dasar HTML5."
  },
  "claude-beginner-": {
    stack: "Dokumentasi",
    desc: "Repositori awal untuk catatan, latihan, dan eksperimen pemula penggunaan Claude."
  }
};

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

function escapeCell(value) {
  return String(value || "")
    .replace(/\r?\n+/g, " ")
    .replace(/\|/g, "\\|")
    .trim();
}

function getFeaturedRepos(readme, username) {
  const excluded = new Set([username.toLowerCase()]);
  const section = readme.match(/## Proyek Pilihan([\s\S]*?)### Eksperimen, Mini-App, & Arsip Praktikum/);
  if (!section) return excluded;
  const linkRe = new RegExp(`github\\.com/${username}/([A-Za-z0-9_.-]+)`, "gi");
  let match;
  while ((match = linkRe.exec(section[1])) !== null) {
    excluded.add(match[1].toLowerCase());
  }
  return excluded;
}

function buildRepoTable(repos, excluded) {
  const rows = repos
    .filter((repo) => !excluded.has(repo.name.toLowerCase()))
    .map((repo) => {
      const preset = CURATED[repo.name.toLowerCase()];
      const topics = Array.isArray(repo.topics) ? repo.topics.slice(0, 2) : [];
      const fallbackStack = [repo.language, ...topics].filter(Boolean).join(" · ") || "Umum";
      const stack = escapeCell(preset?.stack || fallbackStack);
      const rawDesc = preset?.desc || repo.description || "Repositori publik GitHub.";
      const suffix = repo.archived ? " *(Arsip)*" : "";
      const starsBadge = repo.stargazers_count > 0 ? ` · ★ ${repo.stargazers_count}` : "";
      const desc = `${escapeCell(rawDesc)}${suffix}`;
      return `| [**${repo.name}**](${repo.html_url})${starsBadge} | ${stack} | ${desc} |`;
    });

  return [
    "| Repositori | Kategori / Bahasa | Deskripsi Singkat |",
    "| :--- | :--- | :--- |",
    ...rows
  ].join("\n");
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
  const startIdx = original.indexOf(REPO_START);
  const endIdx = original.indexOf(REPO_END);
  if (startIdx === -1 || endIdx === -1 || endIdx < startIdx) {
    throw new Error(`Penanda ${REPO_START} / ${REPO_END} tidak ditemukan di README.md`);
  }

  const [user, repos, contributions] = await Promise.all([
    fetchJson(`https://api.github.com/users/${encodeURIComponent(USERNAME)}`),
    fetchAllPublicRepos(USERNAME),
    fetchContributions(USERNAME)
  ]);

  const totalStars = repos.reduce((sum, repo) => sum + (repo.stargazers_count || 0), 0);
  const latestPush = repos[0]?.pushed_at || "";
  const excluded = getFeaturedRepos(original, USERNAME);
  const tableMd = buildRepoTable(repos, excluded);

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

  const existingBlock = original.slice(startIdx + REPO_START.length, endIdx);
  const existingTable = existingBlock.replace(/\n*<p><sub>[\s\S]*?<\/sub><\/p>\s*$/, "").trim();

  const statsChanged = JSON.stringify(prevState) !== JSON.stringify(nextState);
  const tableChanged = existingTable !== tableMd.trim();

  if (!statsChanged && !tableChanged && !FORCE_REFRESH) {
    console.log("Tidak ada perubahan statistik atau repositori.");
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

  const contribPart = typeof contributions === "number" ? ` · Kontribusi (1 thn): <strong>${contributions}</strong>` : "";
  const summaryLine = `<p><sub>Sinkron otomatis dari GitHub API · Repositori publik: <strong>${user.public_repos}</strong> · Stars diterima: <strong>${totalStars}</strong>${contribPart} · Followers: <strong>${user.followers}</strong> · Diperbarui: ${dateLabel}</sub></p>`;

  const replacementBlock = `${REPO_START}\n\n${tableMd}\n\n${summaryLine}\n\n${REPO_END}`;
  let nextReadme = original.slice(0, startIdx) + replacementBlock + original.slice(endIdx + REPO_END.length);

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
