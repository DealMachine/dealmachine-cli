import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const packageDir = path.resolve(scriptDir, '..');
const assets = [
  {
    label: 'DealMachine Playbook',
    source: path.resolve(packageDir, 'playbook/PLAYBOOK.md'),
    target: 'dealmachine-playbook.md',
  },
  {
    label: 'DealMachine Custom Query Skill',
    source: path.resolve(packageDir, 'skills/dealmachine/CUSTOM_QUERY.md'),
    target: 'custom-query-skill.md',
  },
];

const outputDir = path.resolve(packageDir, 'dist/agents');
fs.mkdirSync(outputDir, { recursive: true });

for (const asset of assets) {
  if (!fs.existsSync(asset.source)) {
    throw new Error(`Missing ${asset.label}. Checked: ${asset.source}`);
  }
  fs.copyFileSync(asset.source, path.join(outputDir, asset.target));
}
