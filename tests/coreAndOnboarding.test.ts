import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { mockApiRequest, mockReadConfig, mockWriteConfig, MockSubscriptionRequiredError } = vi.hoisted(() => {
  class MockSubscriptionRequiredError extends Error {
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
  return {
    mockApiRequest: vi.fn(),
    mockReadConfig: vi.fn(),
    mockWriteConfig: vi.fn(),
    MockSubscriptionRequiredError,
  };
});

vi.mock('../src/lib/client.js', () => ({
  apiRequest: mockApiRequest,
  SubscriptionRequiredError: MockSubscriptionRequiredError,
  buildCliTrialUrl: (content?: string) =>
    `https://app.example.test/comeback?journey=api-trial&utm_source=dealmachine_developer&utm_medium=cli&utm_campaign=api-trial${content ? `&utm_content=${content}` : ''}`,
  buildCliActivateUrl: (content?: string) =>
    `https://app.example.test/trial/activate?utm_source=dealmachine_developer&utm_medium=cli&utm_campaign=api-trial-activate${content ? `&utm_content=${content}` : ''}`,
  formatDate: () => 'Sep 8, 2026',
  getApiBaseUrl: () => 'https://api.example.test/v1',
}));
vi.mock('../src/lib/config.js', () => ({ readConfig: mockReadConfig, writeConfig: mockWriteConfig }));

import { account } from '../src/commands/account.js';
import { agentsGuide, agentsInstallClaudeCode, agentsPermissions, agentsPlaybook, agentsSkill } from '../src/commands/agents.js';
import { checkout, plans, signup, trial } from '../src/commands/onboarding.js';
import { subscriptionActivate } from '../src/commands/subscription.js';
import { printJson, printTable, truncate } from '../src/lib/output.js';

const temporaryDirectories: string[] = [];

beforeEach(() => {
  vi.clearAllMocks();
  mockReadConfig.mockReturnValue({ apiKey: 'fixture' });
});

afterEach(() => {
  process.exitCode = undefined;
  delete process.env.CLAUDE_CONFIG_DIR;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  for (const dir of temporaryDirectories.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

describe('CLI entrypoint and output helpers', () => {
  it('imports the public program safely when the caller entry file is missing', () => {
    const entry = new URL('../src/index.ts', import.meta.url).href;
    const missingCaller = fileURLToPath(new URL('./missing-caller.mjs', import.meta.url));
    const output = execFileSync(
      process.execPath,
      ['--import', 'tsx', '--input-type=module', '--eval', `process.argv[1] = ${JSON.stringify(missingCaller)}; const { program } = await import(${JSON.stringify(entry)}); console.log(program.name());`],
      { encoding: 'utf8', timeout: 20_000 }
    );
    expect(output.trim()).toBe('dm');
  });

  it('truncates strings, prints formatted JSON, and auto-detects table columns', () => {
    expect(truncate('hello', 10)).toBe('hello');
    expect(truncate('hello', 5)).toBe('hello');
    expect(truncate('hello world', 6)).toBe('hello…');

    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    printJson({ a: 1, b: 'two' });
    expect(log).toHaveBeenLastCalledWith(JSON.stringify({ a: 1, b: 'two' }, null, 2));

    log.mockClear();
    printTable([]);
    expect(log).toHaveBeenCalledWith(expect.stringContaining('no results'));

    log.mockClear();
    printTable([{ x: 1, y: 2 }]);
    const tableOutput = log.mock.calls.map((c) => String(c[0])).join('\n');
    expect(tableOutput).toContain('x');
    expect(tableOutput).toContain('y');
  });
});

describe('account and self-serve onboarding commands', () => {
  const catalog = {
    plans: [{
      id: 'basic', name: 'Basic', pricing: { currency: 'usd', monthly_price_cents: 9900, annual_price_cents: 99000 },
      stripe_price_ids: { monthly: 'price_month', annual: 'price_year' }, features: ['Property and people enrichment'],
      credits: { enrichment_per_month: 1000 }, seats: { min: 1, max: 10 },
    }],
    free_tier: { enrichment_credit_cap: 0, ai_credit_cap: 1000000, api_access: true },
  };

  it('renders human account summary without data_engine and exposes full envelope with --json', async () => {
    const response = { data: { data_engine: 'legacy', organization: { id: 42, name: 'QA', createdAt: '2026-09-08' }, user: { id: 7, authType: 'api_key' } } };
    mockApiRequest.mockResolvedValue(response);
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});

    await account();
    const human = log.mock.calls.flat().join('\n');
    expect(human).toContain('Organization:');
    expect(human).not.toContain('data_engine');
    expect(mockApiRequest).toHaveBeenCalledWith('/account');

    log.mockClear();
    await account({ json: true });
    expect(log).toHaveBeenCalledTimes(1);
    expect(JSON.parse(String(log.mock.calls[0][0]))).toEqual(response);
  });

  it('stores a new signup credential without exposing the secret in text or JSON output', async () => {
    const secret = 'dm_sk_test_signup_fixture';
    for (const json of [true, false]) {
      mockWriteConfig.mockClear();
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({
        api_key: secret, key_id: 'key_fixture', organization: { id: 42, name: 'Fixture', slug: 'fixture' }, message: 'Created',
      }, { status: 201 })));
      const log = vi.spyOn(console, 'log').mockImplementation(() => {});
      await signup({ email: 'fixture@example.test', login: true, json });
      expect(mockWriteConfig).toHaveBeenCalledWith(expect.objectContaining({ apiKey: secret, organizationId: 42 }));
      expect(JSON.stringify(log.mock.calls)).not.toContain(secret);
      if (json) expect(JSON.parse(String(log.mock.calls[0][0]))).toMatchObject({ api_key_saved: true, key_id: 'key_fixture' });
      log.mockRestore();
    }
  });

  it('waits at a terminal for the emailed link, then says which free credits the account has (APP-32112)', async () => {
    const answer = (body: unknown, status = 200) => Response.json(body, { status });
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(answer({
        api_key: 'dm_sk_test_wait', key_id: 'key_wait', organization: { id: 42, name: 'Fixture', slug: 'fixture' },
        email_confirmation_required: true, free_credits: { credits: 1000 }, message: 'Created',
      }, 201))
      .mockResolvedValueOnce(answer({ error: { code: 'email_confirmation_required' } }, 403))
      .mockImplementation(async () => answer({ data: {
        organization: { id: 42, name: 'Fixture' }, plan: { free_credits: { credits: 1000, remaining: 1000 } },
      } }));
    vi.stubGlobal('fetch', fetchMock);
    const terminal = process.stdout.isTTY;
    process.stdout.isTTY = true;
    vi.useFakeTimers({ toFake: ['setTimeout'] });
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    try {
      const done = signup({ email: 'fixture@example.test', login: true });
      await vi.advanceTimersByTimeAsync(3000);
      await done;
    } finally {
      vi.useRealTimers();
      process.stdout.isTTY = terminal;
    }
    const output = log.mock.calls.flat().join('\n');
    expect(output).toContain('1,000 free credits for property and company records');
    expect(output).toContain('dm enrich address');
    expect(output).not.toContain('trial');
    expect(output).not.toContain('dm_sk_test_wait');
  });

  it('never waits for the emailed link when there are no free credits, and stops when the link was opened and a plan is needed (APP-32112)', async () => {
    const answer = (body: unknown, status = 200) => Response.json(body, { status });
    const account = {
      api_key: 'dm_sk_test_wait', key_id: 'key_wait', organization: { id: 42, name: 'Fixture', slug: 'fixture' },
      email_confirmation_required: true, message: 'It is off until you open the link we emailed to fixture@example.test.',
    };
    const terminal = process.stdout.isTTY;
    process.stdout.isTTY = true;
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    try {
      for (const [body, calls] of [[account, 1], [{ ...account, free_credits: { credits: 1000 } }, 2]] as const) {
        log.mockClear();
        const fetchMock = vi.fn()
          .mockResolvedValueOnce(answer(body, 201))
          .mockImplementation(async () => answer({ error: { code: 'subscription_required' } }, 403));
        vi.stubGlobal('fetch', fetchMock);
        await signup({ email: 'fixture@example.test', login: true });
        expect(fetchMock).toHaveBeenCalledTimes(calls);
        const output = log.mock.calls.flat().join('\n');
        expect(output).toContain('open the link we emailed');
        expect(output).toContain('$1 for 3 days');
      }
    } finally {
      process.stdout.isTTY = terminal;
    }
  });

  it('lists plans, previews checkout without creating it until --yes, and preserves payment-pending output', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    mockApiRequest.mockResolvedValue(catalog);

    await plans({ json: true });
    expect(mockApiRequest).toHaveBeenCalledWith('/account/plans');
    expect(JSON.parse(String(log.mock.calls[0][0]))).toEqual(catalog);

    mockApiRequest.mockClear(); log.mockClear();
    await checkout({ priceId: 'price_year', quantity: '2', json: true });
    expect(JSON.parse(String(log.mock.calls[0][0]))).toMatchObject({
      checkout_created: false, confirmation_required: true,
      quote: { amount_cents: 198000, currency: 'usd', billing_interval: 'year', quantity: 2 },
    });
    expect(mockApiRequest.mock.calls).toEqual([['/account/plans']]);

    const pending = { checkout_url: 'https://checkout.stripe.com/c/pay/fixture', payment_status: 'pending' };
    mockApiRequest.mockReset().mockResolvedValueOnce(catalog).mockResolvedValueOnce(pending);
    log.mockClear();
    await checkout({ priceId: 'price_month', yes: true, json: true });
    expect(mockApiRequest.mock.calls).toEqual([
      ['/account/plans'],
      ['/checkout', { method: 'POST', body: { price_id: 'price_month', quantity: 1 } }],
    ]);
    expect(JSON.parse(String(log.mock.calls[0][0]))).toEqual(pending);
  });

  it('outputs the attributed $1 trial guide and supports --trial checkout and early subscription activation', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});

    await trial({ json: true });
    expect(JSON.parse(String(log.mock.calls[0][0]))).toMatchObject({
      price_usd: 1,
      days: 3,
      credits: 50,
      trial_url: expect.stringContaining('journey=api-trial'),
    });

    const pendingTrial = { checkout_url: 'https://checkout.stripe.com/c/pay/trial', trial: true, payment_status: 'pending' };
    mockApiRequest.mockReset().mockResolvedValueOnce(catalog).mockResolvedValueOnce(pendingTrial);
    log.mockClear();
    await checkout({ priceId: 'price_month', trial: true, yes: true, json: true });
    expect(mockApiRequest.mock.calls).toEqual([
      ['/account/plans', { throwOnSubscriptionRequired: true }],
      ['/checkout', { method: 'POST', body: { price_id: 'price_month', quantity: 1, trial: true } }],
    ]);
    expect(JSON.parse(String(log.mock.calls[0][0]))).toEqual(pendingTrial);

    mockApiRequest.mockReset()
      .mockResolvedValueOnce({
        status: 'trialing',
        plan: { name: 'Basic', is_paid: true },
        trial: { is_trialing: true, trial_end: '2026-09-11', enrichment_credits: 50, activate_url: 'https://app.example.test/trial/activate?utm_medium=cli' },
        billing_cycle: { start: '2026-09-08', end: '2026-09-11' },
        credits: { enrichment_cap: 50, ai_cap: 1000000 },
      })
      .mockResolvedValueOnce(catalog);
    log.mockClear();
    await subscriptionActivate({ json: true, priceId: 'price_year' });
    expect(JSON.parse(String(log.mock.calls[0][0]))).toMatchObject({
      activated: false,
      confirmation_required: true,
      price_id: 'price_year',
      amount_cents: 99000,
      billing_interval: 'year',
      rerun_command: 'dm subscription activate --yes --price-id price_year',
      activate_url: 'https://app.example.test/trial/activate?utm_medium=cli',
    });

    const activated = {
      activated: true,
      subscription_id: 'sub_123',
      status: 'active',
      plan_name: 'Basic',
      monthly_enrichment_credits: 1000,
      channel: 'cli',
      message: 'Activated',
    };
    mockApiRequest.mockReset().mockResolvedValueOnce(activated);
    log.mockClear();
    await subscriptionActivate({ yes: true, json: true });
    expect(mockApiRequest).toHaveBeenCalledWith('/subscription/activate', {
      method: 'POST',
      body: {},
    });
    expect(JSON.parse(String(log.mock.calls[0][0]))).toEqual(activated);
  });

  it('falls back cleanly to browser trial URL on free API keys and refuses --trial with --quantity > 1', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    mockApiRequest.mockRejectedValueOnce(
      new MockSubscriptionRequiredError(
        'Subscription required',
        'no_plan',
        'https://app.example.test/comeback?journey=api-trial&utm_medium=cli'
      )
    );
    await trial({ checkout: true, json: true });
    expect(JSON.parse(String(log.mock.calls[0][0]))).toMatchObject({
      mode: 'browser_trial',
      trial_url: 'https://app.example.test/comeback?journey=api-trial&utm_medium=cli',
      reason: 'api_key_requires_plan',
    });

    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    const exit = vi.spyOn(process, 'exit').mockImplementation((() => {
      throw new Error('EXIT_1');
    }) as never);
    await expect(checkout({ priceId: 'price_month', trial: true, quantity: '2' })).rejects.toThrow('EXIT_1');
    expect(err.mock.calls.flat().join('\n')).toContain('1 seat only');
    expect(exit).toHaveBeenCalledWith(1);
  });
});

