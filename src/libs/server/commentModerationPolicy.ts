const hour = 60 * 60 * 1000;
export const commentReportWindow = 24 * hour;
export const commentReportThreshold = 3;
export const commentReportRateWindow = hour;
export const commentReportRateLimit = 10;

const defaultTerms = ['너 따위는 죽어 버려', '너 같은 건 죽어 버려'];

function normalise(text: string) {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\u200b-\u200f\u202a-\u202e\u2060\u2066-\u2069\ufeff]/g, '');
}

function configuredTerms(): string[] {
  const raw = process.env.MODERATION_HIGH_RISK_COMMENT_TERMS;
  if (!raw) return [];
  try {
    const terms: unknown = JSON.parse(raw);
    if (!Array.isArray(terms)) return [];
    return terms
      .filter(
        (term): term is string =>
          typeof term === 'string' &&
          term.trim().length >= 4 &&
          term.length <= 100
      )
      .slice(0, 100);
  } catch {
    return [];
  }
}

export function matchHighRiskComment(text: string) {
  const unquoted = normalise(text).replace(
    /"[^"\n]*"|'[^'\n]*'|“[^”\n]*”|‘[^’\n]*’|「[^」\n]*」|『[^』\n]*』/g,
    '\n'
  );
  for (const term of [...defaultTerms, ...configuredTerms()]) {
    const escaped = normalise(term)
      .trim()
      .replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (!escaped) continue;
    const phrase = escaped.replace(/\s+/g, '[^\\S\\n]*');
    const pattern = new RegExp(
      `(?:^|[^\\p{L}\\p{N}])${phrase}(?:$|[^\\p{L}\\p{N}])`,
      'u'
    );
    if (pattern.test(unquoted)) return term;
  }
  return null;
}
