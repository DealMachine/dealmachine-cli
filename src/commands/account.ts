/**
 * Account command - Show account details
 */

import chalk from 'chalk';
import { apiRequest, formatDate } from '../lib/client.js';
import { printJson } from '../lib/output.js';

interface AccountResponse {
  data: {
    organization: {
      id: number;
      name: string;
      createdAt: string;
    };
    user: {
      id: number | null;
      authType: 'api_key' | 'oauth';
    };
    features?: Record<string, boolean | undefined>;
  };
}

export async function account(options: { json?: boolean } = {}): Promise<void> {
  const response = await apiRequest<AccountResponse>('/account');
  if (options.json) {
    printJson(response);
    return;
  }
  const { data } = response;

  console.log();
  console.log(chalk.bold('Account'));
  console.log(chalk.dim('─'.repeat(40)));
  console.log(`${chalk.cyan('Organization:')}  ${data.organization.name}`);
  console.log(`${chalk.cyan('Org ID:')}        ${data.organization.id}`);
  console.log(`${chalk.cyan('Created:')}       ${formatDate(data.organization.createdAt)}`);
  console.log(`${chalk.cyan('Auth Type:')}     ${data.user.authType}`);
  // Said only when the API answers it, so an older API never reads as a refusal.
  if (typeof data.features?.custom_query === 'boolean') {
    console.log(`${chalk.cyan('Custom Query:')}  ${data.features.custom_query ? 'yes' : 'no'}`);
  }
  if (typeof data.features?.companies === 'boolean') {
    console.log(`${chalk.cyan('Companies:')}     ${data.features.companies ? 'yes' : 'no'}`);
  }
  console.log();
}
