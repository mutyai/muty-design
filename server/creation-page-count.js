import {MAX_GENERATED_PAGES} from '../web/canvas-limits.js';
import eastAsian from '../web/locales/input/east-asian-page-count.json' with {type:'json'};

const numberWords = [
  'zero null zéro cero', 'one ein eine eins un une uno una', 'two zwei deux dos', 'three drei trois tres',
  'four vier quatre cuatro', 'five fünf cinq cinco', 'six sechs seis', 'seven sieben sept siete',
  'eight acht huit ocho', 'nine neun neuf nueve', 'ten zehn dix diez', 'eleven elf onze once',
  'twelve zwölf douze doce', 'thirteen dreizehn treize trece', 'fourteen vierzehn quatorze catorce',
  'fifteen fünfzehn quinze quince', 'sixteen sechzehn seize dieciséis', 'seventeen siebzehn dix-sept diecisiete',
  'eighteen achtzehn dix-huit dieciocho', 'nineteen neunzehn dix-neuf diecinueve', 'twenty zwanzig vingt veinte',
];
const westernNumbers = new Map(numberWords.flatMap((words, count) => words.split(' ').map(word => [word, count])));
const easternCharacters = eastAsian.digits + eastAsian.tens + Object.keys(eastAsian.digitAliases).join('');
const easternDigits = `[${easternCharacters}]`;
const nonExactPrefix = new RegExp(`(?:${eastAsian.nonExactPrefixes.join('|')})$`, 'u');
const nonExactSuffix = new RegExp(`^(?:${eastAsian.nonExactSuffixes.join('|')})`, 'u');
const westernNumeral = `(?:\\d+|${[...westernNumbers.keys()].join('|')})`;
const pageCountPattern = new RegExp(
  `(?<![\\p{L}\\p{N}])(?<western>${westernNumeral})(?:\\s+(?:pages?|seiten?|páginas?)(?![\\p{L}\\p{N}])|[-‑–]page(?![\\p{L}\\p{N}]))` +
  `|(?<![\\p{N}${easternCharacters}])(?<eastern>\\d+|${easternDigits}?${eastAsian.tens}${easternDigits}?|${easternDigits})\\s*(?:${eastAsian.pageSuffixes.join('|')})(?!${eastAsian.excludedPageSuffixes.join('|')})`,
  'giu',
);
const rangePrefix = new RegExp(`(?:${westernNumeral}|${easternDigits})\\s*(?:[-–—~${eastAsian.rangeSeparators}]|\\b(?:to|bis|a|à))$`, 'iu');

function numberFromText(value) {
  if (/^\d+$/.test(value)) return Number(value);
  const word = westernNumbers.get(value.toLowerCase());
  if (word !== undefined) return word;
  const digit = char => eastAsian.digitAliases[char] ?? eastAsian.digits.indexOf(char);
  return [...value].reduce((count, char, index) => char === eastAsian.tens
    ? (index === 0 ? 1 : count) * 10
    : count + digit(char), 0);
}

export function resolveCreationPageCount(prompt, preference) {
  const text = prompt.normalize('NFKC');
  const counts = new Set();
  for (const match of text.matchAll(pageCountPattern)) {
    const before = text.slice(0, match.index).trimEnd();
    const after = text.slice(match.index + match[0].length).trimStart();
    // Ordinals, ranges and bounds do not specify an exact output length.
    if (nonExactPrefix.test(before)
      || nonExactSuffix.test(after)
      || /[-‑–]page$/i.test(match[0]) && /^(?:PDF|attachment|source material)\b/i.test(after)
      || rangePrefix.test(before)
      || /\b(?:about|around|at least|at most|up to|approximately)$/i.test(before)) continue;
    counts.add(numberFromText(match.groups.western || match.groups.eastern));
  }
  return counts.size === 1 ? [...counts][0] : preference;
}

export function outlinePageInstruction(pageCount) {
  return pageCount == null
    ? `Choose 1 to ${MAX_GENERATED_PAGES} pages based on the topic, amount of material, and reading flow.`
    : `Generate exactly ${pageCount} pages.`;
}
