/* tidy — stars over the worst of what's said in the chat.

   The word list is obscenity's (MIT, npm), which also sees through letters
   swapped for numbers and the like. No list catches everything: it's so
   that a stranger can't put a slur on somebody else's screen just by typing
   it. Whatever's said is only ever passed on, never kept. */

import { asteriskCensorStrategy, englishDataset, englishRecommendedTransformers, RegExpMatcher, TextCensor } from 'obscenity';

const english = englishDataset.build();
const matcher = new RegExpMatcher({
  ...english,
  ...englishRecommendedTransformers,
  // (words it takes for something else)
  whitelistedTerms: [...(english.whitelistedTerms ?? []), 'cockpit', 'peacock', 'cockatoo', 'dick cheney'],
});
const censor = new TextCensor().setStrategy(asteriskCensorStrategy());

export function tidy(text: string): string {
  const found = matcher.getAllMatches(text, true);
  return found.length ? censor.applyTo(text, found) : text;
}
