/**
 * What the person uses records for (APP-32677). `--usage-purpose` and `--usage-industry` work on any Command that
 * returns records, and go with its record request. The API requires both on free credits.
 */

const RECORD_POSTS =
  /^\/(properties\/(search|ids|export)|people\/(search|ids|export)|companies\/(search|enrich|export)|enrichment\/[^/]+|comps(\/rentals)?|query(\/sql)?)$/;
const RECORD_READS = /^\/(properties\/[^/]+|people\/[^/]+|companies\/co_[^/]+(\/contacts)?)$/;

export interface UsageAnswers {
  usage_purpose?: string;
  usage_industry?: string;
}

/** The answers to send with this request; nothing when none were given or it returns no records. */
export function usagePurposeFor(method: string, path: string): UsageAnswers {
  if (!(method === 'POST' && RECORD_POSTS.test(path)) && !(method === 'GET' && RECORD_READS.test(path)))
    return {};
  const purpose = process.env.DM_USAGE_PURPOSE?.trim();
  const industry = process.env.DM_USAGE_INDUSTRY?.trim();
  return {
    ...(purpose ? { usage_purpose: purpose } : {}),
    ...(industry ? { usage_industry: industry } : {}),
  };
}
