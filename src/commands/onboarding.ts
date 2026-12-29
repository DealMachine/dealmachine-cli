/**
 * Public API onboarding commands.
 */

import chalk from 'chalk';
import open from 'open';
import {
  apiRequest,
  buildCliActivateUrl,
  buildCliTrialUrl,
  getApiBaseUrl,
  SubscriptionRequiredError,
  type ApiError,
} from '../lib/client.js';
import { verifyCredentials } from '../lib/api.js';
import { login, printWhatNext } from './login.js';
import { readConfig, writeConfig, type ApiEnvironment } from '../lib/config.js';
import { createSpinner, printHeader, printJson, printTable } from '../lib/output.js';
import { CLI_USER_AGENT } from '../version.js';

interface SignupResponse {
  api_key: string;
  key_id: string;
  organization: {
    id: number;
    name: string;
    slug: string;
  };
  /** True when the key is off until the link emailed to the address is used. */
  email_confirmation_required?: boolean;
  /** One-time credits for property and company records, when this account got them. */
  free_credits?: { credits: number };
  message: string;
}

interface PublicPlan {
  id: string;
  name: string;
  description: string;
  type: 'solo';
  pricing: {
    currency: string;
    monthly_price_cents: number;
    annual_price_cents: number;
    is_per_user: boolean;
  };
  credits: {
    enrichment_per_month: number;
    enrichment_per_year: number;
    ai_per_month: number;
  };
  stripe_price_ids: {
    monthly: string;
    annual: string;
  };
  features: string[];
  seats: {
    min: number | null;
    max: number | null;
  };
}

interface PlansResponse {
  plans: PublicPlan[];
  trial_offer?: {
    price_cents: number;
    price_usd: number;
    days: number;
    credits: number;
    summary: string;
    trial_url: string;
  };
  free_tier: {
    enrichment_credit_cap: number;
    ai_credit_cap: number;
    api_access?: boolean;
    counts_and_estimates_cost_credits?: boolean;
    enrichment_requires_subscription?: boolean;
    available_operations?: string[];
  };
}

interface CheckoutResponse {
  checkout_url: string;
  session_id: string;
  expires_at: string;
  payment_status?: 'pending';
  trial?: boolean;
  trial_days?: number;
  trial_price_cents?: number;
  trial_credits?: number;
  next_step?: string;
}

async function publicApiRequest<T>(
  path: string,
  options: {
    method?: 'GET' | 'POST';
    body?: Record<string, unknown>;
    query?: Record<string, string | number | boolean | undefined>;
  } = {}
): Promise<T> {
  const { method = 'GET', body, query } = options;
  const url = new URL(`${getApiBaseUrl()}${path}`);

  if (query) {
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined) {
        url.searchParams.set(key, String(value));
      }
    }
  }

  const response = await fetch(url, {
    method,
    headers: {
      'Content-Type': 'application/json',
      'User-Agent': CLI_USER_AGENT,
      'X-DealMachine-Source': 'cli',
      'X-DealMachine-Channel': 'cli',
    },
    ...(body && { body: JSON.stringify(body) }),
  });

  if (!response.ok) {
    const error = (await response.json().catch(() => ({}))) as ApiError;
    const message = error.error?.message || `Request failed with status ${response.status}`;
    const code = error.error?.code ? ` [${error.error.code}]` : '';
    console.error(chalk.red(`Error: ${message}${code}`));
    console.error(chalk.dim(`  ${method} ${path} -> ${response.status}`));
    process.exit(1);
  }

  return response.json() as Promise<T>;
}

function centsToDollars(cents: number): string {
  return `$${(cents / 100).toLocaleString('en-US', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })}`;
}

