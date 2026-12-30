/**
 * Usage command — Show credit usage for current billing cycle
 */

import chalk from 'chalk';
import { apiRequest } from '../lib/client.js';
import { printHeader, printJson } from '../lib/output.js';

interface UsageResponse {
  /** Whether records must come with a reason, and the industries to pick from. */
  usage_purpose?: { required: boolean; industries: Array<{ id: string; name: string }> };
  plan: {
    name: string;
    is_paid: boolean;
    /** One-time credits from signing up. They have no billing cycle. */
    free_credits?: { credits: number; remaining: number };
  };
  billing_cycle: {
    start: string;
    end: string;
  };
  credits: {
    included: number;
    total_cap?: number;
    total_available?: number;
    monthly_remaining?: number;
    additional_remaining?: number;
    used: number;
    remaining: number;
    overage: number;
    breakdown: {
      properties: number;
      people: number;
      companies: number;
    };
  };
}

export async function usage(options: { json?: boolean }): Promise<void> {
  const data = await apiRequest<UsageResponse>('/usage');

  if (options.json) {
    printJson(data);
    return;
  }

  printHeader('Credit Usage');

  const totalCap = data.credits.total_cap ?? data.credits.included;
  const remaining = data.credits.total_available ?? data.credits.remaining;
  const pct = totalCap > 0 ? Math.round((data.credits.used / totalCap) * 100) : 0;

  console.log(
    `  ${chalk.cyan('Plan:')}         ${data.plan.name}${data.plan.is_paid ? '' : chalk.dim(' (free)')}`
  );
  console.log(
    data.plan.free_credits
      ? `  ${chalk.cyan('Covers:')}       property and company records. One time, they do not renew`
      : `  ${chalk.cyan('Cycle:')}        ${fmtDate(data.billing_cycle.start)} to ${fmtDate(data.billing_cycle.end)}`
  );
  console.log();
  console.log(
    `  ${chalk.cyan('Credits:')}      ${data.credits.used.toLocaleString()} / ${totalCap.toLocaleString()} (${pct}%)`
  );
  console.log(`  ${chalk.cyan('Remaining:')}    ${remaining.toLocaleString()}`);
  if (data.credits.additional_remaining && data.credits.additional_remaining > 0) {
    console.log(
      `  ${chalk.cyan('Monthly left:')} ${data.credits.monthly_remaining?.toLocaleString() ?? '0'}`
    );
    console.log(
      `  ${chalk.cyan('Extra left:')}   ${data.credits.additional_remaining.toLocaleString()}`
    );
  }
  if (data.credits.overage > 0) {
    console.log(`  ${chalk.yellow('Overage:')}      ${data.credits.overage.toLocaleString()}`);
  }
  console.log();
  console.log(chalk.dim('  Breakdown:'));
  console.log(`    Properties: ${data.credits.breakdown.properties.toLocaleString()}`);
  console.log(`    People:     ${data.credits.breakdown.people.toLocaleString()}`);
  if (data.credits.breakdown.companies > 0) {
    console.log(`    Companies:  ${data.credits.breakdown.companies.toLocaleString()}`);
  }
  console.log();
}

function fmtDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

/** The options for --usage-industry, which come with the usage answer. */
export async function usageIndustries(options: { json?: boolean }): Promise<void> {
  const { usage_purpose: asked } = await apiRequest<UsageResponse>('/usage');
  if (options.json) {
    printJson(asked ?? { required: false, industries: [] });
    return;
  }
  if (!asked) {
    console.log('DealMachine is not asking what records are for right now.');
    return;
  }
  printHeader('Usage industries');
  for (const { id, name } of asked.industries) console.log(`  ${id.padEnd(26)}${name}`);
}
