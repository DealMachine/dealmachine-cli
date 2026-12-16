/**
 * Runs detached from a Command to ask npm for the newest CLI version and save the answer.
 * Nothing waits on it, and it never prints.
 */

import { refreshUpdateCache } from './updates.js';

await refreshUpdateCache(5000);
