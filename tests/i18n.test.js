import test from 'node:test';
import assert from 'node:assert/strict';
import {applyLanguage, chooseLanguage, directionFor, t, localize, languageOptions} from '../assets/i18n.js';
import {readFile} from 'node:fs/promises';
import {catalogIndex} from '../catalog.js';
import {titleMatches} from '../cloud/engine.js';

test('browser locale selection resolves regional variants and applies document language', () => {
  assert.equal(chooseLanguage(['de-AT', 'pt-PT', 'en']), 'pt-BR');
  assert.equal(chooseLanguage(['es-MX']), 'es');
  assert.equal(chooseLanguage(['de-AT']), 'en');
  const root = {};
  assert.equal(applyLanguage('fr-CA', root), 'fr');
  assert.deepEqual(root, {lang: 'fr', dir: 'ltr'});
  assert.equal(directionFor('ar'), 'rtl');
  assert.equal(t('daily'), 'Défi du jour');
  assert.equal(localize('Frames'), 'Cadres');
  assert.equal(t('game.question', {current: 1, total: 3}), 'Question 1 / 3');
  applyLanguage('en');
});

test('locale catalogues have the same keys and interpolation fields', async () => {
  const tables = await Promise.all(
    languageOptions.map(async ([code]) =>
      JSON.parse(await readFile(new URL('../assets/locale-' + code + '.json', import.meta.url), 'utf8')),
    ),
  );
  const fields = (item) => [...item.matchAll(/\{\w+\}/g)].map((hit) => hit[0]).sort();
  for (const table of tables.slice(1)) {
    assert.deepEqual(Object.keys(table), Object.keys(tables[0]));
    for (const key of Object.keys(table)) assert.deepEqual(fields(table[key]), fields(tables[0][key]), key);
  }
});

test('autocomplete and hosted grading accept separate English, romaji and native titles', () => {
  const entry = {
    id: 'ookami',
    title: 'Ōkami to Kōshinryō',
    englishTitle: 'Spice and Wolf',
    romajiTitle: 'Ookami to Koushinryou',
    japaneseTitle: '狼と香辛料',
    aliases: [],
    characters: [],
    screenshots: [],
  };
  const index = catalogIndex([entry]);
  for (const title of [entry.englishTitle, entry.romajiTitle, entry.japaneseTitle]) {
    assert.equal(index.suggest(title)[0].title, entry.englishTitle);
    assert.equal(titleMatches(title, entry), true);
  }
  assert.equal(titleMatches('Wolf', entry), false);
});
