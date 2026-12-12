import {MAX_GENERATED_PAGES} from '../web/canvas-limits.js';

const numberWords = [
  'zero null zéro cero', 'one ein eine eins un une uno una', 'two zwei deux dos', 'three drei trois tres',
  'four vier quatre cuatro', 'five fünf cinq cinco', 'six sechs seis', 'seven sieben sept siete',
  'eight acht huit ocho', 'nine neun neuf nueve', 'ten zehn dix diez', 'eleven elf onze once',
  'twelve zwölf douze doce', 'thirteen dreizehn treize trece', 'fourteen vierzehn quatorze catorce',
  'fifteen fünfzehn quinze quince', 'sixteen sechzehn seize dieciséis', 'seventeen siebzehn dix-sept diecisiete',
  'eighteen achtzehn dix-huit dieciocho', 'nineteen neunzehn dix-neuf diecinueve', 'twenty zwanzig vingt veinte',
];
const westernNumbers = new Map(numberWords.flatMap((words, count) => words.split(' ').map(word => [word, count])));
const chinese = '零一二三四五六七八九';
const easternDigits = '[零一二三四五六七八九十两兩〇]';
const westernNumeral = `(?:\\d+|${[...westernNumbers.keys()].join('|')})`;
const pageCountPattern = new RegExp(
  `(?<![\\p{L}\\p{N}])(?<western>${westernNumeral})(?:\\s+(?:pages?|seiten?|páginas?)(?![\\p{L}\\p{N}])|[-‑–]page(?![\\p{L}\\p{N}]))` +
  `|(?<![\\p{N}零一二三四五六七八九十两兩〇])(?<eastern>\\d+|${easternDigits}?十${easternDigits}?|${easternDigits})\\s*(?:页|頁|ページ)(?!码|碼|目)`,
  'giu',
);
const rangePrefix = new RegExp(`(?:${westernNumeral}|${easternDigits})\\s*(?:[-–—~～到至]|\\b(?:to|bis|a|à))$`, 'iu');

function numberFromText(value) {
  if (/^\d+$/.test(value)) return Number(value);
  const word = westernNumbers.get(value.toLowerCase());
  if (word !== undefined) return word;
  const digit = char => char === '两' || char === '兩' ? 2 : char === '〇' ? 0 : chinese.indexOf(char);
  return [...value].reduce((count, char, index) => char === '十'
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
    if (/(?:第|约|約|至少|最多|不少于|不超过)$/u.test(before)
      || /^(?:左右|以内|以上|以下|から)/u.test(after)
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
