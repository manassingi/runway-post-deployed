/** Minimal unified diff that `git apply` accepts. Fine for config-sized files. */
export function unifiedDiff(path: string, before: string | null, after: string, context = 3): string {
  const a = before === null ? [] : before.split("\n");
  const b = after.split("\n");
  if (before !== null && before.endsWith("\n")) a.pop();
  if (after.endsWith("\n")) b.pop();

  // LCS table, then walk it into an edit script
  const n = a.length;
  const m = b.length;
  const lcs = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--) lcs[i][j] = a[i] === b[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);

  type Op = { t: " " | "-" | "+"; line: string; ai: number; bi: number };
  const ops: Op[] = [];
  let i = 0;
  let j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && a[i] === b[j]) ops.push({ t: " ", line: a[i], ai: i++, bi: j++ });
    else if (i < n && (j >= m || lcs[i + 1][j] >= lcs[i][j + 1])) ops.push({ t: "-", line: a[i], ai: i++, bi: j });
    else ops.push({ t: "+", line: b[j], ai: i, bi: j++ });
  }

  // Group changes into hunks with surrounding context
  const hunks: string[] = [];
  let k = 0;
  while (k < ops.length) {
    if (ops[k].t === " ") {
      k++;
      continue;
    }
    let start = Math.max(0, k - context);
    let end = k;
    while (end < ops.length) {
      if (ops[end].t !== " ") {
        end++;
        continue;
      }
      let run = 0;
      while (end + run < ops.length && ops[end + run].t === " ") run++;
      if (end + run >= ops.length || run > context * 2) {
        end = Math.min(ops.length, end + context);
        break;
      }
      end += run;
    }
    const slice = ops.slice(start, end);
    const aLen = slice.filter((o) => o.t !== "+").length;
    const bLen = slice.filter((o) => o.t !== "-").length;
    const aStart = aLen ? slice.find((o) => o.t !== "+")!.ai + 1 : slice[0].ai;
    const bStart = bLen ? slice.find((o) => o.t !== "-")!.bi + 1 : slice[0].bi;
    hunks.push(`@@ -${aStart},${aLen} +${bStart},${bLen} @@\n` + slice.map((o) => o.t + o.line).join("\n"));
    k = end;
    start = end;
  }

  const head =
    before === null
      ? `diff --git a/${path} b/${path}\nnew file mode 100644\n--- /dev/null\n+++ b/${path}`
      : `diff --git a/${path} b/${path}\n--- a/${path}\n+++ b/${path}`;
  return `${head}\n${hunks.join("\n")}\n`;
}
