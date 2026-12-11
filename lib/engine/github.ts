import { get, getText } from "./http";
import type { Commit } from "./types";

export interface RepoSnapshot {
  owner: string;
  name: string;
  branch: string;
  description: string | null;
  homepage: string | null;
  stars: number;
  pushedAt: string;
  archived: boolean;
  private: boolean;
  paths: string[];
  commits: Commit[];
  token: string | null;
  read: (path: string) => Promise<string | null>;
}

export function parseRepo(input: string): { owner: string; name: string } | null {
  const s = input.trim().replace(/\.git$/, "").replace(/\/+$/, "");
  const m =
    s.match(/github\.com[/:]([\w.-]+)\/([\w.-]+)/i) ?? s.match(/^([\w.-]+)\/([\w.-]+)$/);
  return m ? { owner: m[1], name: m[2] } : null;
}

const cache = new Map<string, { at: number; snap: RepoSnapshot }>();

const authHeader = (token: string | null): Record<string, string> => {
  const t = token ?? process.env.GITHUB_TOKEN;
  return t ? { authorization: `Bearer ${t}` } : {};
};

/** GitHub REST call. `token` is the signed-in user's; without one, the server's token (if any) is used. */
export async function api<T>(path: string, token: string | null, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const res = await get(`https://api.github.com${path}`, {
    method: init.method ?? "GET",
    headers: {
      accept: "application/vnd.github+json",
      "x-github-api-version": "2022-11-28",
      ...(init.body ? { "content-type": "application/json" } : {}),
      ...authHeader(token),
    },
    body: init.body ? JSON.stringify(init.body) : undefined,
    timeout: 15_000,
  });
  if (res.status === 404)
    throw new Error(token ? "Repository not found, or your GitHub account can't see it." : "Repository not found. Private repositories need you to sign in with GitHub.");
  if (res.status === 401) throw new Error("Your GitHub sign-in has expired. Sign in again.");
  if (res.status === 403 || res.status === 429)
    throw new Error(token ? "GitHub refused the request. Check the app's permissions." : "GitHub rate limit reached. Sign in with GitHub to scan with your own limit.");
  if (!res.ok) {
    const msg = await res.json().then((j: { message?: string }) => j.message).catch(() => null);
    throw new Error(`GitHub answered ${res.status}${msg ? `: ${msg}` : ""}.`);
  }
  return (res.status === 204 ? null : res.json()) as Promise<T>;
}

export async function snapshot(owner: string, name: string, token: string | null): Promise<RepoSnapshot> {
  const key = `${owner}/${name}:${token ? token.slice(-8) : "anon"}`.toLowerCase();
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < 2 * 60_000) return hit.snap;

  type RepoMeta = {
    default_branch: string;
    description: string | null;
    homepage: string | null;
    stargazers_count: number;
    pushed_at: string;
    archived: boolean;
    private: boolean;
    full_name: string;
  };
  const meta = await api<RepoMeta>(`/repos/${owner}/${name}`, token);
  const [o, n] = meta.full_name.split("/");
  const branch = meta.default_branch;

  const [tree, commits] = await Promise.all([
    api<{ tree: { path: string; type: string }[]; truncated: boolean }>(
      `/repos/${o}/${n}/git/trees/${encodeURIComponent(branch)}?recursive=1`,
      token,
    ),
    api<{ sha: string; commit: { message: string; author: { name: string; date: string } } }[]>(
      `/repos/${o}/${n}/commits?per_page=8&sha=${encodeURIComponent(branch)}`,
      token,
    ).catch(() => []),
  ]);

  const files = new Map<string, Promise<string | null>>();
  const rawUrl = (path: string) =>
    `https://raw.githubusercontent.com/${o}/${n}/${encodeURIComponent(branch)}/${path.split("/").map(encodeURIComponent).join("/")}`;
  const snap: RepoSnapshot = {
    owner: o,
    name: n,
    branch,
    description: meta.description,
    homepage: meta.homepage || null,
    stars: meta.stargazers_count,
    pushedAt: meta.pushed_at,
    archived: meta.archived,
    private: meta.private,
    paths: tree.tree.filter((t) => t.type === "blob").map((t) => t.path),
    commits: commits.map((c) => ({
      sha: c.sha.slice(0, 7),
      message: c.commit.message.split("\n")[0].slice(0, 120),
      date: c.commit.author.date,
      author: c.commit.author.name,
    })),
    token,
    read(path) {
      if (!files.has(path))
        files.set(
          path,
          meta.private
            ? get(rawUrl(path), { headers: authHeader(token), timeout: 10_000 })
                .then((r) => (r.ok ? r.text() : null))
                .catch(() => null)
            : getText(rawUrl(path), 8_000_000),
        );
      return files.get(path)!;
    },
  };
  cache.set(key, { at: Date.now(), snap });
  return snap;
}

/**
 * Open a pull request that writes one file on a new branch. Nothing touches the default branch:
 * the owner reviews and merges.
 */
export async function openPullRequest(
  token: string,
  repo: { owner: string; name: string },
  change: { file: string; content: string; title: string; body: string; slug: string },
): Promise<{ url: string; number: number }> {
  const base = `/repos/${repo.owner}/${repo.name}`;
  const meta = await api<{ default_branch: string }>(base, token);
  const ref = await api<{ object: { sha: string } }>(`${base}/git/ref/heads/${encodeURIComponent(meta.default_branch)}`, token);
  const branch = `runway/${change.slug}-${Date.now().toString(36)}`;
  await api(`${base}/git/refs`, token, { method: "POST", body: { ref: `refs/heads/${branch}`, sha: ref.object.sha } });

  const existing = await api<{ sha: string }>(
    `${base}/contents/${change.file.split("/").map(encodeURIComponent).join("/")}?ref=${encodeURIComponent(meta.default_branch)}`,
    token,
  ).catch(() => null);
  await api(`${base}/contents/${change.file.split("/").map(encodeURIComponent).join("/")}`, token, {
    method: "PUT",
    body: {
      message: change.title,
      content: Buffer.from(change.content).toString("base64"),
      branch,
      ...(existing?.sha ? { sha: existing.sha } : {}),
    },
  });
  const pr = await api<{ html_url: string; number: number }>(`${base}/pulls`, token, {
    method: "POST",
    body: { title: change.title, head: branch, base: meta.default_branch, body: change.body },
  });
  return { url: pr.html_url, number: pr.number };
}

/** An open pull request Runway already made for this fix, so we never open duplicates. */
export async function findPullRequest(token: string, repo: { owner: string; name: string }, slug: string): Promise<{ url: string; number: number } | null> {
  const prs = await api<{ number: number; html_url: string; head: { ref: string } }[]>(`/repos/${repo.owner}/${repo.name}/pulls?state=open&per_page=50`, token);
  // Branches made before the rename used the old prefix.
  const hit = prs.find((p) => [`runway/${slug}-`, `post-deployed/${slug}-`].some((pre) => p.head.ref.startsWith(pre)));
  return hit ? { url: hit.html_url, number: hit.number } : null;
}
