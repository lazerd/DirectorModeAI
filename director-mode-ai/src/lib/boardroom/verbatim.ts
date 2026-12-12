/**
 * Did the person ask for the exact words? ("Quote section 6.11", "What's the exact wording…",
 * "word for word", "verbatim".) Then Ask shows the verified quotation first, open, instead of a
 * paraphrase with the quote folded away below it. Pure, so the client and the tests share it.
 */
const VERBATIM = /\b(quote|quotes|quoting|quotation|quotations|verbatim|word[\s-]for[\s-]word|exact(?:ly)?\s+(?:wording|words|text|language|says?|said)|precise\s+(?:wording|words|language)|read\s+me\s+(?:the|section|article))\b/i;

export function wantsVerbatim(question: string | null | undefined): boolean {
  return VERBATIM.test(String(question ?? ''));
}

export const VERBATIM_PROMPT_RULE = 'If the person asks for a quote, the exact wording, verbatim text or word for word: the FIRST citation must be the exact words they asked for (the whole sentence or clause, not shortened), and the headline names where it comes from ("Section 6.11 of the bylaws says:") instead of paraphrasing it. The quotation is shown to them first, so don\'t restate it in "why".';
