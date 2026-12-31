import { categoryExamples, priorityExamples, sentimentExamples } from "./examples.js";

const stop = new Set("about am a an the and or is are was were be been this it that of for i my our me you your in on to from with can could have has do does did please very so as at we but when after".split(" "));
function features(text: string) {
  const words = (text.toLowerCase().replace(/can't/g, "cannot").match(/[a-z]+|[0-9]+/g) ?? [])
    .filter(word => !stop.has(word));
  const terms = new Set(words.filter(word => word !== "not"));
  for (let i = 1; i < words.length; i++) terms.add(words[i - 1] + " " + words[i]);
  return terms;
}

// Fit binary TF-IDF vectors once at startup. Repeating a word cannot increase its weight.
function train<L extends string>(examples: Record<L, readonly string[]>, fallback: NoInfer<L>, extract = features) {
  const documents = (Object.keys(examples) as L[]).flatMap(label =>
    examples[label].map(text => ({ label, terms: extract(text) })));
  const frequency = new Map<string, number>();
  for (const { terms } of documents) {
    for (const term of terms) frequency.set(term, (frequency.get(term) ?? 0) + 1);
  }
  function vector(terms: Set<string>) {
    const weights = new Map<string, number>();
    let squared = 0;
    for (const term of terms) {
      const count = frequency.get(term);
      if (!count) continue;
      const weight = 1 + Math.log((documents.length + 1) / (count + 1));
      weights.set(term, weight);
      squared += weight * weight;
    }
    return { weights, norm: Math.sqrt(squared) };
  }
  const training = documents.map(({ label, terms }) => ({ label, ...vector(terms) }));
  return (terms: Set<string>) => {
    const query = vector(terms);
    if (!query.norm) return { label: fallback, uncertain: true };
    const nearest = training.map(doc => {
      let dot = 0;
      for (const [term, weight] of doc.weights) dot += weight * (query.weights.get(term) ?? 0);
      return { label: doc.label, similarity: dot / (doc.norm * query.norm) };
    }).sort((a, b) => b.similarity - a.similarity).slice(0, 3);

    const votes = new Map<L, number>();
    for (const { label, similarity } of nearest) {
      votes.set(label, (votes.get(label) ?? 0) + similarity ** 2);
    }
    const [winner, runnerUp] = [...votes].sort((a, b) => b[1] - a[1]);
    const ambiguous = !winner || winner[1] <= (runnerUp?.[1] ?? 0) * 1.25;
    const best = nearest[0]?.similarity ?? 0;
    if (ambiguous || best < 0.28) return { label: fallback, uncertain: true };
    return { label: winner[0], uncertain: best < 0.4 };
  };
}

const category = train(categoryExamples, "general");
const priority = train(priorityExamples, "medium");
const sentiment = train(sentimentExamples, "neutral");

// Learn feedback tone separately so adding examples does not change ticket triage.
const feedbackTone = train({
  positive: [...sentimentExamples.positive, "Great support and quick response", "Excellent service thank you",
    "Fast friendly and professional", "Solved my issue quickly", "Very helpful support", "Good", "Thanks", "Good service", "Happy", "Satisfied", "Helpful"],
  neutral: [...sentimentExamples.neutral, "The team replied to my request", "It was okay", "Average experience"],
  negative: [...sentimentExamples.negative, "Poor support and slow response", "Not solved still broken",
    "Not helpful at all", "Bad service", "Not good", "Terrible support", "Slow", "Not satisfied", "Not happy"],
}, "neutral", feedbackFeatures);

export function classifyFeedback(comment: string) {
  if (!comment.trim()) return { sentiment: null, needsReview: false };
  const { label, uncertain } = feedbackTone(feedbackFeatures(comment));
  return { sentiment: uncertain ? null : label, needsReview: uncertain };
}

function feedbackFeatures(comment: string) {
  const terms = features(comment.replace(/n['\u2019]t\b/gi, " not"));
  // A negated adjective should not also vote for its positive meaning.
  for (const term of terms) if (term.startsWith("not ")) terms.delete(term.slice(4));
  for (const term of ["support", "service", "team", "response", "issue", "experience"]) terms.delete(term);
  return terms;
}

export function classifyTicket({ subject, description }: { subject: string; description: string }) {
  const terms = features(subject + " " + description);
  const topic = category(terms);
  const severity = priority(terms);
  const tone = sentiment(terms);
  return {
    category: topic.label,
    suggestedPriority: severity.label,
    sentiment: tone.label,
    needsReview: topic.uncertain || severity.uncertain || tone.uncertain,
    model: "tfidf-knn-v1",
    classifiedAt: new Date(),
  };
}