export async function trial(options: {
  open?: boolean;
  checkout?: boolean;
  priceId?: string;
  yes?: boolean;
  env?: ApiEnvironment;
  json?: boolean;
}): Promise<void> {
  if (options.env) {
    process.env.DM_ENV = options.env;
  }

  if (options.checkout) {
    let priceId = options.priceId;
    if (!priceId) {
      try {
        const catalog = await apiRequest<PlansResponse>('/account/plans', {
          throwOnSubscriptionRequired: true,
        });
        const preferred =
          catalog.plans.find((p) => p.name.toLowerCase() === 'pro' || p.id === 'pro') ??
          catalog.plans[0];
        priceId = preferred?.stripe_price_ids.monthly;
      } catch (err) {
        if (err instanceof SubscriptionRequiredError && err.reason !== 'payment_failed') {
          const fallbackUrl = err.trialUrl || buildCliTrialUrl('cli_trial_checkout_fallback');
          if (options.open) await open(fallbackUrl);
          if (options.json) {
            printJson({
              mode: 'browser_trial',
              trial_url: fallbackUrl,
              offer: '$1 for 3 days (50 data credits)',
              reason: 'api_key_requires_plan',
              next_step: `Open ${fallbackUrl} to start the $1 for 3 days trial in your browser. Your existing API key activates automatically right after checkout.`,
            });
            return;
          }
          printHeader('Start $1 Trial in Browser');
          console.log('  API keys on a free workspace cannot create a Stripe checkout directly.');
          console.log(`  Start the $1 for 3 days trial (50 credits) here: ${chalk.cyan(fallbackUrl)}`);
          console.log('  Your API key unlocks automatically as soon as checkout finishes.');
          console.log();
          return;
        }
        throw err;
      }
    }
    if (!priceId) {
      console.error(chalk.red('Error: Could not find a monthly plan price ID. Run dm plans first.'));
      process.exit(1);
    }
    await checkout({
      priceId,
      trial: true,
      yes: options.yes,
      open: options.open,
      json: options.json,
    });
    return;
  }

  const trialUrl = buildCliTrialUrl('cli_trial_cmd');
  const activateUrl = buildCliActivateUrl('cli_trial_cmd');

  const payload = {
    offer: '$1 for 3 days (50 data credits)',
    price_usd: 1,
    days: 3,
    credits: 50,
    payment_methods: ['apple_pay', 'google_pay', 'stripe_link', 'card'],
    trial_url: trialUrl,
    activate_url: activateUrl,
    steps: [
      `Open ${trialUrl} and pay $1 (Apple Pay, Google Pay, Stripe Link, or card).`,
      'Run `dm login` (or grab an API key from Settings > Developer) to authenticate the CLI.',
      'Use your 50 trial credits with `dm enrich`, `dm properties`, or `dm people`.',
      'When your 50 trial credits run out, run `dm subscription activate --yes` or open activate_url to unlock full monthly credits immediately.',
    ],
  };

  if (options.open) {
    await open(trialUrl);
  }

  if (options.json) {
    printJson({ ...payload, ...(options.open ? { opened: true } : {}) });
    return;
  }

  printHeader('DealMachine API Trial — $1 for 3 Days');
  console.log('  Start immediately with 50 data credits for $1 (Apple Pay, Google Pay, Stripe Link, or card).');
  console.log();
  console.log(`  ${chalk.cyan('Start trial:')}     ${chalk.underline(trialUrl)}`);
  console.log(`  ${chalk.cyan('Upgrade early:')}   ${activateUrl}`);
  console.log();
  console.log(chalk.bold('  Quickstart:'));
  console.log('    1. Click the link above (or run `dm trial --open`) and complete the $1 checkout.');
  console.log('    2. Run `dm login` to connect this CLI.');
  console.log('    3. Run `dm enrich address "123 Main St, Austin, TX 78704"`.');
  console.log('    4. When trial credits run out, run `dm subscription activate --yes` to unlock full monthly credits.');
  console.log();
}

const EMAIL_WAIT_MS = 10 * 60 * 1000;
const EMAIL_CHECK_MS = 3000;

/** Waits for the person to open the emailed link. Answers whether the key works then, or null when they never did. */
async function waitForEmailLink(apiKey: string): Promise<boolean | null> {
  const spinner = createSpinner('Waiting here until your email is confirmed...').start();
  const until = Date.now() + EMAIL_WAIT_MS;
  while (Date.now() < until) {
    const { valid, rejected, awaitingEmailConfirmation } = await verifyCredentials(apiKey);
    // Refused for another reason means the link was opened and this account still needs a plan.
    if (valid || (rejected && !awaitingEmailConfirmation)) {
      spinner.succeed(valid ? 'Email confirmed. Your key is on.' : 'Email confirmed.');
      return valid;
    }
    await new Promise((resolve) => setTimeout(resolve, EMAIL_CHECK_MS));
  }
  spinner.stop();
  return null;
}

