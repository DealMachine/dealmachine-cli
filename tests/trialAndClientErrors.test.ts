import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { mockReadConfig } = vi.hoisted(() => ({
  mockReadConfig: vi.fn(),
}));

vi.mock('../src/lib/config.js', () => ({
  readConfig: mockReadConfig,
  loginCommand: () => 'dm login',
  notSignedInMessage: () => 'Not signed in.',
  isApiEnvironment: () => true,
}));

import { apiRequest, SubscriptionRequiredError } from '../src/lib/client.js';
import { trial } from '../src/commands/onboarding.js';

describe('CLI API client channel attribution & error hints', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockReadConfig.mockReturnValue({ apiKey: 'dm_sk_test_123', apiEnvironment: 'staging' });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('sends X-DealMachine-Channel: cli header on authenticated API requests', async () => {
    const fetchMock = vi.fn().mockResolvedValue(Response.json({ ok: true }));
    vi.stubGlobal('fetch', fetchMock);

    await apiRequest('/account');

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect((init.headers as Record<string, string>)['X-DealMachine-Channel']).toBe('cli');
  });

  it('prints trial link and dm trial --open (not checkout --trial --yes) on 403 subscription_required no_plan', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        Response.json(
          {
            error: {
              code: 'subscription_required',
              message: 'Active subscription required',
              details: {
                reason: 'no_plan',
                upgrade: {
                  trial_url: 'https://staging.dealmachine.com/comeback?journey=api-trial&utm_medium=cli',
                },
              },
            },
          },
          { status: 403 }
        )
      )
    );
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(process, 'exit').mockImplementation((() => {
      throw new Error('EXIT_1');
    }) as never);

    await expect(apiRequest('/properties/search')).rejects.toThrow('EXIT_1');
    const output = errSpy.mock.calls.flat().join('\n');
    expect(output).toContain('https://staging.dealmachine.com/comeback?journey=api-trial&utm_medium=cli');
    expect(output).toContain('dm trial --open');
    expect(output).not.toContain('dm checkout --price-id');
  });

  it('says what free credits pay for on people data, and offers a plan when they run out, not a trial or a sales call', async () => {
    const refuse = async (status: number, error: Record<string, unknown>) => {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ error }, { status })));
      const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      vi.spyOn(process, 'exit').mockImplementation((() => { throw new Error('EXIT_1'); }) as never);
      await expect(apiRequest('/properties/search')).rejects.toThrow('EXIT_1');
      const output = errSpy.mock.calls.flat().join('\n');
      errSpy.mockRestore();
      return output;
    };
    const people = await refuse(403, { code: 'people_plan_required', message: 'People data needs a plan.' });
    expect(people).toContain('property and company records only');
    expect(people).toContain('dm plans');
    expect(people).not.toContain('trial');
    const spent = await refuse(402, {
      code: 'export_limit_exceeded', message: 'Not enough credits.', details: { free_credits_used_up: true, required_credits: 5 },
    });
    expect(spent).toContain('used your free credits');
    expect(spent).toContain('dm plans');
  });

  it('prints only fix_payment_url on 403 subscription_required payment_failed', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        Response.json(
          {
            error: {
              code: 'subscription_required',
              message: 'Payment past due',
              details: {
                reason: 'payment_failed',
                fix_payment_url: 'https://staging.dealmachine.com/settings/billing',
              },
            },
          },
          { status: 403 }
        )
      )
    );
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(process, 'exit').mockImplementation((() => {
      throw new Error('EXIT_1');
    }) as never);

    await expect(apiRequest('/properties/search')).rejects.toThrow('EXIT_1');
    const output = errSpy.mock.calls.flat().join('\n');
    expect(output).toContain('https://staging.dealmachine.com/settings/billing');
    expect(output).not.toContain('dm trial --open');
  });

  it('throws SubscriptionRequiredError when throwOnSubscriptionRequired is enabled', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        Response.json(
          {
            error: {
              code: 'subscription_required',
              message: 'Active subscription required',
              details: {
                reason: 'no_plan',
                upgrade: {
                  trial_url: 'https://staging.dealmachine.com/comeback?journey=api-trial&utm_medium=cli',
                },
              },
            },
          },
          { status: 403 }
        )
      )
    );

    await expect(
      apiRequest('/account/plans', { throwOnSubscriptionRequired: true })
    ).rejects.toBeInstanceOf(SubscriptionRequiredError);
  });

  it('prints declined-card hint with billing_url and activate_url on 402 payment_failed', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        Response.json(
          {
            error: {
              code: 'payment_failed',
              message: 'Your card was declined.',
              details: {
                billing_url: 'https://staging.dealmachine.com/settings/billing?utm_medium=cli',
                activate_url: 'https://staging.dealmachine.com/trial/activate?utm_medium=cli',
              },
            },
          },
          { status: 402 }
        )
      )
    );
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(process, 'exit').mockImplementation((() => {
      throw new Error('EXIT_1');
    }) as never);

    await expect(apiRequest('/subscription/activate', { method: 'POST', body: {} })).rejects.toThrow('EXIT_1');
    const output = errSpy.mock.calls.flat().join('\n');
    expect(output).toContain('declined');
    expect(output).toContain('https://staging.dealmachine.com/settings/billing?utm_medium=cli');
    expect(output).toContain('https://staging.dealmachine.com/trial/activate?utm_medium=cli');
    expect(output).not.toContain('Your plan does not cover this request');
  });

  it('shows required and remaining credits when enrichment is refused with export_limit_exceeded (APP-15478)', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        Response.json(
          {
            error: {
              code: 'export_limit_exceeded',
              message: 'Not enough data credits',
              details: { required_credits: 3, remaining_credits: 0, reason: 'cycle_exhausted' },
            },
          },
          { status: 402 }
        )
      )
    );
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(process, 'exit').mockImplementation((() => {
      throw new Error('EXIT_1');
    }) as never);

    await expect(apiRequest('/enrichment/address', { method: 'POST', body: {} })).rejects.toThrow('EXIT_1');
    const output = errSpy.mock.calls.flat().join('\n');
    expect(output).toContain('Needs 3 data credits');
    expect(output).toContain('0 remaining');
    expect(output).toContain('cycle_exhausted');
    expect(output).not.toContain('Your plan does not cover this request');
  });

  it('does not claim 0 remaining when export_limit_exceeded carries no remaining_credits (APP-15478)', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        Response.json(
          {
            error: {
              code: 'export_limit_exceeded',
              message: 'Not enough data credits',
              details: { required_credits: 3 },
            },
          },
          { status: 402 }
        )
      )
    );
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(process, 'exit').mockImplementation((() => {
      throw new Error('EXIT_1');
    }) as never);

    await expect(apiRequest('/enrichment/address', { method: 'POST', body: {} })).rejects.toThrow('EXIT_1');
    const output = errSpy.mock.calls.flat().join('\n');
    expect(output).toContain('Needs 3 data credits.');
    expect(output).not.toContain('remaining');
  });

  it('gives the credit balance hint, not the plan hint, on a bare 402 export_limit_reached (APP-15478)', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        Response.json(
          { error: { code: 'export_limit_reached', message: 'Export limit reached' } },
          { status: 402 }
        )
      )
    );
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(process, 'exit').mockImplementation((() => {
      throw new Error('EXIT_1');
    }) as never);

    await expect(apiRequest('/enrichment/address', { method: 'POST', body: {} })).rejects.toThrow('EXIT_1');
    const output = errSpy.mock.calls.flat().join('\n');
    expect(output).toContain('Check your data credit balance with dm usage before retrying.');
    expect(output).not.toContain('Your plan does not cover this request');
  });

  it('says the API key daily data credit limit was reached and shows its details (APP-15478)', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        Response.json(
          {
            error: {
              code: 'api_key_daily_credit_limit',
              message: 'Daily credit limit reached',
              details: {
                daily_credit_limit: 500,
                daily_credits_remaining: 12,
                resets_at: '2026-12-18T00:00:00.000Z',
              },
            },
          },
          { status: 402 }
        )
      )
    );
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(process, 'exit').mockImplementation((() => {
      throw new Error('EXIT_1');
    }) as never);

    await expect(apiRequest('/enrichment/address', { method: 'POST', body: {} })).rejects.toThrow('EXIT_1');
    const output = errSpy.mock.calls.flat().join('\n');
    expect(output).toContain("API key's daily data credit limit was reached");
    expect(output).toContain('midnight UTC');
    expect(output).toContain('Daily limit: 500');
    expect(output).toContain('Left today: 12');
    expect(output).not.toContain('Your plan does not cover this request');
  });

  it('omits the daily limit figures when the 402 details do not carry them (APP-15478)', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        Response.json(
          { error: { code: 'api_key_daily_credit_limit', message: 'Daily credit limit reached' } },
          { status: 402 }
        )
      )
    );
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(process, 'exit').mockImplementation((() => {
      throw new Error('EXIT_1');
    }) as never);

    await expect(apiRequest('/enrichment/address', { method: 'POST', body: {} })).rejects.toThrow('EXIT_1');
    const output = errSpy.mock.calls.flat().join('\n');
    expect(output).toContain('midnight UTC');
    expect(output).not.toContain('Daily limit:');
    expect(output).not.toContain('Your plan does not cover this request');
  });

  it('prints trial activation hint on 402 trial credits exhausted, and mail wallet hint on mail shortfalls', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        Response.json(
          {
            error: {
              code: 'export_limit_reached',
              message: 'Not enough data credits',
              details: {
                trial_activation: {
                  is_trialing: true,
                  activate_url: 'https://staging.dealmachine.com/trial/activate?utm_medium=cli',
                },
              },
            },
          },
          { status: 402 }
        )
      )
    );
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(process, 'exit').mockImplementation((() => {
      throw new Error('EXIT_1');
    }) as never);

    await expect(apiRequest('/properties/search')).rejects.toThrow('EXIT_1');
    const trialOutput = errSpy.mock.calls.flat().join('\n');
    expect(trialOutput).toContain('dm subscription activate --yes');
    expect(trialOutput).toContain('https://staging.dealmachine.com/trial/activate?utm_medium=cli');

    errSpy.mockClear();
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        Response.json(
          {
            error: {
              code: 'insufficient_mail_funds',
              message: 'Not enough mail funds',
              details: {
                required_cents: 250,
                available_cents: 100,
                shortfall_cents: 150,
              },
            },
          },
          { status: 402 }
        )
      )
    );
    await expect(apiRequest('/mail/campaigns', { method: 'POST', body: {} })).rejects.toThrow('EXIT_1');
    const mailOutput = errSpy.mock.calls.flat().join('\n');
    expect(mailOutput).toContain('mail wallet');
    expect(mailOutput).not.toContain('dm subscription activate');
  });

  it('prints the 402 message then throws, instead of exiting, when the caller asks to keep going (APP-15478)', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        Response.json(
          {
            error: {
              code: 'export_limit_exceeded',
              message: 'Export limit exceeded',
              details: { required_credits: 6, remaining_credits: 2, reason: 'account_balance' },
            },
          },
          { status: 402 }
        )
      )
    );
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const exitSpy = vi.spyOn(process, 'exit').mockImplementation((() => {
      throw new Error('EXIT_1');
    }) as never);

    await expect(
      apiRequest('/enrichment/address', { method: 'POST', body: {}, throwOnPaymentRequired: true })
    ).rejects.toMatchObject({ status: 402, message: 'Export limit exceeded', code: 'export_limit_exceeded' });
    expect(exitSpy).not.toHaveBeenCalled();
    expect(errSpy.mock.calls.flat().join('\n')).toContain('Needs 6 data credits, 2 remaining');
  });

  it('prints a valid dm enrich address command in dm trial quickstart step 3', async () => {
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    await trial({});
    const text = logSpy.mock.calls.flat().join('\n');
    const match = text.match(/dm enrich address "([^"]+)"/);
    expect(match).not.toBeNull();
    expect(text).not.toContain('--address');

    // Verify Commander's real `enrich address` command accepts the printed positional syntax
    const { program } = await import('../src/index.js');
    const enrichCmd = program.commands.find((c) => c.name() === 'enrich');
    const addressCmd = enrichCmd?.commands.find((c) => c.name() === 'address');
    expect(addressCmd).toBeDefined();
    expect(addressCmd?.registeredArguments.length).toBeGreaterThanOrEqual(1);
    const parsed = addressCmd!.parseOptions([match![1]]);
    expect(parsed.unknown).toEqual([]);
  });
});
