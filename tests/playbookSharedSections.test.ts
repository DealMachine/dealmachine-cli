import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// APP-28438: this playbook holds the source of the sections the MCP's and the
// app's playbooks copy, so every agent searches the same way. Changing one
// here without updating its hash would leave those copies behind unnoticed.

const root = resolve(__dirname, '..');
const lock = JSON.parse(readFileSync(resolve(root, 'playbook/shared-sections.json'), 'utf8')) as {
  sections: Record<string, { sha256: string }>;
};

function sharedSection(text: string, name: string): string | null {
  const start = text.indexOf(`<!-- shared:${name}`);
  const endMarker = `<!-- /shared:${name} -->`;
  const end = text.indexOf(endMarker);
  if (start < 0 || end < start) return null;
  return text.slice(start, end + endMarker.length);
}

describe('playbook sections the MCP and the app copy', () => {
  const playbook = readFileSync(resolve(root, 'playbook/PLAYBOOK.md'), 'utf8');
  for (const [name, { sha256 }] of Object.entries(lock.sections)) {
    it(`playbook/PLAYBOOK.md's ${name} section matches its published hash`, () => {
      const section = sharedSection(playbook, name);
      expect(section, `playbook/PLAYBOOK.md has no ${name} section`).not.toBeNull();
      expect(
        createHash('sha256').update(section!).digest('hex'),
        `playbook/PLAYBOOK.md's ${name} section changed. Set its new sha256 in playbook/shared-sections.json, then copy the section into the MCP's assets/playbook.md and the app's playbooks.`
      ).toBe(sha256);
    });
  }
});
