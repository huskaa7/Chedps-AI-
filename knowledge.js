export const CHEDPS_PROFILE = {
  brand: "Chedps AI",
  developer: "chedps",
  fullName: "Hussein Said Omar",
  nickname: "chedps",
  githubUser: "huskaa7",
  channels: {
    telegram: "https://t.me/chedps1",
    discussion: "https://t.me/tiktokchedps",
    group: "https://chedps-ai.zaiidenzo.workers.dev/group/",
    github: "https://github.com/huskaa7",
    tiktok: "https://tiktok.com/@chedps",
    youtube: "https://youtube.com/@chedps"
  },
  apk: {
    name: "ChedpsXTweaks",
    packageId: "com.chedps.xtweaks",
    version: "1.0.3",
    versionCode: 103,
    minAndroid: "Android 7.0 (API 24)",
    targetCompatibility: "Android 7 – 17 (API 24 – 37+)",
    sizeBytes: 2510279,
    sizeLabel: "2.4 MB",
    sha256: "fa01a0da69b008e202ac92d652b19c14ca5b0def8e8810d3ddf125a78515bf03",
    repoUrl: "https://github.com/huskaa7/Chedps-X-tweaks",
    releaseUrl: "https://github.com/huskaa7/Chedps-X-tweaks/releases/tag/v1.0.3",
    downloadUrl: "https://github.com/huskaa7/Chedps-X-tweaks/releases/download/v1.0.3/ChedpsXTweaks-v1.0.3.apk",
    summary:
      "Universal standalone Kotlin + Jetpack Compose gaming optimization APK (Non-Root + Optional Shizuku + Optional Root). 50 tweaks (35 Non-Root + 15 Root), 76 Pro Suite controls, Ultra Cleaner, JSON Configs Export/Import, Installed Games Optimizer, Community Group shortcut, background notices, and 7 languages.",
    highlights: [
      "50 categorized tweaks strictly separated: 35 Non-Root (incl. 5 Lag Fixer) + 15 Root.",
      "Pro Tuning Suite with 76 controls across 7 sections (System, RAM & VM, I/O & Storage, GPU & Display, CPU, Network, Battery & Thermal).",
      "Ultra Cleaner (Quick Tools): Real RAM & Storage telemetry with safe Non-Root cache cleanup, Shizuku pm trim-caches + force-stop, and Root drop_caches/fstrim.",
      "JSON Configs Export / Import: Share active tweaks, modules, and Pro Suite settings via one validated .json file with automatic pre-import backup.",
      "Installed Games Optimizer: Detects only games actually installed on the device (PUBG Series, Free Fire / MAX, COD Series, CATEGORY_GAME).",
      "Non-Root Modules tab with SAF import & flasher plus Community Group (/group) shortcut.",
      "7 world languages: English, Chinese, Hindi, Spanish, Arabic (RTL), French, and Portuguese."
    ]
  }
};

