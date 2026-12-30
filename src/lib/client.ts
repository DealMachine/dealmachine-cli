/**
 * Shared API client for authenticated CLI commands
 */

import { usagePurposeFor } from './usagePurpose.js';
import chalk from 'chalk';
import { loginCommand, notSignedInMessage, readConfig, type ApiEnvironment } from './config.js';
import { CLI_USER_AGENT } from '../version.js';

const API_URLS: Record<ApiEnvironment, string> = {
  local: 'http://localhost:3001/v1',
  staging: 'https://api-staging.v2.dealmachine.com/v1',
  production: 'https://api.v2.dealmachine.com/v1',
} as const;

const APP_URLS: Record<ApiEnvironment, string> = {
  local: 'http://localhost:3000',
  staging: 'https://staging.dealmachine.com',
  production: 'https://dealmachine.com',
} as const;

export function getAppBaseUrl(): string {
  const override = process.env.DM_APP_URL || process.env.DEALMACHINE_APP_URL;
  if (override) {
    return override.replace(/\/$/, '');
  }
  const envVar = (process.env.DM_ENV || process.env.DEALMACHINE_ENVIRONMENT) as ApiEnvironment | undefined;
  if (envVar && APP_URLS[envVar]) {
    return APP_URLS[envVar];
  }
  const config = readConfig();
  if (config?.apiEnvironment && APP_URLS[config.apiEnvironment]) {
    return APP_URLS[config.apiEnvironment];
  }
  return APP_URLS.production;
}

export function buildCliTrialUrl(content?: string): string {
  const params = new URLSearchParams({
    journey: 'api-trial',
    utm_source: 'dealmachine_developer',
    utm_medium: 'cli',
    utm_campaign: 'api-trial',
  });
  if (content) params.set('utm_content', content);
  return `${getAppBaseUrl()}/comeback?${params.toString()}`;
}

export function buildCliActivateUrl(content?: string): string {
  const params = new URLSearchParams({
    utm_source: 'dealmachine_developer',
    utm_medium: 'cli',
    utm_campaign: 'api-trial-activate',
  });
  if (content) params.set('utm_content', content);
  return `${getAppBaseUrl()}/trial/activate?${params.toString()}`;
}

export class SubscriptionRequiredError extends Error {
  constructor(
    message: string,
    public readonly reason?: string,
    public readonly trialUrl?: string,
    public readonly fixPaymentUrl?: string
  ) {
    super(message);
    this.name = 'SubscriptionRequiredError';
  }
}

const CREDIT_BALANCE_HINT = '  Check your data credit balance with dm usage before retrying.';

/** Thrown instead of exiting when a caller asked to keep going after a 402 refusal. */
export class PaymentRequiredError extends Error {
  readonly status = 402;
  constructor(
    message: string,
    readonly code?: string
  ) {
    super(message);
    this.name = 'PaymentRequiredError';
  }
}

export interface ApiError {
  error?: {
    code?: string;
    message?: string;
    details?: Record<string, unknown>;
  };
}

export function getApiBaseUrl(): string {
  const apiUrlOverride = process.env.DM_API_URL || process.env.DEALMACHINE_API_URL;
  if (apiUrlOverride) {
    return apiUrlOverride;
  }

  const envVar = (process.env.DM_ENV || process.env.DEALMACHINE_ENVIRONMENT) as ApiEnvironment | undefined;
  if (envVar && API_URLS[envVar]) {
    return API_URLS[envVar];
  }

  const config = readConfig();
  if (config?.apiEnvironment && API_URLS[config.apiEnvironment]) {
    return API_URLS[config.apiEnvironment];
  }

  return API_URLS.production;
}

export function getApiKey(): string {
  const config = readConfig();
  if (!config?.apiKey) {
    console.error(chalk.red(notSignedInMessage()));
    console.error(
      chalk.dim(
        `New here? Run \`dm signup\` to make an account in your browser. No card needed.`
      )
    );
    process.exit(1);
  }
  return config.apiKey;
}

/** A Command's own words for a refusal, in place of the API's message and the usual hint. */
export interface ApiErrorDescription {
  message: string;
  hints?: string[];
}

