// @vitest-environment node
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';
import { baseCompile } from '@intlify/message-compiler';

type Messages = Record<string, unknown>;
function flatten(messages: Messages, prefix = '', result: Record<string, string> = {}) {
  for (const [key, value] of Object.entries(messages)) {
    const name = prefix ? `${prefix}.${key}` : key;
    if (typeof value === 'string') result[name] = value;
    else if (value && typeof value === 'object') flatten(value as Messages, name, result);
  }
  return result;
}
const domains = ['', '/settings', '/screens', '/dialogs', '/interface'];
const read = (language: string, domain: string) => {
  const file = domain ? `${language}${domain}.json` : `${language}.json`;
  return flatten(JSON.parse(readFileSync(resolve('src/locales', file), 'utf8')));
};
const parameters = (text: string) => [...new Set([...text.matchAll(/\{([A-Za-z_0-9]+)\}/g)].map(match => match[1]))].sort();

it.each(domains)('keeps English/German catalogue keys, values and named parameters aligned for %s', (domain) => {
  const en = read('en', domain);
  const de = read('de', domain);
  expect(Object.keys(de).sort()).toEqual(Object.keys(en).sort());
  for (const [name, message] of Object.entries(en)) {
    expect(de[name]?.trim(), `Empty German message: ${domain}.${name}`).toBeTruthy();
    expect(parameters(de[name]), `Parameters differ: ${domain}.${name}`).toEqual(parameters(message));
  }
});

it('compiles every English and German message with the runtime compiler rules', () => {
  const failures: string[] = [];
  for (const language of ['en', 'de']) for (const domain of domains) {
    for (const [name, message] of Object.entries(read(language, domain))) {
      baseCompile(message, { onError: error => failures.push(`${language}${domain}.${name}: ${error.message}`) });
    }
  }
  expect(failures).toEqual([]);
});