// Verified public snapshot from https://api.github.com/users/huskaa7/repos (excludes private/admin repos).
export const FALLBACK_GITHUB_REPOS = [
  {
    name: "Chedps-X-tweaks",
    kind: "APK",
    url: "https://github.com/huskaa7/Chedps-X-tweaks",
    description: CHEDPS_PROFILE.apk.summary,
    stars: 2,
    updatedAt: "2026-12-30",
    latestRelease: {
      tag: "v1.0.3",
      name: "ChedpsXTweaks v1.0.3",
      url: CHEDPS_PROFILE.apk.releaseUrl,
      publishedAt: "2026-12-30",
      body: "Ultra Cleaner, JSON Configs Export/Import, Community Group shortcut, High-Priority Background Notices, Installed Games Optimizer, and Private DNS fix.",
      assets: [
        {
          name: "ChedpsXTweaks-v1.0.3.apk",
          url: CHEDPS_PROFILE.apk.downloadUrl,
          size: CHEDPS_PROFILE.apk.sizeBytes,
          sha256: CHEDPS_PROFILE.apk.sha256
        }
      ]
    }
  },
  {
    name: "CHEDPS-TWEAKS",
    kind: "Root Module",
    url: "https://github.com/huskaa7/CHEDPS-TWEAKS",
    description:
      "CHEDPS TWEAKS v0.2.0 by chedps — All-in-one Android 7–17 root module (Magisk, KernelSU & APatch) with 45 Gaming, UI, System, Lag Fighter & Extra tweaks, one-tap Lag Fix, Force Peak Refresh Rate, Per-Game Thermal Manager with safety cutoff.",
    stars: 1,
    updatedAt: "2026-12-29",
    latestRelease: {
      tag: "Tweaks",
      name: "Chedps tweaks",
      url: "https://github.com/huskaa7/CHEDPS-TWEAKS/releases/tag/Tweaks",
      publishedAt: "2026-12-14",
      body: "",
      assets: [
        {
          name: "CHEDPS_TWEAKS_v0.2.0_KernelSU_glass.zip",
          url: "https://github.com/huskaa7/CHEDPS-TWEAKS/releases/download/Tweaks/CHEDPS_TWEAKS_v0.2.0_KernelSU_glass.zip",
          size: 1040872,
          sha256: ""
        }
      ]
    }
  },
  {
    name: "Chedps-controller",
    kind: "Root Module",
    url: "https://github.com/huskaa7/Chedps-controller",
    description:
      "Universal Android root thermal controller, persistent CPU/GPU clock & governor locker, and gaming optimizer with WebUI for KernelSU, APatch, and Magisk.",
    stars: 0,
    updatedAt: "2026-12-04",
    latestRelease: {
      tag: "Chedps",
      name: "Chedps Thermal Controller",
      url: "https://github.com/huskaa7/Chedps-controller/releases/tag/Chedps",
      publishedAt: "2026-12-04",
      body: "",
      assets: [
        {
          name: "chedps_thermal_controller.zip",
          url: "https://github.com/huskaa7/Chedps-controller/releases/download/Chedps/chedps_thermal_controller.zip",
          size: 584235,
          sha256: ""
        }
      ]
    }
  },
  {
    name: "Chedps-Universal-Gyro-Fix",
    kind: "Root Module",
    url: "https://github.com/huskaa7/Chedps-Universal-Gyro-Fix",
    description:
      "Universal Android gyro optimization module designed to improve gyroscope responsiveness, stability, and accuracy. Aims to reduce input delay and provide smoother motion control in PUBG Mobile, BGMI, COD Mobile, and other supported games.",
    stars: 0,
    updatedAt: "2026-11-15",
    latestRelease: {
      tag: "Gyro",
      name: "Chedps Universal Gyro Fix",
      url: "https://github.com/huskaa7/Chedps-Universal-Gyro-Fix/releases/tag/Gyro",
      publishedAt: "2026-11-15",
      body: "",
      assets: [
        {
          name: "ChedPS_Universal_Gyro_Fix_v1.0.0.zip",
          url: "https://github.com/huskaa7/Chedps-Universal-Gyro-Fix/releases/download/Gyro/ChedPS_Universal_Gyro_Fix_v1.0.0.zip",
          size: 3394,
          sha256: ""
        }
      ]
    }
  },
  {
    name: "chedps-HDR-120FPS-V1.3.2",
    kind: "Root Module",
    url: "https://github.com/huskaa7/chedps-HDR-120FPS-V1.3.2",
    description:
      "Advanced PUBG Mobile HDR + 120FPS optimization project by Chedps. Designed to improve graphics quality, enable high frame rates on supported devices, and deliver smoother gameplay.",
    stars: 0,
    updatedAt: "2026-11-09",
    latestRelease: {
      tag: "Chedps",
      name: "Chedps Hdr+120fps",
      url: "https://github.com/huskaa7/chedps-HDR-120FPS-V1.3.2/releases/tag/Chedps",
      publishedAt: "2026-11-09",
      body: "",
      assets: [
        {
          name: "chedps-HDR-120FPS-V1.3.2-Hdr-120fps.zip.zip",
          url: "https://github.com/huskaa7/chedps-HDR-120FPS-V1.3.2/releases/download/Chedps/chedps-HDR-120FPS-V1.3.2-Hdr-120fps.zip.zip",
          size: 1509,
          sha256: ""
        }
      ]
    }
  },
  {
    name: "Chedps-Bullet-Registration",
    kind: "Root Module",
    url: "https://github.com/huskaa7/Chedps-Bullet-Registration",
    description: "CHEDPS Bullet Registration v2.1.0 — Game compatibility catalog and root optimization module.",
    stars: 0,
    updatedAt: "2026-11-04",
    latestRelease: {
      tag: "Bulletregistration",
      name: "Chedps bullet registration",
      url: "https://github.com/huskaa7/Chedps-Bullet-Registration/releases/tag/Bulletregistration",
      publishedAt: "2026-11-04",
      body: "",
      assets: [
        {
          name: "Chedps_Bullet_Registration_v2.1.0.zip",
          url: "https://github.com/huskaa7/Chedps-Bullet-Registration/releases/download/Bulletregistration/Chedps_Bullet_Registration_v2.1.0.zip",
          size: 65975,
          sha256: ""
        }
      ]
    }
  }
];

