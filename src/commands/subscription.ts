/**
 * Subscription commands — status and early trial activation
 */

import chalk from 'chalk';
import open from 'open';

import { apiRequest, buildCliActivateUrl, formatDate } from '../lib/client.js';
import { printJson, printHeader, printKeyValue, createSpinner } from '../lib/output.js';

// ============================================================================
// Types
// ============================================================================

interface SubscriptionStatus {
  status: string;
  plan: {
    name: string;
    is_paid: boolean;
  };
  trial: {
    is_trialing: boolean;
    trial_end: string | null;
    enrichment_credits: number;
    activate_url?: string | null;
    activate_endpoint?: string | null;
  };
  billing_cycle: {
    start: string;
    end: string;
  };
  credits: {
    enrichment_cap: number;
    ai_cap: number;
  };
}

interface ActivateSubscriptionResponse {
  activated: true;
  subscription_id: string;
  status: string;
  plan_name: string;
  monthly_enrichment_credits: number | null;
  channel: string;
  message: string;
}

// ============================================================================
// Status
// ============================================================================

export async function subscriptionStatus(options: { json?: boolean }): Promise<void> {
  const spinner = createSpinner('Fetching subscription...').start();
  const data = await apiRequest<SubscriptionStatus>('/subscription');
  spinner.stop();

  if (options.json) {
    printJson(data);
    return;
  }

  printHeader('Subscription');

  const statusColor =
    data.status === 'active' ? chalk.green : data.status === 'trialing' ? chalk.yellow : chalk.red;

  printKeyValue({
    Status: statusColor(data.status),
    Plan: `${data.plan.name}${data.plan.is_paid ? '' : chalk.dim(' (free)')}`,
    Trialing: data.trial.is_trialing
      ? `Yes — ends ${data.trial.trial_end ? formatDate(data.trial.trial_end) : 'Unknown'}`
      : 'No',
    'Billing Cycle': `${formatDate(data.billing_cycle.start)} → ${formatDate(data.billing_cycle.end)}`,
    'Data Credit Cap': data.credits.enrichment_cap.toLocaleString(),
    'AI Cap': data.credits.ai_cap.toLocaleString(),
  });

  if (data.trial.is_trialing) {
    const activateUrl = data.trial.activate_url || buildCliActivateUrl('subscription_status');
    console.log();
    console.log(chalk.dim(`  Trial data credits: ${data.trial.enrichment_credits}`));
    console.log(
      chalk.dim(
        `  Need full monthly credits now? Run ${chalk.cyan('dm subscription activate --yes')} or open:`
      )
    );
    console.log(`  ${chalk.cyan(activateUrl)}`);
  }

  console.log();
}

// ============================================================================
// Activate full subscription early from trial
// ============================================================================

export async function subscriptionActivate(options: {
  yes?: boolean;
  open?: boolean;
  priceId?: string;
  json?: boolean;
}): Promise<void> {
  const activateUrl = buildCliActivateUrl('cli_activate_cmd');

  if (options.open) {
    if (options.json) {
      printJson({ opened: true, activate_url: activateUrl });
    } else {
      console.log(`Opening ${chalk.cyan(activateUrl)}...`);
    }
    await open(activateUrl);
    return;
  }

  if (!options.yes) {
    const status = await apiRequest<SubscriptionStatus>('/subscription');
    const url = status.trial.activate_url || activateUrl;
    const preview = {
      activated: false,
      confirmation_required: true,
      is_trialing: status.trial.is_trialing,
      plan: status.plan.name,
      activate_url: url,
      next_step: status.trial.is_trialing
        ? 'Confirm with the user before charging their saved payment method. Rerun `dm subscription activate --yes` to end the trial immediately and unlock full monthly credits, or open activate_url in the browser.'
        : 'This workspace does not have an active trial to activate.',
    };
    if (options.json) {
      printJson(preview);
      return;
    }
    printHeader('Activate Full Subscription');
    if (!status.trial.is_trialing) {
      console.log(`  Status: ${status.status} (${status.plan.name})`);
      console.log('  No active trial found to activate.');
      console.log();
      return;
    }
    console.log(`  Plan:   ${status.plan.name} (currently trialing)`);
    console.log(`  Web:    ${chalk.cyan(url)}`);
    console.log();
    console.log(
      `  Rerun ${chalk.cyan('dm subscription activate --yes')} to charge your saved payment method now and unlock full monthly credits immediately.`
    );
    console.log(
      `  Or run ${chalk.cyan('dm subscription activate --open')} to review and activate in your browser.`
    );
    console.log();
    return;
  }

  const spinner = createSpinner('Activating full subscription...').start();
  const data = await apiRequest<ActivateSubscriptionResponse>('/subscription/activate', {
    method: 'POST',
    body: {
      source: 'cli',
      ...(options.priceId ? { price_id: options.priceId } : {}),
    },
  });
  spinner.stop();

  if (options.json) {
    printJson(data);
    return;
  }

  printHeader('Subscription Active');
  console.log(chalk.green(`  ${data.message}`));
  console.log(`  ${chalk.cyan('Subscription ID:')} ${data.subscription_id}`);
  console.log(`  ${chalk.cyan('Status:')}          ${data.status}`);
  console.log();
}
