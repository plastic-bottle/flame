// The little markdown a step's detail and results are written in: paragraphs, "- " lists and tables.

export type Block = { kind: "text"; text: string } | { kind: "list"; items: string[] } | { kind: "table"; head: string[]; rows: string[][] };

const cells = (line: string) =>
  line
    .trim()
    .replace(/^\||\|$/g, "")
    .split("|")
    .map((c) => c.trim());
const isRule = (line: string | undefined) => !!line && line.includes("|") && cells(line).every((c) => /^:?-+:?$/.test(c));

export function parseBlocks(source: string): Block[] {
  const lines = source.split(/\r?\n/);
  const out: Block[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    if (line.includes("|") && isRule(lines[i + 1])) {
      const head = cells(line);
      const rows: string[][] = [];
      for (i += 2; i < lines.length && lines[i].includes("|"); i++) {
        const row = cells(lines[i]);
        rows.push(head.map((_, c) => row[c] ?? ""));
      }
      i--;
      out.push({ kind: "table", head, rows });
      continue;
    }
    const item = /^[-*] +(.*)$/.exec(line);
    const last = out.at(-1);
    if (!item) out.push({ kind: "text", text: line });
    else if (last?.kind === "list" && lines[i - 1]?.trim()) last.items.push(item[1]);
    else out.push({ kind: "list", items: [item[1]] });
  }
  return out;
}
