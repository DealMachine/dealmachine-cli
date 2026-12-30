/**
 * Login command - Device auth flow or direct API key
 */

import chalk from 'chalk';
import { createSpinner } from '../lib/output.js';
import open from 'open';
import os from 'os';
import { activeEnvironment, writeConfig, readConfig, selectEnvironment } from '../lib/config.js';
import { requestDeviceCode, pollForToken, verifyCredentials } from '../lib/api.js';
import { getApiBaseUrl } from '../lib/client.js';

const CLIENT_ID = 'dealmachine-next-cli';

interface LoginOptions {
  noBrowser?: boolean;
  key?: string;
  env?: 'local' | 'staging' | 'production';
  /** The person has no account yet: the browser opens on the sign-up form and comes back here. */
  signup?: boolean;
}

export async function login(options: LoginOptions): Promise<void> {
  // Settle on one environment before anything else, so the API this signs in against and the
  // environment the new key is saved under are always the same (APP-22684).
  const env = options.env ?? activeEnvironment() ?? 'production';
  process.env.DM_ENV = env;

  // This is the sign-in for that environment, if it has one. An explicit --key always replaces it.
  const existingConfig = options.key ? null : readConfig();
  if (existingConfig && (await verifyCredentials(existingConfig.apiKey)).rejected) {
    // The saved key expired or was revoked. Returning here would leave no way to replace it short
    // of `dm logout`, even though every rejected request tells people to run `dm login`.
    console.log(chalk.yellow(`The saved ${env} sign-in no longer works, so signing in again.`));
    console.log('');
  } else if (existingConfig) {
    if (options.env) {
      // Already signed in to that environment: make it the one commands use, and keep the others.
      selectEnvironment(options.env);
      console.log(chalk.green(`Switched to ${chalk.bold(options.env)} environment`));
      console.log(`  Organization: ${chalk.cyan(existingConfig.organizationName)}`);
      console.log(`  API: ${chalk.dim(getApiBaseUrl())}`);
      return;
    }
    console.log(chalk.yellow('You are already logged in as:'));
    console.log(`  Organization: ${chalk.cyan(existingConfig.organizationName)}`);
    console.log(`  Environment:  ${chalk.cyan(existingConfig.apiEnvironment || 'production')}`);
    console.log('');
    console.log(`Run ${chalk.cyan('dm logout')} first to switch accounts.`);
    return;
  }

  // Direct API key login (for local dev / CI)
  if (options.key) {
    await loginWithKey(options.key, env);
    return;
  }

  // Device auth flow (browser-based)
  const hostname = os.hostname().replace(/\.(lan|local|home|localdomain)$/i, '') || 'CLI';

  const spinner = createSpinner('Requesting device code...').start();

  let deviceCode: Awaited<ReturnType<typeof requestDeviceCode>>;
  try {
    deviceCode = await requestDeviceCode(CLIENT_ID, hostname);
    spinner.stop();
  } catch (error) {
    spinner.fail('Failed to request device code');
    const message = error instanceof Error ? error.message : 'Unknown error';
    console.error(chalk.red(`Error: ${message}`));
    process.exit(1);
  }

  console.log('');
  console.log(
    chalk.bold(
      options.signup ? 'Create your account in the browser, then come back here:' : 'To complete authentication:'
    )
  );
  console.log('');
  const browserUrl = options.signup
    ? `${deviceCode.verification_uri_complete}&signup=1`
    : deviceCode.verification_uri_complete;
  if (options.signup) {
    // The whole address, so someone on a machine with no browser can open it anywhere.
    console.log(`  1. Open: ${chalk.cyan(browserUrl)}`);
    console.log(`  2. Check that the page shows: ${chalk.bold.yellow(deviceCode.user_code)}`);
  } else {
    console.log(`  1. Visit: ${chalk.cyan(deviceCode.verification_uri)}`);
    console.log(`  2. Enter code: ${chalk.bold.yellow(deviceCode.user_code)}`);
  }
  console.log('');

  if (!options.noBrowser) {
    console.log(chalk.dim('Opening browser...'));
    try {
      await open(browserUrl);
    } catch {
      console.log(chalk.dim('(Could not open browser automatically)'));
    }
  }

  const pollSpinner = createSpinner('Waiting for authorization...').start();

  let interval = deviceCode.interval * 1000;
  const maxTime = deviceCode.expires_in * 1000;
  const startTime = Date.now();

  while (Date.now() - startTime < maxTime) {
    const result = await pollForToken(deviceCode.device_code, CLIENT_ID);

    switch (result.status) {
      case 'success':
        pollSpinner.stop();

        writeConfig({
          apiKey: result.data.api_key,
          keyId: result.data.key_id,
          organizationId: result.data.organization.id,
          organizationName: result.data.organization.name,
          organizationSlug: result.data.organization.slug,
          apiEnvironment: env,
        });

        console.log('');
        console.log(chalk.green('Successfully authenticated!'));
        console.log('');
        console.log(`  Organization: ${chalk.cyan(result.data.organization.name)}`);
        console.log('');
        await printWhatNext(result.data.api_key);
        return;

      case 'pending':
        break;

      case 'slow_down':
        interval += 5000;
        break;

      case 'denied':
        pollSpinner.fail('Authorization denied');
        console.log(chalk.red(`\nThe authorization request was denied.`));
        process.exit(1);
        break;

      case 'expired':
        pollSpinner.fail('Code expired');
        console.log(chalk.red(`\nThe device code has expired. Please try again.`));
        process.exit(1);
        break;

      case 'error':
        pollSpinner.fail('Error');
        console.log(chalk.red(`\nError: ${result.message}`));
        process.exit(1);
        break;
    }

    await new Promise((resolve) => setTimeout(resolve, interval));
  }

  pollSpinner.fail('Timed out');
  console.log(chalk.red('\nAuthentication timed out. Please try again.'));
  process.exit(1);
}

