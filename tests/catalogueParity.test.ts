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

const translations = ['de', 'hu'];
const cases = translations.flatMap(language => domains.map(domain => [language, domain] as const));

it.each(cases)('keeps English/%s catalogue keys, values and named parameters aligned for %s', (language, domain) => {
  const en = read('en', domain);
  const other = read(language, domain);
  expect(Object.keys(other).sort()).toEqual(Object.keys(en).sort());
  for (const [name, message] of Object.entries(en)) {
    expect(other[name]?.trim(), `Empty ${language} message: ${domain}.${name}`).toBeTruthy();
    expect(parameters(other[name]), `Parameters differ: ${language}${domain}.${name}`).toEqual(parameters(message));
  }
});

it('compiles every English, German and Hungarian message with the runtime compiler rules', () => {
  const failures: string[] = [];
  for (const language of ['en', 'de', 'hu']) for (const domain of domains) {
    for (const [name, message] of Object.entries(read(language, domain))) {
      baseCompile(message, { onError: error => failures.push(`${language}${domain}.${name}: ${error.message}`) });
    }
  }
  expect(failures).toEqual([]);
});
