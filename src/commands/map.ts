/**
 * Map picture command: draw properties, a list, pins, a circle or colored regions on a map and
 * save it as a PNG, so someone chatting with an agent can see the map without opening the app.
 */

import { existsSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import chalk from 'chalk';
import open from 'open';

import { apiRequest } from '../lib/client.js';
import { createSpinner, parseRequestBody, printJson } from '../lib/output.js';

export const MAP_COLOR_BY = ['party', 'lean', 'absentee', 'vacant', 'high_equity', 'home_value'] as const;
export const MAP_REGIONS = ['county', 'zip', 'school'] as const;

const REGION_WORDS: Record<string, string> = { county: 'counties', zip: 'ZIP codes', school: 'school districts' };

interface MapPictureResponse {
  data: {
    image: { mime_type: string; base64: string; width: number; height: number };
    view: { latitude: number; longitude: number; zoom: number };
    bounds: { west: number; south: number; east: number; north: number };
    title: string | null;
    properties: { requested: number; drawn: number; without_location: number };
    pins: number;
    regions: { name: string; colored: number; covers: string; key: Record<string, unknown> } | null;
    streets: boolean;
  };
}

export interface MapPictureOptions {
  body?: string;
  file?: string;
  list?: string;
  colorBy?: string;
  regions?: string;
  state?: string;
  pin?: string[];
  circle?: string;
  center?: string;
  zoom?: string;
  bounds?: string;
  title?: string;
  width?: string;
  height?: string;
  scale?: string;
  style?: string;
  out?: string;
  open?: boolean;
  json?: boolean;
}

function fail(message: string, usage?: string): never {
  console.error(chalk.red(`Error: ${message}`));
  if (usage) console.log(chalk.dim(usage));
  process.exit(1);
}

function numbers(value: string, count: number, flag: string, shape: string): number[] {
  const parts = value.split(',').map((part) => part.trim());
  const found = parts.slice(0, count).map(Number);
  if (parts.length < count || found.some((n) => !Number.isFinite(n))) {
    fail(`${flag} takes ${shape}.`, `Example: ${flag} ${shape.replace(/[<>]/g, '')}`);
  }
  return found;
}

/** `27.94,-82.46,Home office` becomes a pin; the words after the second comma are its label. */
export function parsePin(value: string): { latitude: number; longitude: number; label?: string } {
  const [latitude, longitude] = numbers(value, 2, '--pin', '<lat>,<lng>[,label]');
  const label = value.split(',').slice(2).join(',').trim();
  return { latitude, longitude, ...(label ? { label } : {}) };
}

function whole(value: string | undefined, flag: string): number | undefined {
  if (value === undefined) return undefined;
  const n = Number(value);
  if (!Number.isInteger(n)) fail(`${flag} takes a whole number.`);
  return n;
}

/** Builds the request from flags; `--body` or `-f` sends a request as written instead. */
export function mapPictureRequest(propertyIds: string[], options: MapPictureOptions): Record<string, unknown> {
  const body: Record<string, unknown> = {};
  if (propertyIds.length > 0) body.property_ids = propertyIds;
  if (options.list) body.list_id = options.list;

  if (options.colorBy || options.regions || options.state) {
    if (!options.colorBy) fail(`--regions and --state need --color-by (${MAP_COLOR_BY.join(', ')}).`);
    if (!(MAP_COLOR_BY as readonly string[]).includes(options.colorBy)) {
      fail(`--color-by takes one of ${MAP_COLOR_BY.join(', ')}.`);
    }
    const regions = options.regions ?? 'county';
    if (!(MAP_REGIONS as readonly string[]).includes(regions)) {
      fail(`--regions takes one of ${MAP_REGIONS.join(', ')}.`);
    }
    if (regions !== 'county' && !options.state) {
      fail(`Coloring ${REGION_WORDS[regions]} needs --state, such as --state FL.`);
    }
    body.color_regions = { by: options.colorBy, regions, ...(options.state ? { state: options.state } : {}) };
  }

  if (options.pin && options.pin.length > 0) body.pins = options.pin.map(parsePin);
  if (options.circle) {
    const [latitude, longitude, miles] = numbers(options.circle, 3, '--circle', '<lat>,<lng>,<miles>');
    body.circle = { latitude, longitude, miles };
  }
  if (options.center || options.zoom) {
    if (!options.center || !options.zoom) fail('--center and --zoom go together.');
    const [latitude, longitude] = numbers(options.center, 2, '--center', '<lat>,<lng>');
    const zoom = Number(options.zoom);
    if (!Number.isFinite(zoom)) fail('--zoom takes a number from 0 to 17.');
    body.view = { latitude, longitude, zoom };
  }
  if (options.bounds) {
    const [west, south, east, north] = numbers(options.bounds, 4, '--bounds', '<west>,<south>,<east>,<north>');
    body.bounds = { west, south, east, north };
  }
  if (options.title) body.title = options.title;
  const width = whole(options.width, '--width');
  const height = whole(options.height, '--height');
  const scale = whole(options.scale, '--scale');
  if (width !== undefined) body.width = width;
  if (height !== undefined) body.height = height;
  if (scale !== undefined) body.scale = scale;
  if (options.style) {
    if (options.style !== 'streets' && options.style !== 'satellite') fail('--style takes streets or satellite.');
    body.map_style = options.style;
  }

  if (Object.keys(body).every((key) => ['title', 'width', 'height', 'scale', 'map_style'].includes(key))) {
    fail(
      'Say what to draw: property IDs, --list, --color-by, --pin, --circle, --center with --zoom, or --bounds.',
      'Example: dm map picture --list <listId> --out tampa.png'
    );
  }
  return body;
}

/** `map.png`, or `map-2.png` and on when that name is taken; a name given with --out is used as is. */
export function pictureFileName(out: string | undefined, taken: (path: string) => boolean = existsSync): string {
  if (out) return resolve(out);
  for (let n = 1; ; n += 1) {
    const path = resolve(n === 1 ? 'map.png' : `map-${n}.png`);
    if (!taken(path)) return path;
  }
}

function describe(data: MapPictureResponse['data']): string[] {
  const lines: string[] = [];
  if (data.regions) {
    lines.push(`Colored ${data.regions.colored.toLocaleString()} of ${data.regions.covers}`);
    const key = data.regions.key as { kind?: string; label?: string; low?: string; high?: string };
    if (key.kind === 'ramp' && key.low && key.high) lines.push(`${key.label ?? 'Key'}: ${key.low} to ${key.high}`);
  }
  if (data.properties.requested > 0) {
    let line = `${data.properties.drawn.toLocaleString()} of ${data.properties.requested.toLocaleString()} properties drawn`;
    if (data.properties.without_location > 0) {
      line += `, ${data.properties.without_location.toLocaleString()} have no location on file`;
    }
    lines.push(line);
  }
  if (data.pins > 0) lines.push(`${data.pins} ${data.pins === 1 ? 'pin' : 'pins'}`);
  if (!data.streets) lines.push(chalk.yellow('The street map could not be loaded, so this is drawn on a plain background.'));
  return lines;
}

export async function mapPicture(propertyIds: string[], options: MapPictureOptions): Promise<void> {
  const body =
    options.body || options.file ? await parseRequestBody(options) : mapPictureRequest(propertyIds, options);

  const spinner = createSpinner('Drawing the map...').start();
  const response = await apiRequest<MapPictureResponse>('/map/picture', {
    method: 'POST',
    body,
    describeError: (status, error) => {
      if (status === 404 && error.error?.code === 'not_found') {
        return { message: 'Map pictures are not on for this account yet.' };
      }
      return undefined;
    },
  });
  spinner.stop();

  const { image, ...rest } = response.data;
  const path = pictureFileName(options.out);
  writeFileSync(path, Buffer.from(image.base64, 'base64'));

  if (options.json) {
    printJson({ data: { file: path, image: { mime_type: image.mime_type, width: image.width, height: image.height }, ...rest } });
  } else {
    console.log(chalk.bold(rest.title ?? 'Map'));
    for (const line of describe(response.data)) console.log(`  ${line}`);
    console.log(`  Saved ${chalk.cyan(path)} (${image.width}x${image.height})`);
  }

  if (options.open) await open(path);
}