/** After connecting: the free credits this workspace has and a first command to try, or how to check the sign-in. */
export async function printWhatNext(apiKey: string): Promise<void> {
  const { freeCredits } = await verifyCredentials(apiKey);
  if (!freeCredits) {
    console.log(`Run ${chalk.cyan('dm whoami')} to verify your credentials.`);
    return;
  }
  if (freeCredits.remaining === 0) {
    console.log('Your free credits are used up, and they do not renew. Property counts still work. See plans with `dm plans`.');
    return;
  }
  console.log(
    chalk.green(
      `You have ${freeCredits.remaining.toLocaleString('en-US')} free credits for property and company records. No card needed.`
    )
  );
  console.log('');
  console.log('Try one:');
  console.log(`  ${chalk.cyan('dm enrich address "123 Main St, Austin, TX 78704" --usage-purpose "Trying DealMachine on a house I know" --usage-industry personal')}`);
  console.log(chalk.dim('Free credits ask what records are for. Put your own reason in, and run `dm usage industries` for the industries.'));
  console.log(chalk.dim('People, phones and emails need a plan. Run `dm usage` to see what is left.'));
}

/**
 * Login with a raw API key (skips browser flow).
 * Verifies the key against the API, then stores it.
 */
async function loginWithKey(apiKey: string, env: 'local' | 'staging' | 'production'): Promise<void> {
  const baseUrl = getApiBaseUrl();
  console.log(chalk.dim(`Verifying key against ${baseUrl}...`));

  const spinner = createSpinner('Verifying API key...').start();
  const result = await verifyCredentials(apiKey);

  if (result.awaitingEmailConfirmation) {
    spinner.fail('API key is not on yet');
    console.error(
      chalk.red('\nThis key is off until you open the link DealMachine emailed you and confirm it.')
    );
    process.exit(1);
  }

  if (!result.valid || !result.organization) {
    spinner.fail('Invalid API key');
    console.error(chalk.red('\nThe API key could not be verified.'));
    console.log(chalk.dim(`Checked: ${baseUrl}`));
    process.exit(1);
  }

  spinner.succeed('API key verified');

  writeConfig({
    apiKey,
    keyId: 'manual',
    organizationId: result.organization.id,
    organizationName: result.organization.name,
    organizationSlug: result.organization.slug || '',
    apiEnvironment: env,
  });

  console.log('');
  console.log(chalk.green('Successfully authenticated!'));
  console.log('');
  console.log(`  Organization: ${chalk.cyan(result.organization.name)}`);
  console.log(`  API:          ${chalk.dim(baseUrl)}`);
  console.log('');
}
