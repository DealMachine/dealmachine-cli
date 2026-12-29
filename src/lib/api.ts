/**
 * API client for DealMachine device auth flow
 */

import { readConfig, type ApiEnvironment } from './config.js';
import { CLI_USER_AGENT } from '../version.js';

const API_URLS: Record<ApiEnvironment, string> = {
  local: 'http://localhost:3001/v1',
  staging: 'https://api-staging.v2.dealmachine.com/v1',
  production: 'https://api.v2.dealmachine.com/v1',
} as const;

function getApiBaseUrl(): string {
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

export interface DeviceCodeResponse {
  device_code: string;
  user_code: string;
  verification_uri: string;
  verification_uri_complete: string;
  expires_in: number;
  interval: number;
}

export interface DeviceTokenResponse {
  api_key: string;
  key_id: string;
  organization: {
    id: number;
    name: string;
    slug: string;
  };
}

export interface DeviceAuthError {
  error: {
    code: string;
    message: string;
  };
}

export type PollResult =
  | { status: 'success'; data: DeviceTokenResponse }
  | { status: 'pending' }
  | { status: 'slow_down' }
  | { status: 'denied'; message: string }
  | { status: 'expired'; message: string }
  | { status: 'error'; message: string };

export async function requestDeviceCode(
  clientId: string,
  deviceName?: string
): Promise<DeviceCodeResponse> {
  const response = await fetch(`${getApiBaseUrl()}/auth/device/code`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'User-Agent': CLI_USER_AGENT,
    },
    body: JSON.stringify({
      client_id: clientId,
      device_name: deviceName,
    }),
  });

  if (!response.ok) {
    const error = await response.json() as DeviceAuthError;
    throw new Error(error.error?.message || `Request failed with status ${response.status}`);
  }

  return response.json() as Promise<DeviceCodeResponse>;
}

export async function pollForToken(
  deviceCode: string,
  clientId: string
): Promise<PollResult> {
  try {
    const response = await fetch(`${getApiBaseUrl()}/auth/device/token`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': CLI_USER_AGENT,
      },
      body: JSON.stringify({
        device_code: deviceCode,
        client_id: clientId,
      }),
    });

    if (response.ok) {
      const data = await response.json() as DeviceTokenResponse;
      return { status: 'success', data };
    }

    const error = await response.json() as DeviceAuthError;
    const errorCode = error.error?.code;

    switch (errorCode) {
      case 'authorization_pending':
        return { status: 'pending' };
      case 'slow_down':
        return { status: 'slow_down' };
      case 'access_denied':
        return { status: 'denied', message: error.error?.message || 'Access denied' };
      case 'expired_token':
        return { status: 'expired', message: error.error?.message || 'Token expired' };
      default:
        return { status: 'error', message: error.error?.message || 'Unknown error' };
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Network error';
    return { status: 'error', message };
  }
}

export interface FreeCredits {
  credits: number;
  remaining: number;
}

export async function verifyCredentials(apiKey: string): Promise<{
  valid: boolean;
  /** True when the API answered and refused the key (expired, revoked or unknown). */
  rejected?: boolean;
  /** The key is real but off until the link emailed at signup is confirmed. */
  awaitingEmailConfirmation?: boolean;
  organization?: { id: number; name: string; slug?: string };
  /** One-time credits from signing up, for property and company records only. */
  freeCredits?: FreeCredits;
}> {
  try {
    const response = await fetch(`${getApiBaseUrl()}/account`, {
      method: 'GET',
      headers: {
        'Authorization': `Bearer ${apiKey}`,
        'User-Agent': CLI_USER_AGENT,
        // Counts this check as CLI use in the API's request log.
        'X-DealMachine-Source': 'cli',
      },
    });

    if (!response.ok) {
      const code = await response
        .json()
        .then((body) => (body as { error?: { code?: string } })?.error?.code)
        .catch(() => undefined);
      return {
        valid: false,
        rejected: response.status === 401 || response.status === 403,
        ...(code === 'email_confirmation_required' && { awaitingEmailConfirmation: true }),
      };
    }

    const data = await response.json() as {
      data?: {
        organization?: { id?: number; name?: string; slug?: string | null };
        plan?: { free_credits?: FreeCredits };
      };
    };
    const organization = data.data?.organization;

    if (
      !organization ||
      typeof organization.id !== 'number' ||
      typeof organization.name !== 'string'
    ) {
      return { valid: false };
    }

    return {
      valid: true,
      organization: {
        id: organization.id,
        name: organization.name,
        ...(organization.slug && { slug: organization.slug }),
      },
      ...(data.data?.plan?.free_credits && { freeCredits: data.data.plan.free_credits }),
    };
  } catch {
    return { valid: false };
  }
}
