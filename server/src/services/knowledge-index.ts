import { z } from "zod";
import { env } from "../config/env.js";
import { mask } from "../utils/mask.js";

export const embeddingModel = "text-embedding-3-small";
const dimensions = 256;
const stop = new Set(("a an the is are am be been was were how what when which who where why can could would do did does i we you they " +
  "my our their your me us this that these those have has had it its in on at for to from with of and or so by as about if " +
  "need please help want get give tell thanks thank hi hello support issue problem question").split(" "));

export function terms(text: string) {
  return (text.normalize("NFKC").toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{M}\p{N}]*/gu) ?? [])
    .filter(t => t.length > 1 && t.length <= 64 && !stop.has(t))
    .map(t => /^[a-z]{3,}s$/.test(t) && !/(ss|us|is)$/.test(t) ? t.slice(0, -1) : t);
}

// Prefer paragraph and sentence boundaries. Carry a few words across hard splits.
export function splitText(body: string) {
  const parts: string[] = [];
  let tail = body.trim();
  while (tail.length > 800) {
    const head = tail.slice(0, 800);
    let cut = [head.lastIndexOf("\n\n"), head.lastIndexOf(". ") + 1, head.lastIndexOf("\n"), head.lastIndexOf(" ")]
      .find(index => index > 420) ?? 800;
    if (/[\uD800-\uDBFF]/.test(head[cut - 1]!)) cut--;
    parts.push(head.slice(0, cut).trim());
    const overlap = head.lastIndexOf(" ", cut - 60);
    const next = head[cut - 1] !== "." && tail[cut] !== "\n" && overlap > cut - 110 ? overlap : cut;
    tail = tail.slice(next).trim();
  }
  if (tail) parts.push(tail);
  return parts;
}

export function cosine(a: readonly number[], b: readonly number[]) {
  if (!a.length || a.length !== b.length) return 0;
  let dot = 0, aa = 0, bb = 0;
  for (let i = 0; i < a.length; i++) {
    const x = a[i]!, y = b[i]!;
    dot += x * y;
    aa += x * x;
    bb += y * y;
  }
  return dot / (Math.sqrt(aa * bb) || 1);
}

// Binary sparse vectors. Coverage keeps short questions useful against longer passages.
export function lexicalScore(query: string[], words: string[]) {
  if (!query.length || !words.length) return 0;
  const indexed = new Set(words);
  const matched = query.filter(word => indexed.has(word)).length;
  const similarity = matched / Math.sqrt(query.length * indexed.size);
  return .65 * matched / query.length + .35 * similarity;
}

export async function embeddings(input: string[]) {
  const response = await fetch("https://api.openai.com/v1/embeddings", {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(8500),
    headers: { Authorization: "Bearer " + env.OPENAI_API_KEY, "Content-Type": "application/json" },
    body: JSON.stringify({ input: input.map(mask), model: embeddingModel, dimensions, encoding_format: "float" }),
  });
  if (!response.ok) throw new Error("Embedding request failed");
  const { data } = z.object({ data: z.array(z.object({
    index: z.number().int(), embedding: z.array(z.number()).length(dimensions),
  })).length(input.length) }).parse(await response.json());
  return data.sort((a, b) => a.index - b.index).map((row, index) => {
    if (row.index !== index || !row.embedding.some(n => n !== 0)) throw new Error("Invalid embedding");
    return row.embedding;
  });
}

export async function indexArticle(title: string, body: string, published: boolean) {
  const texts = published ? splitText(body) : [];
  const input = texts.map(text => title + "\n" + text);
  let vectors: number[][] | undefined;
  if (published && env.KNOWLEDGE_PROVIDER === "openai") {
    try { vectors = await embeddings(input); }
    catch { /* Keep the searchable local index and expose the fallback in the article list. */ }
  }
  return {
    passages: texts.map((text, i) => ({ text, terms: [...new Set(terms(input[i]!))], vector: vectors?.[i] })),
    embeddingModel: vectors ? embeddingModel : null,
  };
}