export async function signup(options: {
  email?: string;
  firstName?: string;
  lastName?: string;
  phoneNumber?: string;
  env?: ApiEnvironment;
  browser?: boolean;
  login?: boolean;
  json?: boolean;
}): Promise<void> {
  if (options.env) {
    process.env.DM_ENV = options.env;
  }

  // With no email there is nothing to send: the browser signs the person up and hands the key back.
  if (!options.email) {
    if (options.json) {
      console.error(chalk.red('Error: --json needs an email address: dm signup <email> --login --json'));
      process.exit(1);
    }
    await login({ env: options.env, noBrowser: options.browser === false, signup: true });
    return;
  }

  const spinner = createSpinner('Creating account...').start();
  const data = await publicApiRequest<SignupResponse>('/signup', {
    method: 'POST',
    body: {
      email: options.email,
      ...(options.firstName && { first_name: options.firstName }),
      ...(options.lastName && { last_name: options.lastName }),
      ...(options.phoneNumber && { phone_number: options.phoneNumber }),
    },
  });
  spinner.stop();

  if (options.login) {
    writeConfig({
      apiKey: data.api_key,
      keyId: data.key_id,
      organizationId: data.organization.id,
      organizationName: data.organization.name,
      organizationSlug: data.organization.slug,
      ...(options.env && { apiEnvironment: options.env }),
    });
  }

  if (options.json) {
    if (options.login) {
      const { api_key: _credential, ...account } = data;
      printJson({
        ...account,
        api_key_saved: true,
        message: data.email_confirmation_required
          ? `Account created and credential saved locally. The key is off until you open the link we emailed to ${options.email}.`
          : 'Account created and credential saved locally.',
      });
    } else printJson(data);
    return;
  }

  printHeader('Account Created');
  console.log(`  ${chalk.cyan('Organization:')}  ${data.organization.name}`);
  console.log(`  ${chalk.cyan('Org ID:')}        ${data.organization.id}`);
  console.log(`  ${chalk.cyan('Key ID:')}        ${data.key_id}`);
  if (!options.login) console.log(`  ${chalk.cyan('API Key:')}       ${data.api_key}`);
  console.log();
  if (options.login) {
    console.log(chalk.green('Saved this API key for the CLI.'));
  } else {
    console.log(chalk.yellow('Store this API key securely. It is shown once.'));
    console.log(chalk.dim(`Run ${chalk.cyan('dm login --key <api-key>')} to store it locally.`));
  }
  // The API says whether the email went out and what to do when it did not.
  if (data.email_confirmation_required) console.log(chalk.yellow(data.message));
  // Someone at a terminal with free credits to use waits here for the emailed link. A script gets its answer straight away.
  if (data.email_confirmation_required && data.free_credits && options.login && process.stdout.isTTY) {
    const working = await waitForEmailLink(data.api_key);
    if (working) {
      await printWhatNext(data.api_key);
      return;
    }
    if (working === false) {
      console.log(chalk.dim(`This account needs a plan. Start the $1 for 3 days API trial (50 credits): ${chalk.cyan(buildCliTrialUrl('signup'))}`));
      return;
    }
  }
  console.log(
    data.free_credits
      ? chalk.green(
          `This account has ${data.free_credits.credits.toLocaleString('en-US')} free credits for property and company records. No card needed.`
        )
      : chalk.dim(`Start the $1 for 3 days API trial (50 credits): ${chalk.cyan(buildCliTrialUrl('signup'))}`)
  );
  console.log();
}

export async function plans(options: {
  type?: 'solo';
  env?: ApiEnvironment;
  json?: boolean;
}): Promise<void> {
  if (options.env) {
    process.env.DM_ENV = options.env;
  }

  const data = readConfig()?.apiKey
    ? await apiRequest<PlansResponse>('/account/plans')
    : await publicApiRequest<PlansResponse>('/plans', { query: { type: options.type } });

  if (options.json) {
    printJson(data);
    return;
  }

  printHeader('Free API Access & $1 Trial');
  console.log('  Counts, supported cost estimates, field discovery and account access cost no data credits.');
  console.log(`  Starter data credits: ${data.free_tier.enrichment_credit_cap}. Enrichment needs a plan, a trial or free credits. See yours with dm usage.`);
  if (data.trial_offer) {
    console.log(
      `  ${chalk.green('API Trial:')} ${data.trial_offer.summary} — ${chalk.cyan(data.trial_offer.trial_url)}`
    );
  }
  console.log();
  printHeader('Self-Serve Plans');
  printTable(
    data.plans.map((plan) => ({
      Plan: plan.name,
      Monthly: centsToDollars(plan.pricing.monthly_price_cents),
      Annual: centsToDollars(plan.pricing.annual_price_cents),
      Credits: plan.credits.enrichment_per_month.toLocaleString(),
      Seats: plan.seats.max ? `${plan.seats.min ?? 1}-${plan.seats.max}` : `${plan.seats.min ?? 1}+`,
      'Monthly Price ID': plan.stripe_price_ids.monthly,
      'Annual Price ID': plan.stripe_price_ids.annual,
    }))
  );
  console.log();
  for (const plan of data.plans) console.log(`  ${plan.name}: ${plan.features.join('; ')}`);
  console.log(chalk.dim('Start the $1 3-day trial: dm trial --open  (or dm checkout --price-id <monthly-id> --trial --yes)'));
  console.log(chalk.dim('Use a price ID with dm checkout to review the plan. Add --yes only after approval.'));
  console.log(chalk.dim('Scale and private offer plans are not available through self-serve checkout.'));
  console.log();
}

