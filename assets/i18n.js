import en from './locale-en.json' with {type: 'json'};
import es from './locale-es.json' with {type: 'json'};
import pt from './locale-pt-BR.json' with {type: 'json'};
import fr from './locale-fr.json' with {type: 'json'};
import ja from './locale-ja.json' with {type: 'json'};

const messages = {en, es, 'pt-BR': pt, fr, ja};
const englishKeys = new Map(Object.entries(en).map(([key, phrase]) => [phrase, key]));
const STORAGE_KEY = 'aniloop-language';
let active = 'en';
export const languageOptions = [
  ['en', 'English'],
  ['es', 'Español'],
  ['pt-BR', 'Português (Brasil)'],
  ['fr', 'Français'],
  ['ja', '日本語'],
];

export function chooseLanguage(languages = []) {
  for (const candidate of languages) {
    const code = String(candidate).toLowerCase().split('-')[0];
    const supported = languageOptions.find(([value]) => value.toLowerCase().split('-')[0] === code);
    if (supported) return supported[0];
  }
  return 'en';
}
export const directionFor = (language) => (/^(?:ar|fa|he|ur)(?:-|$)/i.test(language) ? 'rtl' : 'ltr');
export const getLanguage = () => active;

export function applyLanguage(language, root = globalThis.document?.documentElement) {
  active = Object.hasOwn(messages, language) ? language : chooseLanguage([language]);
  if (root) {
    root.lang = active;
    root.dir = directionFor(active);
  }
  return active;
}
export function initLanguage() {
  let saved;
  try {
    saved = globalThis.localStorage?.getItem(STORAGE_KEY);
  } catch {}
  return applyLanguage(Object.hasOwn(messages, saved) ? saved : chooseLanguage(globalThis.navigator?.languages));
}
export function saveLanguage(language) {
  const selected = applyLanguage(language);
  try {
    globalThis.localStorage?.setItem(STORAGE_KEY, selected);
  } catch {}
  return selected;
}
export function t(key, fields = {}) {
  const phrase = messages[active][key] ?? en[key] ?? key;
  return phrase.replace(/\{(\w+)\}/g, (original, name) =>
    Object.hasOwn(fields, name) ? String(fields[name]) : original,
  );
}
export function localize(phrase) {
  const key = englishKeys.get(phrase);
  return key ? t(key) : phrase;
}
