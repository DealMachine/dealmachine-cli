/**
 * dm update: check for a newer CLI and install it.
 */

import { execFileSync, spawnSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import chalk from 'chalk';
import { confirmPrompt, isNonInteractive } from '../lib/confirm.js';
import { isQuiet, printJson } from '../lib/output.js';
import {
  cliPackagePath,
  commandText,
  detectInstall,
  fetchLatestVersion,
  isNewer,
  NOTICE_EVERY_MS,
  readUpdateCache,
  updateNoticeLine,
  updateNoticesOff,
  writeUpdateCache,
  type InstallInfo,
} from '../lib/updates.js';
import { CLI_VERSION } from '../version.js';

interface UpdateOptions {
  check?: boolean;
  json?: boolean;
  yes?: boolean;
}

function npmGlobalRoot(): string | undefined {
  try {
    return execFileSync('npm', ['root', '-g'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      shell: process.platform === 'win32',
      timeout: 10_000,
    }).trim();
  } catch {
    return undefined;
  }
}

/** Compares real paths, since a folder can have two names (macOS's /var is /private/var). */
function realPath(folder: string | undefined): string | undefined {
  if (!folder) return undefined;
  try {
    return realpathSync(folder);
  } catch {
    return folder;
  }
}

export function installInfo(): InstallInfo {
  return detectInstall(realPath(cliPackagePath()) ?? cliPackagePath(), realPath(npmGlobalRoot()));
}

function status(latest: string, install: InstallInfo) {
  return {
    current_version: CLI_VERSION,
    latest_version: latest,
    update_available: isNewer(latest),
    installed_with: install.kind,
    package: install.packageName,
    update_command: install.command ? commandText(install.command) : null,
    advice: install.advice ?? null,
  };
}

/** Runs the package manager's own update. Returns whether it worked. */
export function runUpdate(install: InstallInfo, latest: string, options: { json?: boolean } = {}): boolean {
  if (!install.command) return false;
  console.error(chalk.dim(`Running ${commandText(install.command)}`));
  const result = spawnSync(install.command.file, install.command.args, {
    // With --json, the package manager's own output goes to stderr so stdout stays one JSON answer.
    stdio: options.json ? ['inherit', 2, 2] : 'inherit',
    shell: process.platform === 'win32',
  });
  if (result.status !== 0) {
    console.error(chalk.red(`The update did not finish. Run ${commandText(install.command)} yourself to see why.`));
    if (result.error && 'code' in result.error && result.error.code === 'ENOENT') {
      console.error(chalk.dim(`${install.command.file} was not found on this computer.`));
    }
    return false;
  }
  writeUpdateCache({ ...readUpdateCache(), checkedAt: new Date().toISOString(), latest });
  console.error(chalk.green(`Updated the DealMachine CLI to ${latest}.`));
  return true;
}

export async function update(options: UpdateOptions): Promise<void> {
  let latest: string;
  try {
    latest = await fetchLatestVersion(8000);
  } catch {
    const message = 'Could not reach npm to check for a newer DealMachine CLI. Try again in a moment.';
    if (options.json) printJson({ error: { code: 'update_check_failed', message } });
    else console.error(chalk.red(message));
    process.exitCode = 1;
    return;
  }
  writeUpdateCache({ ...readUpdateCache(), checkedAt: new Date().toISOString(), latest });

  const install = installInfo();
  const answer = status(latest, install);

  if (options.check || (options.json && !options.yes)) {
    if (options.json) {
      printJson(answer);
      return;
    }
    console.log(
      answer.update_available
        ? updateNoticeLine(latest)
        : `You have the newest DealMachine CLI (${CLI_VERSION}).`
    );
    return;
  }

  if (!answer.update_available) {
    if (options.json) printJson(answer);
    else console.log(`You have the newest DealMachine CLI (${CLI_VERSION}).`);
    return;
  }

  if (!install.command) {
    if (options.json) printJson(answer);
    else console.log(`DealMachine CLI ${latest} is out (you have ${CLI_VERSION}). ${install.advice}`);
    return;
  }

  if (!options.yes) {
    if (isNonInteractive(options)) {
      console.log(`${updateNoticeLine(latest)} Pass --yes to install it without asking.`);
      return;
    }
    const go = await confirmPrompt(`Update the DealMachine CLI from ${CLI_VERSION} to ${latest}?`);
    if (!go) {
      console.log('Not updated.');
      return;
    }
  }

  const worked = runUpdate(install, latest, { json: options.json });
  if (options.json) printJson({ ...answer, updated: worked });
  if (!worked) process.exitCode = 1;
}

/**
 * After a Command, at most once a day: a person at a terminal is asked once per new version
 * whether to update; otherwise one line on stderr says a newer version is out.
 */
export async function afterCommand(options: { json?: boolean }, now = Date.now()): Promise<void> {
  if (updateNoticesOff() || isQuiet()) return;
  const cache = readUpdateCache();
  if (!isNewer(cache.latest)) return;
  const latest = cache.latest;
  if (options.json && isNonInteractive(options)) return;
  const notifiedAt = cache.notifiedAt ? Date.parse(cache.notifiedAt) : Number.NaN;
  if (Number.isFinite(notifiedAt) && now - notifiedAt < NOTICE_EVERY_MS) return;
  const notified = { ...cache, notifiedAt: new Date(now).toISOString() };
  if (isNonInteractive(options) || cache.askedAbout === latest) {
    writeUpdateCache(notified);
    console.error(chalk.yellow(updateNoticeLine(latest)));
    return;
  }
  writeUpdateCache({ ...notified, askedAbout: latest });
  const install = installInfo();
  console.error('');
  if (!install.command) {
    console.error(chalk.yellow(`DealMachine CLI ${latest} is out (you have ${CLI_VERSION}). ${install.advice}`));
    return;
  }
  const go = await confirmPrompt(
    chalk.yellow(`DealMachine CLI ${latest} is out (you have ${CLI_VERSION}). Update now?`)
  );
  if (go) runUpdate(install, latest);
  else console.error(chalk.dim('You can update any time with dm update.'));
}