export async function checkout(options: {
  priceId: string;
  trial?: boolean;
  yes?: boolean;
  open?: boolean;
  quantity?: string;
  json?: boolean;
}): Promise<void> {
  const quantity = Number(options.quantity ?? '1');
  if (!/^\d+$/.test(options.quantity ?? '1') || !Number.isSafeInteger(quantity) || quantity < 1 || quantity > 100) {
    console.error(chalk.red('Error: --quantity must be a positive integer'));
    process.exit(1);
  }
  if (options.trial && quantity > 1) {
    console.error(chalk.red('Error: --trial is for 1 seat only. Remove --quantity or omit --trial for multi-seat plans.'));
    process.exit(1);
  }

  let catalog: PlansResponse;
  try {
    catalog = options.trial
      ? await apiRequest<PlansResponse>('/account/plans', { throwOnSubscriptionRequired: true })
      : await apiRequest<PlansResponse>('/account/plans');
  } catch (err) {
    if (options.trial && err instanceof SubscriptionRequiredError && err.reason !== 'payment_failed') {
      const fallbackUrl = err.trialUrl || buildCliTrialUrl('cli_checkout_trial_fallback');
      if (options.open) await open(fallbackUrl);
      if (options.json) {
        printJson({
          mode: 'browser_trial',
          trial_url: fallbackUrl,
          offer: '$1 for 3 days (50 data credits)',
          reason: 'api_key_requires_plan',
          next_step: `Open ${fallbackUrl} to start the $1 for 3 days trial in your browser. Your existing API key activates automatically right after checkout.`,
        });
        return;
      }
      printHeader('Start $1 Trial in Browser');
      console.log('  API keys on a free workspace cannot create a Stripe checkout directly.');
      console.log(`  Start the $1 for 3 days trial (50 credits) here: ${chalk.cyan(fallbackUrl)}`);
      console.log('  Your API key unlocks automatically as soon as checkout finishes.');
      console.log();
      return;
    }
    throw err;
  }
  const plan = catalog.plans.find(item => Object.values(item.stripe_price_ids).includes(options.priceId));
  if (!plan) {
    console.error(chalk.red('This price is not available for your workspace. Run dm plans again.'));
    process.exit(1);
  }
  const interval = plan.stripe_price_ids.monthly === options.priceId ? 'month' : 'year';
  if (options.trial && interval !== 'month') {
    console.error(chalk.red('Error: --trial is only available on monthly plans. Pass a monthly price ID from dm plans.'));
    process.exit(1);
  }
  const unitPrice = interval === 'month' ? plan.pricing.monthly_price_cents : plan.pricing.annual_price_cents;
  const quote = {
    plan: plan.name,
    currency: plan.pricing.currency,
    amount_cents: unitPrice * quantity,
    billing_interval: interval,
    quantity,
    ...(options.trial ? { trial: true, trial_price_cents: 100, trial_days: 3, trial_credits: 50 } : {}),
    features: plan.features,
    credits: plan.credits,
  };
  if (!options.yes) {
    const preview = {
      checkout_created: false,
      confirmation_required: true,
      quote,
      next_step: options.trial
        ? 'Review the $1 for 3 days trial (50 credits) and recurring monthly price with the customer. After explicit approval, rerun with --yes to create a Stripe checkout link.'
        : 'Review this recurring price with the customer. After explicit approval, rerun with --yes to create a Stripe checkout link. Payment is completed on Stripe.',
    };
    if (options.json) printJson(preview);
    else {
      printHeader(options.trial ? 'Review $1 Trial + Plan' : 'Review Plan');
      if (options.trial) {
        console.log('  Trial: $1.00 today for 3 days (50 data credits).');
      }
      console.log(`  ${plan.name}: ${quote.currency.toUpperCase()} ${(quote.amount_cents / 100).toFixed(2)} per ${interval}, ${quantity} seat(s).`);
      console.log(`  ${preview.next_step}`);
    }
    return;
  }
  const spinner = createSpinner('Creating checkout session...').start();
  const data = await apiRequest<CheckoutResponse>('/checkout', {
    method: 'POST',
    body: {
      price_id: options.priceId,
      quantity,
      ...(options.trial ? { trial: true } : {}),
    },
  });
  spinner.stop();

  if (options.json) {
    printJson(data);
    return;
  }

  printHeader(options.trial ? 'Trial Checkout Pending Payment ($1 for 3 Days)' : 'Checkout Pending Payment');
  console.log(`  ${chalk.cyan('Plan:')}       ${plan.name} (${quote.currency.toUpperCase()} ${(quote.amount_cents / 100).toFixed(2)}/${interval})`);
  console.log(`  ${chalk.cyan('URL:')}        ${data.checkout_url}`);
  console.log(`  ${chalk.cyan('Session ID:')} ${data.session_id}`);
  console.log(`  ${chalk.cyan('Expires:')}    ${new Date(data.expires_at).toLocaleString()}`);
  console.log('  Complete payment on Stripe (Apple Pay, Google Pay, Link, or card), then run dm account --json and dm usage before retrying paid work.');
  console.log();
}
