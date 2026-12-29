import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import manifest from '../package.json';

// Real config dir in a throwaway home so config tests verify actual file I/O and encryption
// without touching developer credentials or the real OS keychain.
const home = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'dm-cli-auth-'));
const keychain = new Map<string, string>();
let keychainAvailable = true;

vi.mock('node:os', async (importOriginal) => ({
  ...(await importOriginal<typeof import('node:os')>()),
  homedir: () => home,
}));

vi.mock('node:child_process', () => ({
  execFileSync: vi.fn((command: string, args: string[]) => {
    if (!keychainAvailable || command !== '/usr/bin/security') throw new Error('credential store unavailable');
    const flag = (name: string) => args[args.indexOf(name) + 1];
    const id = `${flag('-s')}|${flag('-a')}`;
    if (args[0] === 'add-generic-password') { keychain.set(id, flag('-w')); return ''; }
    if (args[0] === 'delete-generic-password') { keychain.delete(id); return ''; }
    if (args[0] === 'find-generic-password') {
      const value = keychain.get(id);
      if (value === undefined) throw new Error('not found');
      return value;
    }
    throw new Error('unexpected security call');
  }),
}));

const {
  activeEnvironment,
  deleteConfig,
  deleteEnvironmentConfig,
  readConfig,
  savedEnvironments,
  selectEnvironment,
  setConfigValue,
  writeConfig,
} = await import('../src/lib/config.js');
const { apiRequest, getApiKey } = await import('../src/lib/client.js');
const { verifyCredentials } = await import('../src/lib/api.js');
const { login } = await import('../src/commands/login.js');
const { signup } = await import('../src/commands/onboarding.js');
const { logout } = await import('../src/commands/logout.js');

const CONFIG_DIR = path.join(home, '.dealmachine');
const CONFIG_FILE = path.join(CONFIG_DIR, 'config.json');

const account = (name: string, apiKey: string, apiEnvironment?: 'local' | 'staging' | 'production') => ({
  apiKey,
  keyId: `key_${name}`,
  organizationId: 145,
  organizationName: `${name} workspace`,
  organizationSlug: name,
  ...(apiEnvironment && { apiEnvironment }),
});

async function signIn(env: 'staging' | 'production', apiKey: string) {
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ data: { organization: { id: 145, name: `${env} workspace`, slug: env } } })));
  process.env.DM_ENV = env;
  await login({ key: apiKey, env });
  delete process.env.DM_ENV;
}

function withEnv<T>(env: string | undefined, run: () => T): T {
  if (env === undefined) delete process.env.DM_ENV;
  else process.env.DM_ENV = env;
  try { return run(); } finally { delete process.env.DM_ENV; }
}

