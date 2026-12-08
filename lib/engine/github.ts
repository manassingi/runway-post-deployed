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
  paths: string[];
  commits: Commit[];
  read: (path: string) => Promise<string | null>;
}

export function parseRepo(input: string): { owner: string; name: string } | null {
  const s = input.trim().replace(/\.git$/, "").replace(/\/+$/, "");
  const m =
    s.match(/github\.com[/:]([\w.-]+)\/([\w.-]+)/i) ?? s.match(/^([\w.-]+)\/([\w.-]+)$/);
  return m ? { owner: m[1], name: m[2] } : null;
}

const cache = new Map<string, { at: number; snap: RepoSnapshot }>();

async function api<T>(path: string): Promise<T> {
  const headers: Record<string, string> = {
    accept: "application/vnd.github+json",
    "x-github-api-version": "2022-11-28",
  };
  if (process.env.GITHUB_TOKEN) headers.authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  const res = await get(`https://api.github.com${path}`, { headers });
  if (res.status === 404) throw new Error("Repository not found. Check the name, and that it is public.");
  if (res.status === 403 || res.status === 429)
    throw new Error("GitHub rate limit reached for this server. Try again in a few minutes.");
  if (!res.ok) throw new Error(`GitHub answered ${res.status} for ${path}.`);
  return res.json() as Promise<T>;
}

export async function snapshot(owner: string, name: string): Promise<RepoSnapshot> {
  const key = `${owner}/${name}`.toLowerCase();
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < 5 * 60_000) return hit.snap;

  type RepoMeta = {
    default_branch: string;
    description: string | null;
    homepage: string | null;
    stargazers_count: number;
    pushed_at: string;
    archived: boolean;
    full_name: string;
  };
  const meta = await api<RepoMeta>(`/repos/${owner}/${name}`);
  const [o, n] = meta.full_name.split("/");
  const branch = meta.default_branch;

  const [tree, commits] = await Promise.all([
    api<{ tree: { path: string; type: string }[]; truncated: boolean }>(
      `/repos/${o}/${n}/git/trees/${encodeURIComponent(branch)}?recursive=1`,
    ),
    api<{ sha: string; commit: { message: string; author: { name: string; date: string } } }[]>(
      `/repos/${o}/${n}/commits?per_page=8&sha=${encodeURIComponent(branch)}`,
    ).catch(() => []),
  ]);

  const files = new Map<string, Promise<string | null>>();
  const snap: RepoSnapshot = {
    owner: o,
    name: n,
    branch,
    description: meta.description,
    homepage: meta.homepage || null,
    stars: meta.stargazers_count,
    pushedAt: meta.pushed_at,
    archived: meta.archived,
    paths: tree.tree.filter((t) => t.type === "blob").map((t) => t.path),
    commits: commits.map((c) => ({
      sha: c.sha.slice(0, 7),
      message: c.commit.message.split("\n")[0].slice(0, 120),
      date: c.commit.author.date,
      author: c.commit.author.name,
    })),
    read(path) {
      if (!files.has(path))
        files.set(
          path,
          getText(
            `https://raw.githubusercontent.com/${o}/${n}/${encodeURIComponent(branch)}/${path
              .split("/")
              .map(encodeURIComponent)
              .join("/")}`,
            8_000_000,
          ),
        );
      return files.get(path)!;
    },
  };
  cache.set(key, { at: Date.now(), snap });
  return snap;
}