describe('agent bootstrap, Playbook, and permission allowlist commands', () => {
  it('outputs public agent guidance and Playbook without private V2 references or wildcard permissions', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    await agentsGuide({});
    const guideText = log.mock.calls.flat().join('\n');
    expect(guideText).toContain('dm agents playbook');
    expect(guideText).toContain('Credit-Safe Workflow');
    expect(guideText).toContain('A specific person by name uses `dm enrich name`');
    expect(guideText).toContain('uses `dm people search` with `person_given_name` and `person_surname`');
    expect(guideText).not.toMatch(/V2|dm query|include-companies/);

    log.mockClear();
    await agentsGuide({ json: true });
    const guideJson = JSON.parse(String(log.mock.calls[0][0]));
    expect(guideJson).toMatchObject({ type: 'agent_guide', recommended_first_command: 'dm agents playbook' });
    expect(guideJson.content).toContain('DealMachine CLI Agent Guide');

    log.mockClear();
    await agentsPlaybook({ json: true });
    const playbookJson = JSON.parse(String(log.mock.calls[0][0]));
    expect(playbookJson).toMatchObject({ name: 'DealMachine Playbook', type: 'playbook' });
    expect(playbookJson.content).toContain('DealMachine Playbook: Natural Language Property Intelligence');
    expect(playbookJson.content).toContain('A specific name always uses person enrichment, not People Search, unless');
    // WORK-31709: People Search does filter by name, so nothing the CLI teaches may say it cannot.
    expect(playbookJson.content).toContain('use `person_given_name` and `person_surname`. Send names in capital letters');
    for (const text of [guideText, playbookJson.content]) {
      expect(text).not.toMatch(/no name filter|not have a name filter/i);
    }
    expect(playbookJson.content).toContain('allowed-tools:');
    expect(playbookJson.content).not.toContain('Bash(dm *)');
    log.mockClear();
    await agentsSkill('custom-query', { json: true });
    const customQueryJson = JSON.parse(String(log.mock.calls[0][0]));
    expect(customQueryJson).toMatchObject({
      name: 'DealMachine Custom Query Skill',
      skill: 'custom-query',
      type: 'skill',
    });
    expect(customQueryJson.content).toContain('## Custom Query Skill');
    expect(customQueryJson.content).toContain('dealmachine_query_reference');
    expect(customQueryJson.content).toContain('dealmachine_query_sql');
    expect(customQueryJson.content).toContain('additional_property_types');
    expect(customQueryJson.content).toContain('net_worth');
    expect(customQueryJson.content).not.toContain('—');
    const lowerSkill = customQueryJson.content.toLowerCase();
    expect(lowerSkill).not.toContain('versium');
    expect(lowerSkill).not.toContain('transunion');
    expect(lowerSkill).not.toContain('datatree');

    log.mockClear();
    await agentsSkill(undefined, { json: true });
    expect(JSON.parse(String(log.mock.calls[0][0]))).toMatchObject({ name: 'DealMachine Playbook', type: 'playbook' });

    log.mockClear();
    await agentsSkill('unknown-skill', { json: true });
    expect(JSON.parse(String(log.mock.calls[0][0]))).toMatchObject({ error: expect.stringContaining('custom-query') });
    expect(process.exitCode).toBe(1);
    process.exitCode = undefined;
  });

  it('installs the personal Claude Code skill idempotently and allowlists only free commands', async () => {
    const claudeConfig = fs.mkdtempSync(path.join(os.tmpdir(), 'dm-claude-skill-'));
    temporaryDirectories.push(claudeConfig);
    process.env.CLAUDE_CONFIG_DIR = claudeConfig;
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});

    await agentsInstallClaudeCode({ json: true });
    const target = path.join(claudeConfig, 'skills', 'dealmachine', 'SKILL.md');
    const customQueryTarget = path.join(claudeConfig, 'skills', 'dealmachine', 'CUSTOM_QUERY.md');
    expect(JSON.parse(String(log.mock.calls[0][0]))).toMatchObject({ status: 'installed', agent: 'claude-code', scope: 'personal', path: target });
    expect(fs.readFileSync(target, 'utf-8')).toContain('name: dealmachine');
    expect(fs.readFileSync(customQueryTarget, 'utf-8')).toContain('## Custom Query Skill');

    log.mockClear();
    await agentsInstallClaudeCode({ json: true });
    expect(JSON.parse(String(log.mock.calls[0][0]))).toMatchObject({ status: 'already_installed' });

    fs.writeFileSync(customQueryTarget, '# Custom local edits\n', 'utf-8');
    log.mockClear();
    await agentsInstallClaudeCode({ json: true });
    expect(JSON.parse(String(log.mock.calls[0][0]))).toMatchObject({
      error: expect.stringContaining('--force'),
    });
    expect(process.exitCode).toBe(1);
    expect(fs.readFileSync(customQueryTarget, 'utf-8')).toBe('# Custom local edits\n');
    process.exitCode = undefined;

    log.mockClear();
    await agentsInstallClaudeCode({ json: true, force: true });
    expect(JSON.parse(String(log.mock.calls[0][0]))).toMatchObject({ status: 'replaced' });
    expect(fs.readFileSync(customQueryTarget, 'utf-8')).toContain('## Custom Query Skill');

    log.mockClear();
    await agentsPermissions({ json: true });
    const allow = JSON.parse(String(log.mock.calls[0][0])).permissions.allow;
    expect(allow).toContain('Bash(dm properties count *)');
    expect(allow).not.toContain('Bash(dm properties search *)');
    expect(allow).not.toContain('Bash(dm agents install *)');
    expect(allow).not.toContain('Bash(dm agents *)');
    expect(allow).not.toContain('Bash(dm *)');
  });
});