function fakeSignInApi(accountStatus: number | 'offline', newKey = 'dm_sk_test_device_staging') {
  const fetchMock = vi.fn(async (url: string) => {
    if (url.endsWith('/account')) {
      if (accountStatus === 'offline') throw new TypeError('fetch failed');
      if (accountStatus !== 200) return Response.json({ error: { code: 'invalid_api_key', message: 'API key has expired' } }, { status: accountStatus });
      return Response.json({ data: { organization: { id: 145, name: 'staging workspace', slug: 'staging' } } });
    }
    if (url.endsWith('/auth/device/code')) {
      return Response.json({
        device_code: 'device-code', user_code: 'ABCD-1234', verification_uri: 'https://example.test/device',
        verification_uri_complete: 'https://example.test/device?code=ABCD-1234', expires_in: 60, interval: 0,
      });
    }
    if (url.endsWith('/auth/device/token')) {
      return Response.json({ api_key: newKey, key_id: 'key_device', organization: { id: 145, name: 'staging workspace', slug: 'staging' } });
    }
    throw new Error(`unexpected request ${url}`);
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

afterAll(() => fs.rmSync(home, { recursive: true, force: true }));

beforeEach(() => {
  fs.rmSync(CONFIG_DIR, { recursive: true, force: true });
  keychain.clear();
  keychainAvailable = true;
  delete process.env.DM_ENV;
  delete process.env.DEALMACHINE_ENVIRONMENT;
  delete process.env.DM_API_URL;
  delete process.env.DM_API_KEY;
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  delete process.env.DM_ENV;
  delete process.env.DM_API_URL;
  delete process.env.DM_API_KEY;
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('config storage, permissions, and legacy migration', () => {
  it('handles missing/corrupt config, encrypted-file fallback with secure modes, updates, and delete', () => {
    keychainAvailable = false;
    expect(readConfig()).toBeNull();
    expect(deleteConfig()).toBe(false);
    expect(setConfigValue('apiKey', 'new')).toBe(false);

    fs.mkdirSync(CONFIG_DIR, { recursive: true });
    fs.writeFileSync(CONFIG_FILE, 'not json');
    expect(readConfig()).toBeNull();
    fs.rmSync(CONFIG_DIR, { recursive: true, force: true });

    writeConfig(account('prod', 'dm_sk_live_test123'));
    const persisted = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf-8'));
    expect(persisted.apiKey).toBeUndefined();
    expect(persisted.credentialStore).toBe('encrypted-file');
    expect(persisted.credentialFile).toBe(path.join(CONFIG_DIR, 'api-key.enc'));
    if (process.platform !== 'win32') {
      expect(fs.statSync(CONFIG_DIR).mode & 0o777).toBe(0o700);
      expect(fs.statSync(CONFIG_FILE).mode & 0o777).toBe(0o600);
      expect(fs.statSync(persisted.credentialFile).mode & 0o777).toBe(0o600);
    }
    expect(readConfig()).toEqual({ ...account('prod', 'dm_sk_live_test123'), apiEnvironment: 'production' });

    expect(setConfigValue('organizationName', 'New Name')).toBe(true);
    const updated = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf-8'));
    expect(updated.organizationName).toBe('New Name');
    expect(updated.apiKey).toBeUndefined();
    expect(readConfig()?.organizationName).toBe('New Name');

    expect(deleteConfig()).toBe(true);
    expect(fs.existsSync(CONFIG_FILE)).toBe(false);
  });

  it('migrates legacy plaintext config and preserves v2/v3 compatibility across upgrades', async () => {
    fs.mkdirSync(CONFIG_DIR, { recursive: true });
    fs.writeFileSync(CONFIG_FILE, JSON.stringify(account('legacy', 'dm_sk_live_legacy')));
    expect(readConfig()).toEqual({ ...account('legacy', 'dm_sk_live_legacy'), apiEnvironment: 'production' });
    expect(JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf-8')).apiKey).toBeUndefined();

    fs.rmSync(CONFIG_DIR, { recursive: true, force: true });
    keychain.clear();
    fs.mkdirSync(CONFIG_DIR, { recursive: true });
    keychain.set('com.dealmachine.cli.apiKey|dealmachine-cli', 'dm_sk_test_old_staging');
    const legacyV2: Record<string, unknown> = {
      configVersion: 2, keyId: 'key_old', organizationId: 145, organizationName: 'Old workspace',
      organizationSlug: 'old', apiEnvironment: 'staging',
      ...(process.platform === 'darwin'
        ? { credentialStore: 'macos-keychain', credentialService: 'com.dealmachine.cli.apiKey', credentialAccount: 'dealmachine-cli' }
        : { credentialStore: 'encrypted-file', credentialFile: path.join(CONFIG_DIR, 'api-key.enc') }),
    };
    if (process.platform !== 'darwin') {
      writeConfig(account('old', 'dm_sk_test_old_staging', 'staging'));
      legacyV2.credentialFile = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf-8')).credentialFile;
    }
    fs.writeFileSync(CONFIG_FILE, JSON.stringify(legacyV2));

    expect(readConfig()).toMatchObject({ apiKey: 'dm_sk_test_old_staging', apiEnvironment: 'staging' });
    expect(activeEnvironment()).toBe('staging');

    await signIn('production', 'dm_sk_live_production');
    expect(withEnv('staging', () => readConfig()?.apiKey)).toBe('dm_sk_test_old_staging');
    expect(withEnv('production', () => readConfig()?.apiKey)).toBe('dm_sk_live_production');

    const saved = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf-8'));
    expect(saved.apiEnvironment).toBe('production');
    expect(saved.keyId).toBe(saved.profiles.production.keyId);
    expect(saved.credentialStore).toBe(saved.profiles.production.credentialStore);
    expect(saved.apiKey).toBeUndefined();
  });
});

describe('multi-environment sign-in, logout, and key replacement (APP-22684)', () => {
  it('isolates sign-ins per environment, selects by DM_ENV, and errors when an environment has no sign-in', async () => {
    await signIn('staging', 'dm_sk_test_staging');
    expect(withEnv(undefined, () => getApiKey())).toBe('dm_sk_test_staging');

    vi.spyOn(process, 'exit').mockImplementation(((code?: number) => { throw new Error(`exit ${code}`); }) as never);
    expect(() => withEnv('production', () => getApiKey())).toThrow('exit 1');
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining('Not signed in to production. Run `dm login --env production` first.'));

    await signIn('production', 'dm_sk_live_production');
    expect(savedEnvironments()).toEqual(['staging', 'production']);
    expect(withEnv('staging', () => getApiKey())).toBe('dm_sk_test_staging');
    expect(withEnv('production', () => getApiKey())).toBe('dm_sk_live_production');
    expect(withEnv(undefined, () => readConfig()?.apiEnvironment)).toBe('production');
  });

  it('supports per-environment logout, single-sign-in fallback, and logout --all', async () => {
    await signIn('staging', 'dm_sk_test_staging');
    await signIn('production', 'dm_sk_live_production');

    process.env.DM_ENV = 'staging';
    await logout();
    delete process.env.DM_ENV;
    expect(savedEnvironments()).toEqual(['production']);
    expect(withEnv('staging', () => readConfig())).toBeNull();
    expect(withEnv('production', () => readConfig()?.apiKey)).toBe('dm_sk_live_production');

    await signIn('staging', 'dm_sk_test_staging');
    await signIn('production', 'dm_sk_live_production');
    expect(deleteEnvironmentConfig('production')).toBe(true);
    expect(withEnv(undefined, () => readConfig()?.apiKey)).toBe('dm_sk_test_staging');

    await signIn('production', 'dm_sk_live_production');
    await logout({ all: true });
    expect(savedEnvironments()).toEqual([]);
    expect(fs.existsSync(CONFIG_FILE)).toBe(false);
    expect([...keychain.keys()]).toEqual([]);
  });

  it('verifies plain login against the selected environment and replaces rejected keys via --key or device flow', async () => {
    await signIn('production', 'dm_sk_live_production');
    writeConfig(account('local', 'dm_sk_test_local', 'local'));
    selectEnvironment('staging');
    const plainFetch = vi.fn(async () => Response.json({ data: { organization: { id: 145, name: 'staging workspace' } } }));
    vi.stubGlobal('fetch', plainFetch);

    await login({ key: 'dm_sk_test_new_staging' });
    expect(String(plainFetch.mock.calls[0][0])).toContain('api-staging');
    expect(withEnv('staging', () => readConfig()?.apiKey)).toBe('dm_sk_test_new_staging');
    expect(withEnv('production', () => readConfig()?.apiKey)).toBe('dm_sk_live_production');

    fakeSignInApi(200);
    await login({ key: 'dm_sk_test_replacement', env: 'staging' });
    expect(withEnv('staging', () => readConfig()?.apiKey)).toBe('dm_sk_test_replacement');

    const rejectedFetch = fakeSignInApi(401, 'dm_sk_test_device_staging');
    await login({ env: 'staging', noBrowser: true });
    expect(rejectedFetch.mock.calls.some(([url]) => String(url).endsWith('/auth/device/code'))).toBe(true);
    expect(withEnv('staging', () => readConfig()?.apiKey)).toBe('dm_sk_test_device_staging');

    await signIn('production', 'dm_sk_live_production');
    const validFetch = fakeSignInApi(200);
    await login({ env: 'staging', noBrowser: true });
    expect(validFetch.mock.calls.some(([url]) => String(url).endsWith('/auth/device/code'))).toBe(false);
    expect(withEnv(undefined, () => readConfig()?.apiEnvironment)).toBe('staging');

    const offlineFetch = fakeSignInApi('offline');
    await login({ env: 'staging', noBrowser: true });
    expect(offlineFetch.mock.calls.some(([url]) => String(url).endsWith('/auth/device/code'))).toBe(false);
    expect(withEnv('staging', () => readConfig()?.apiKey)).toBe('dm_sk_test_device_staging');
  });
});

describe('signing up from the terminal (APP-32112)', () => {
  it('opens the browser on the sign-up form for the code it is waiting on, saves the key and says what is free', async () => {
    const fetchMock = vi.fn(async (url: string | URL) => {
      const path = String(url);
      if (path.endsWith('/auth/device/code')) {
        return Response.json({
          device_code: 'device', user_code: 'ABCD-1234', expires_in: 600, interval: 0,
          verification_uri: 'https://app.example.test/device/authorize',
          verification_uri_complete: 'https://app.example.test/device/authorize?code=ABCD-1234',
        });
      }
      if (path.endsWith('/auth/device/token')) {
        return Response.json({ api_key: 'dm_sk_test_new', key_id: 'key_new', organization: { id: 9, name: 'New team', slug: 'new' } });
      }
      return Response.json({ data: { organization: { id: 9, name: 'New team' }, plan: { free_credits: { credits: 1000, remaining: 1000 } } } });
    });
    vi.stubGlobal('fetch', fetchMock);
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});

    await signup({ env: 'staging', browser: false });

    const output = log.mock.calls.flat().join('\n');
    expect(output).toContain('https://app.example.test/device/authorize?code=ABCD-1234&signup=1');
    expect(output).toContain('1,000 free credits for property and company records');
    expect(output).not.toContain('dm_sk_test_new');
    expect(withEnv('staging', () => readConfig()?.apiKey)).toBe('dm_sk_test_new');
  });
});

describe('API credential verification and HTTP client', () => {
  it('verifies credentials with CLI source header and rejects envelopes without an organization (FW-1829)', async () => {
    process.env.DM_API_URL = 'https://api.example.test/v1';
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ data: { organization: { id: 145, name: 'Lecko Org', slug: 'lecko' } } }))
      .mockResolvedValueOnce(Response.json({ data: {} }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(verifyCredentials('dm_sk_live_test')).resolves.toEqual({
      valid: true,
      organization: { id: 145, name: 'Lecko Org', slug: 'lecko' },
    });
    expect(fetchMock).toHaveBeenNthCalledWith(1, 'https://api.example.test/v1/account', {
      method: 'GET',
      headers: {
        Authorization: 'Bearer dm_sk_live_test',
        'User-Agent': `dm-cli/${manifest.version}`,
        'X-DealMachine-Source': 'cli',
      },
    });
    await expect(verifyCredentials('dm_sk_live_test')).resolves.toEqual({ valid: false });
  });

  it('uses stored credentials instead of DM_API_KEY and refuses requests when logged out', async () => {
    vi.stubEnv('DM_API_URL', 'https://api.example.test/v1');
    vi.stubEnv('DM_API_KEY', 'unrelated-environment-key');
    const fetchMock = vi.fn(async () => Response.json({ data: {} }));
    vi.stubGlobal('fetch', fetchMock);

    writeConfig(account('prod', 'stored-account-key', 'production'));
    await apiRequest('/account');
    expect(fetchMock).toHaveBeenCalledWith(
      'https://api.example.test/v1/account',
      expect.objectContaining({ headers: expect.objectContaining({ Authorization: 'Bearer stored-account-key' }) })
    );

    fetchMock.mockClear();
    deleteConfig();
    vi.spyOn(process, 'exit').mockImplementation(() => { throw new Error('exit'); });
    await expect(apiRequest('/account')).rejects.toThrow('exit');
    expect(process.exit).toHaveBeenCalledWith(1);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('formats validation issues and export credit shortfalls cleanly', async () => {
    vi.stubEnv('DM_API_URL', 'https://api.example.test/v1');
    writeConfig(account('prod', 'stored-account-key', 'production'));
    const printed: string[] = [];
    vi.spyOn(console, 'error').mockImplementation((...args) => { printed.push(args.join(' ')); });
    vi.spyOn(process, 'exit').mockImplementation(() => { throw new Error('exit'); });

    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(Response.json({
      error: {
        code: 'validation_error',
        message: 'Validation failed',
        details: { issues: [{ path: 'status', message: 'status must be one of draft, ready, active, paused, ended, completed, cancelled' }] },
      },
    }, { status: 400 })));
    await expect(apiRequest('/mail/campaigns', { query: { status: 'finished' } })).rejects.toThrow('exit');
    expect(printed.join('\n')).toContain('status: status must be one of draft, ready, active, paused, ended, completed, cancelled');

    printed.length = 0;
    const message = 'This export requires 12 data credits. You have 8 and need 4 more.';
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(Response.json({
      error: { code: 'export_limit_exceeded', message, details: { required_credits: 12, remaining_credits: 8, reason: 'insufficient_for_request' } },
    }, { status: 402 })));
    await expect(apiRequest('/lists/example/export', { method: 'POST', body: {} })).rejects.toThrow('exit');
    expect(printed.join(' ')).toContain(message);
    expect(printed.join(' ')).toContain('dm usage');
    expect(printed.join(' ')).not.toContain('plan does not cover');
  });
});