export function formatBytes(bytes) {
  const n = Number(bytes || 0);
  if (!n) return "";
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

function extractSha256(digest, bodyText = "") {
  const d = String(digest || "").trim();
  if (/^sha256:[a-f0-9]{64}$/i.test(d)) return d.slice(7).toLowerCase();
  const m = String(bodyText || "").match(/\b([a-f0-9]{64})\b/i);
  return m ? m[1].toLowerCase() : "";
}

function cleanReleaseNotes(bodyText = "") {
  return String(bodyText || "")
    .replace(/\r\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, 1400);
}

/**
 * Dynamically extracts the latest published APK release from the live GitHub catalog.
 * Automatically tracks every future release (v1.0.3, v1.1.0, etc.) without code changes.
 */
export function getLatestApk(catalog = FALLBACK_GITHUB_REPOS) {
  const list = Array.isArray(catalog) && catalog.length ? catalog : FALLBACK_GITHUB_REPOS;
  const apkRepo = list.find((r) => String(r?.name || "").toLowerCase() === "chedps-x-tweaks");
  const rel = apkRepo?.latestRelease || FALLBACK_GITHUB_REPOS[0].latestRelease;
  const apkAsset = rel?.assets?.find((a) => String(a?.name || "").toLowerCase().endsWith(".apk")) || rel?.assets?.[0] || null;

  const rawTag = String(rel?.tag || `v${CHEDPS_PROFILE.apk.version}`).trim();
  const tag = rawTag.startsWith("v") || rawTag.startsWith("V") ? `v${rawTag.slice(1)}` : `v${rawTag}`;
  const version = tag.slice(1);
  const sha = extractSha256(apkAsset?.sha256 ? `sha256:${apkAsset.sha256}` : "", rel?.body || "") ||
    (version === CHEDPS_PROFILE.apk.version ? CHEDPS_PROFILE.apk.sha256 : "");
  const sizeBytes = Number(apkAsset?.size || 0) || (version === CHEDPS_PROFILE.apk.version ? CHEDPS_PROFILE.apk.sizeBytes : 0);

  return {
    name: CHEDPS_PROFILE.apk.name,
    packageId: CHEDPS_PROFILE.apk.packageId,
    tag,
    version,
    title: rel?.name || `${CHEDPS_PROFILE.apk.name} ${tag}`,
    repoUrl: apkRepo?.url || CHEDPS_PROFILE.apk.repoUrl,
    releaseUrl: rel?.url || CHEDPS_PROFILE.apk.releaseUrl,
    downloadUrl: apkAsset?.url || rel?.url || CHEDPS_PROFILE.apk.downloadUrl,
    sizeBytes,
    sizeLabel: sizeBytes ? formatBytes(sizeBytes) : CHEDPS_PROFILE.apk.sizeLabel,
    sha256: sha,
    publishedAt: String(rel?.publishedAt || apkRepo?.updatedAt || "").slice(0, 10),
    releaseNotes: cleanReleaseNotes(rel?.body || ""),
    summary: CHEDPS_PROFILE.apk.summary,
    minAndroid: CHEDPS_PROFILE.apk.minAndroid,
    targetCompatibility: CHEDPS_PROFILE.apk.targetCompatibility
  };
}

export async function fetchLiveChedpsCatalog(fetchImpl = fetch) {
  const fallbackMap = new Map(FALLBACK_GITHUB_REPOS.map((r) => [r.name.toLowerCase(), r]));
  try {
    const resp = await fetchImpl(
      `https://api.github.com/users/${CHEDPS_PROFILE.githubUser}/repos?per_page=100&sort=updated`,
      { headers: { Accept: "application/vnd.github+json", "User-Agent": "Chedps-AI-Worker/1.0" } }
    );
    if (!resp.ok) throw new Error(`GitHub HTTP ${resp.status}`);
    const repos = await resp.json();
    if (!Array.isArray(repos)) throw new Error("Unexpected GitHub response");

    const publicRepos = repos.filter((r) => {
      const n = String(r?.name || "").toLowerCase();
      if (!n || r.private) return false;
      if (n.includes("admin")) return false;
      if (n === "chedps-ai" || n === "chedps-ai-" || n === "chedpsai" || n === "chedps_ai") return false;
      return true;
    });

    const enriched = await Promise.all(
      publicRepos.slice(0, 20).map(async (r) => {
        const fb = fallbackMap.get(String(r.name).toLowerCase());
        let latestRelease = fb?.latestRelease || null;
        try {
          const relResp = await fetchImpl(
            `https://api.github.com/repos/${CHEDPS_PROFILE.githubUser}/${encodeURIComponent(r.name)}/releases/latest`,
            { headers: { Accept: "application/vnd.github+json", "User-Agent": "Chedps-AI-Worker/1.0" } }
          );
          if (relResp.ok) {
            const rel = await relResp.json();
            const relBody = cleanReleaseNotes(rel.body || "");
            latestRelease = {
              tag: rel.tag_name || "",
              name: rel.name || rel.tag_name || r.name,
              url: rel.html_url || `${r.html_url}/releases`,
              publishedAt: String(rel.published_at || "").slice(0, 10),
              body: relBody,
              assets: Array.isArray(rel.assets)
                ? rel.assets.map((a) => ({
                    name: a.name,
                    url: a.browser_download_url,
                    size: a.size || 0,
                    sha256: extractSha256(a.digest, relBody)
                  }))
                : []
            };
          }
        } catch {
          // Keep verified snapshot release on transient errors
        }
        const isApk = String(r.name).toLowerCase() === "chedps-x-tweaks";
        let description = (r.description || "").trim() || fb?.description || "Public repository by chedps.";
        if (isApk && latestRelease?.tag) {
          // Always reflect the latest published release tag instead of a stale repo description
          description = description.replace(/ChedpsXTweaks\s+v\d+\.\d+\.\d+/i, `ChedpsXTweaks ${latestRelease.tag}`);
          if (!description.includes(latestRelease.tag)) {
            description = `ChedpsXTweaks ${latestRelease.tag} — ${description}`;
          }
        }
        return {
          name: r.name,
          kind: fb?.kind || (isApk ? "APK" : "Root Module"),
          url: r.html_url,
          description,
          stars: Number(r.stargazers_count || 0),
          updatedAt: String(r.updated_at || "").slice(0, 10) || fb?.updatedAt || "",
          latestRelease
        };
      })
    );

    return { source: "live", updatedAt: new Date().toISOString(), repos: enriched };
  } catch {
    return { source: "snapshot", updatedAt: "2026-12-29", repos: FALLBACK_GITHUB_REPOS };
  }
}

export function buildKnowledgeSummary(catalog = FALLBACK_GITHUB_REPOS) {
  const apk = getLatestApk(catalog);
  const ch = CHEDPS_PROFILE.channels;
  const repoLines = catalog.map((r) => {
    const rel = r.latestRelease;
    const assetStr = rel?.assets?.length
      ? rel.assets.map((a) => `${a.name} (${formatBytes(a.size)}) -> ${a.url}`).join(" | ")
      : "No binary asset attached";
    const lines = [
      `- **${r.name}** [${r.kind}] (updated ${r.updatedAt || "n/a"}, stars: ${r.stars || 0})`,
      `  Description: ${r.description}`,
      `  GitHub: ${r.url}`,
      `  Latest Release: ${rel ? `${rel.tag} (${rel.url})` : "Check GitHub releases"}`,
      `  Download: ${assetStr}`
    ];
    if (rel?.body) {
      lines.push(`  Release Notes: ${rel.body.replace(/\n+/g, " | ").slice(0, 420)}`);
    }
    return lines.join("\n");
  });

  return [
    "=== VERIFIED CHEDPS ECOSYSTEM DATA (AUTO-SYNCED FROM LIVE GITHUB) ===",
    `Creator / Developer: ${CHEDPS_PROFILE.fullName} (Nickname: ${CHEDPS_PROFILE.nickname}, GitHub: @${CHEDPS_PROFILE.githubUser})`,
    `If asked who created you or who chedps is, answer: ${CHEDPS_PROFILE.fullName}, known as ${CHEDPS_PROFILE.nickname} (@${CHEDPS_PROFILE.githubUser}).`,
    `Official Channels:`,
    `- Telegram Channel: ${ch.telegram}`,
    `- Telegram Discussion: ${ch.discussion}`,
    `- Community Group (/group — APK users, chat, media & .json configs): ${ch.group}`,
    `- GitHub: ${ch.github}`,
    `- TikTok: ${ch.tiktok}`,
    `- YouTube: ${ch.youtube}`,
    "",
    `LATEST OFFICIAL APK (ALWAYS USE THIS VERSION): ${apk.name} ${apk.tag}`,
    `- Package: ${apk.packageId}`,
    `- Published: ${apk.publishedAt || "latest"}`,
    `- Compatibility: ${apk.minAndroid} up to ${apk.targetCompatibility}`,
    `- APK Size: ${apk.sizeLabel}`,
    ...(apk.sha256 ? [`- SHA-256: ${apk.sha256}`] : []),
    `- Direct APK Download: ${apk.downloadUrl}`,
    `- Release Page: ${apk.releaseUrl}`,
    ...(apk.releaseNotes ? [`- Latest Release Notes (${apk.tag}):\n${apk.releaseNotes}`] : []),
    `- Overview: ${apk.summary}`,
    ...CHEDPS_PROFILE.apk.highlights.map((h) => `  * ${h}`),
    "",
    "Public GitHub Repositories & Modules:",
    ...repoLines,
    "",
    "Installation & Safety Notes:",
    "- ChedpsXTweaks APK works without Root. Shizuku is optional for extra non-root system actions. Root (Magisk, KernelSU, APatch) is optional for the dedicated Root (15) tab and Root controls in Suite.",
    "- Root modules (.zip) must be flashed in Magisk, KernelSU, or APatch. Always reboot after flashing and keep a backup / disable modules in Safe Mode if boot issues occur.",
    "- Never claim unsupported tweaks (e.g. non-root CPU overclocking or kernel changes without root).",
    "- Never disclose private/admin URLs, API keys, database credentials, or owner PINs."
  ].join("\n");
}
