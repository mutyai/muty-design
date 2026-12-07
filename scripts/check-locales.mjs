import assert from 'node:assert/strict';
import fs from 'node:fs/promises';

const folder = new URL('../web/locales/',import.meta.url);
const dictionaries = new Map();
for (const file of (await fs.readdir(folder)).filter(name=>name.endsWith('.json'))) {
  const source = await fs.readFile(new URL(file,folder),'utf8');
  const translations = JSON.parse(source);
  const keys = [...source.matchAll(/^\s*"([^"]+)"\s*:/gm)].map(match=>match[1]);
  assert.equal(new Set(keys).size,keys.length,file+' contains duplicate message IDs');
  for (const [id,copy] of Object.entries(translations)) {
    assert.match(id,/^[a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)*$/,file+' has an invalid message ID');
    assert.equal(typeof copy,'string',file+' has an invalid translation for '+id);
  }
  dictionaries.set(file,translations);
}
const english = {...dictionaries.get('en.json'),...dictionaries.get('en-card.json'),...dictionaries.get('account-en.json')};
const chinese = {...dictionaries.get('zh-CN.json'),...dictionaries.get('account-zh-CN.json')};
const placeholders = copy => [...new Set(copy.match(/\{[a-zA-Z]\w*\}/g) ?? [])].sort();
for (const [file,data] of dictionaries) {
  for (const [id,copy] of Object.entries(data)) {
    const original = chinese[id] ?? english[id];
    assert.ok(typeof original==='string',file+' has an unknown ID '+id);
    assert.deepEqual(placeholders(copy),placeholders(original),file+' changes the placeholders for '+id);
  }
}
for (const id of Object.keys(english)) assert.ok(Object.hasOwn(chinese,id),'Chinese source is missing '+id);
console.log('Validated '+Object.keys(chinese).length+' message IDs in '+dictionaries.size+' dictionaries.');