export async function apiRequest<T>(
  path: string,
  options: {
    method?: 'GET' | 'POST' | 'PUT' | 'DELETE' | 'PATCH';
    body?: Record<string, unknown>;
    query?: Record<string, string | number | boolean | undefined>;
    /**
     * When true, throw `SubscriptionRequiredError` instead of exiting so callers
     * (such as `dm trial --checkout` on a free API key) can fall back to the browser URL.
     */
    throwOnSubscriptionRequired?: boolean;
    /**
     * When true, a 402 refusal prints its usual message and hints, then throws
     * `PaymentRequiredError` instead of exiting, so a batch loop can keep the results it
     * already has.
     */
    throwOnPaymentRequired?: boolean;
    /**
     * Lets a Command say what a refusal means when the API's own words would mislead. Return
     * nothing to keep the usual message and hints.
     */
    describeError?: (status: number, error: ApiError) => ApiErrorDescription | undefined;
    /** When true, a good answer comes back as it is, for a file such as an image. */
    asResponse?: boolean;
  } = {}
): Promise<T> {
  const { method = 'GET' } = options;
  const usage = usagePurposeFor(method, path);
  const body = options.body && { ...usage, ...options.body };
  const query = method === 'GET' ? { ...usage, ...options.query } : options.query;
  const apiUrl = getApiBaseUrl();
  const apiKey = getApiKey();

  let url = `${apiUrl}${path}`;
  if (query) {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined) {
        params.set(key, String(value));
      }
    }
    const queryString = params.toString();
    if (queryString) {
      url += `?${queryString}`;
    }
  }

  const response = await fetch(url, {
    method,
    headers: {
      'Authorization': `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      'User-Agent': CLI_USER_AGENT,
      // Names the CLI as the source on prospects and the activity feed.
      'X-DealMachine-Source': 'cli',
      'X-DealMachine-Channel': 'cli',
    },
    ...(body && { body: JSON.stringify(body) }),
  });

  if (!response.ok) {
    const error = (await response.json().catch(() => ({}))) as ApiError;
    const described = options.describeError?.(response.status, error);
    if (described) {
      console.error(chalk.red(`Error: ${described.message}`));
      console.error(chalk.dim(`  ${method} ${path} -> ${response.status}`));
      for (const hint of described.hints ?? []) console.error(chalk.dim(`  ${hint}`));
      process.exit(1);
    }
    const message = error.error?.message || `Request failed with status ${response.status}`;
    if (options.throwOnSubscriptionRequired && error.error?.code === 'subscription_required') {
      const details = error.error?.details as
        | { reason?: string; fix_payment_url?: string; upgrade?: { trial_url?: string } }
        | undefined;
      throw new SubscriptionRequiredError(
        message,
        details?.reason,
        details?.upgrade?.trial_url,
        details?.fix_payment_url
      );
    }
    const code = error.error?.code ? ` [${error.error.code}]` : '';
    console.error(chalk.red(`Error: ${message}${code}`));
    console.error(chalk.dim(`  ${method} ${path} -> ${response.status}`));
    // Validation errors name each rejected field in details.issues; show them so
    // "Validation failed" says what to change (for example an unsupported --status).
    const issues = (error.error?.details as { issues?: unknown } | undefined)?.issues;
    if (Array.isArray(issues)) {
      for (const issue of issues as Array<{ path?: unknown; message?: unknown }>) {
        if (typeof issue?.message !== 'string') continue;
        const field = typeof issue.path === 'string' && issue.path ? `${issue.path}: ` : '';
        console.error(chalk.yellow(`  ${field}${issue.message}`));
      }
    }
    if (response.status === 401) {
      console.error(chalk.dim(`  Run \`dm logout && ${loginCommand()}\` to sign in again.`));
    } else if (error.error?.code === 'subscription_required') {
      const details = error.error?.details as
        | { reason?: string; fix_payment_url?: string; upgrade?: { trial_url?: string } }
        | undefined;
      if (details?.reason === 'payment_failed') {
        if (details.fix_payment_url) {
          console.error(chalk.cyan(`  Fix the failed payment: ${details.fix_payment_url}`));
        }
      } else {
        const trialUrl = details?.upgrade?.trial_url || buildCliTrialUrl('subscription_required');
        console.error(chalk.cyan(`  Start a $1 3-day API trial (50 credits): ${trialUrl}`));
        console.error(chalk.dim('  Or run `dm trial --open` to open the trial checkout in your browser.'));
        console.error(chalk.dim('  Run `dm plans` to compare monthly and annual options.'));
      }
    } else if (error.error?.code === 'usage_purpose_required') {
      console.error(
        chalk.dim('  Add --usage-purpose "<what the records are for>" --usage-industry <id>, or set DM_USAGE_PURPOSE and DM_USAGE_INDUSTRY.')
      );
      console.error(chalk.dim('  Run `dm usage industries` to see the industries.'));
    } else if (error.error?.code === 'people_plan_required') {
      console.error(chalk.dim('  Free credits pay for property and company records only.'));
      console.error(chalk.dim('  Run `dm plans` to see plans that include people, phones and emails.'));
    } else if (response.status === 402 && error.error?.code === 'prospect_limit_reached') {
      const details = error.error?.details as
        | { limit?: number; used?: number; remaining?: number }
        | undefined;
      if (details?.limit != null) {
        console.error(
          chalk.dim(
            `  Prospects: ${(details.used ?? 0).toLocaleString()} of ${details.limit.toLocaleString()} used.`
          )
        );
      }
      console.error(
        chalk.dim('  Add capacity in Billing settings or remove prospects, then retry.')
      );
    } else if (response.status === 402) {
      const details = (error.error?.details ?? {}) as Record<string, unknown>;
      const isPaymentFailed =
        error.error?.code === 'payment_failed' || details.code === 'PAYMENT_FAILED';
      const isMailWallet = 'required_cents' in details || 'shortfall_cents' in details;
      const trialActivation = details.trial_activation as
        | { is_trialing?: boolean; activate_url?: string }
        | undefined;
      if (isPaymentFailed) {
        console.error(chalk.yellow('  Your saved payment method was declined. Update your card in Billing and try again:'));
        if (typeof details.billing_url === 'string') {
          console.error(chalk.cyan(`    Billing:  ${details.billing_url}`));
        }
        if (typeof details.activate_url === 'string') {
          console.error(chalk.cyan(`    Activate: ${details.activate_url}`));
        }
      } else if (details.free_credits_used_up === true) {
        console.error(chalk.cyan('  You have used your free credits. They do not renew.'));
        console.error(chalk.dim('  Run `dm plans` to keep going with a plan.'));
      } else if (isMailWallet) {
        console.error(chalk.dim('  Add funds to your mail wallet in Billing settings before launching this mail campaign.'));
      } else if (trialActivation?.is_trialing) {
        const activateUrl = trialActivation.activate_url || buildCliActivateUrl('credits_exhausted');
        console.error(chalk.cyan('  Trial credits exhausted! Activate your full subscription immediately:'));
        console.error(chalk.cyan(`    Web: ${activateUrl}`));
        console.error(chalk.dim('    CLI: dm subscription activate --yes'));
      } else if (
        error.error?.code === 'export_limit_exceeded' &&
        typeof details.required_credits === 'number'
      ) {
        const remaining =
          typeof details.remaining_credits === 'number'
            ? `, ${details.remaining_credits.toLocaleString()} remaining`
            : '';
        const why = typeof details.reason === 'string' ? ` (${details.reason})` : '';
        console.error(
          chalk.yellow(
            `  Needs ${details.required_credits.toLocaleString()} data credits${remaining}${why}.`
          )
        );
        console.error(chalk.dim(CREDIT_BALANCE_HINT));
      } else if (error.error?.code === 'export_limit_reached') {
        console.error(chalk.dim(CREDIT_BALANCE_HINT));
      } else if (error.error?.code === 'api_key_daily_credit_limit') {
        console.error(
          chalk.yellow("  This API key's daily data credit limit was reached. It resets at midnight UTC.")
        );
        if (typeof details.daily_credit_limit === 'number') {
          console.error(chalk.dim(`  Daily limit: ${details.daily_credit_limit.toLocaleString()}`));
        }
        if (typeof details.daily_credits_remaining === 'number') {
          console.error(chalk.dim(`  Left today: ${details.daily_credits_remaining.toLocaleString()}`));
        }
      } else {
        console.error(chalk.dim('  Your plan does not cover this request. Check Billing settings.'));
      }
    } else if (response.status === 422) {
      console.error(chalk.dim('  Check your request body. Use --body or -f with valid JSON.'));
    } else if (response.status === 404) {
      console.error(chalk.dim('  Resource not found. Verify the ID is correct.'));
    } else if (response.status === 429) {
      console.error(chalk.dim('  Rate limited. Wait a moment and retry.'));
    }
    if (options.throwOnPaymentRequired && response.status === 402) {
      throw new PaymentRequiredError(message, error.error?.code);
    }
    process.exit(1);
  }

  if (options.asResponse) return response as T;
  return response.json() as Promise<T>;
}

export function formatDate(dateString: string): string {
  return new Date(dateString).toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}
