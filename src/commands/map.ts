/**
 * Map picture command: draw properties, a list, a search, pins, a circle or colored regions on a
 * map and save it as a PNG, an interactive HTML page or both, so someone chatting with an agent
 * can see the map without opening the app. Colored regions come back with their numbers too. The
 * data can stand up in 3D, and a file of the person's own numbers can be mapped.
 */

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import chalk from 'chalk';
import open from 'open';

import { apiRequest } from '../lib/client.js';
import { MAP_VALUE_FORMATS, MAP_VALUE_REGIONS, MapValuesProblem, readMapValues } from '../lib/mapValues.js';
import { createSpinner, parseRequestBody, printJson } from '../lib/output.js';
import { requireSavedSearchUsed } from '../lib/searchProtocol.js';

export const MAP_COLOR_BY = ['party', 'lean', 'absentee', 'vacant', 'high_equity', 'home_value'] as const;
export const MAP_REGIONS = ['county', 'zip', 'school'] as const;
export const MAP_STYLES = ['streets', 'satellite', 'land', 'blank'] as const;

/** How many of the highest and lowest regions the readable output lists; --json has all ten. */
const LISTED_ENDS = 5;

const REGION_WORDS: Record<string, string> = { county: 'counties', zip: 'ZIP codes', school: 'school districts' };

type MapFormat = 'png' | 'html';

interface RegionValue {
  id: string;
  name: string;
  value: number | string;
  text: string;
}

interface PlaceValue {
  label: string | null;
  latitude: number;
  longitude: number;
  text: string;
}

interface MapPictureResponse {
  data: {
    saved_search_id?: string;
    image?: { mime_type: string; base64: string; width: number; height: number };
    page?: { mime_type: string; html: string; bytes: number };
    view: { latitude: number; longitude: number; zoom: number };
    bounds: { west: number; south: number; east: number; north: number };
    title: string | null;
    properties: { requested: number; drawn: number; without_location: number; matched?: number | null };
    pins: number;
    regions: {
      name: string;
      colored: number;
      covers: string;
      key: Record<string, unknown>;
      measure?: string;
      highest?: RegionValue[];
      lowest?: RegionValue[];
      categories?: Array<{ label: string; regions: number }>;
      matched?: number;
      unmatched?: { count: number; examples: string[] };
    } | null;
    places?: { measure: string; drawn: number; highest: PlaceValue[]; lowest: PlaceValue[] } | null;
    columns?: { drawn: number; highest: Array<{ latitude: number; longitude: number; properties: number }> } | null;
    buildings?: { drawn: number; holding: number; estimated: number; credit: string } | null;
    map_style?: string;
    layers?: Array<{ id: string; name: string; publisher: string; shapes: number | null; has_more: boolean; problem: string | null }>;
    streets: boolean;
  };
}

export interface MapPictureOptions {
  body?: string;
  file?: string;
  list?: string;
  search?: string;
  searchFile?: string;
  savedSearch?: string;
  colorBy?: string;
  regions?: string;
  state?: string;
  layer?: string[];
  values?: string;
  label?: string;
  format?: string;
  '3d'?: boolean;
  buildings?: boolean;
  tilt?: string;
  turn?: string;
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
  png?: boolean;
  html?: boolean;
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

function within(value: string, flag: string, low: number, high: number): number {
  const n = Number(value);
  if (!value.trim() || !Number.isFinite(n) || n < low || n > high) fail(`${flag} takes a number from ${low} to ${high}.`);
  return n;
}

function whole(value: string | undefined, flag: string): number | undefined {
  if (value === undefined) return undefined;
  const n = Number(value);
  if (!Number.isInteger(n)) fail(`${flag} takes a whole number.`);
  return n;
}

/** What to save: a PNG unless --html asks for the page; both when --png and --html are given. */
export function mapFormats(options: Pick<MapPictureOptions, 'png' | 'html'>): MapFormat[] {
  if (options.html && options.png) return ['png', 'html'];
  return options.html ? ['html'] : ['png'];
}

/** The search to map, from --search, --search-file or --saved-search. Only one of them. */
function searchFrom(options: MapPictureOptions): Record<string, unknown> | undefined {
  const given = [options.search, options.searchFile, options.savedSearch].filter((v) => v !== undefined);
  if (given.length === 0) return undefined;
  if (given.length > 1) fail('Use one of --search, --search-file or --saved-search.');

  if (options.savedSearch !== undefined) {
    const id = options.savedSearch.trim();
    if (!id) fail('--saved-search needs a saved search ID.', 'Find one with: dm saved-searches list');
    return { saved_search_id: id };
  }
  let text = options.search;
  if (options.searchFile !== undefined) {
    try {
      text = readFileSync(options.searchFile, 'utf-8');
    } catch (error) {
      fail(`Could not read ${options.searchFile}: ${error instanceof Error ? error.message : 'unknown error'}`);
    }
  }
  let search: unknown;
  try {
    search = JSON.parse(text ?? '');
  } catch {
    fail(`${options.search !== undefined ? '--search' : '--search-file'} is not JSON.`);
  }
  if (!search || typeof search !== 'object' || Array.isArray(search)) {
    fail(
      'A search is a JSON object, the same one dm properties count --body takes.',
      `Example: --search '{"locations":[{"type":"zip_code","code":"33606"}]}'`
    );
  }
  return search as Record<string, unknown>;
}

/** A file of the person's own numbers, as places or regions. */
function valuesFrom(options: MapPictureOptions): Record<string, unknown> {
  if (options.colorBy) fail('A map colors its regions one way. Use --values or --color-by, not both.');
  if (options.regions && !(MAP_VALUE_REGIONS as readonly string[]).includes(options.regions)) {
    fail(`--regions takes one of ${MAP_VALUE_REGIONS.join(', ')}.`);
  }
  if (options.format && !(MAP_VALUE_FORMATS as readonly string[]).includes(options.format)) {
    fail(`--format takes one of ${MAP_VALUE_FORMATS.join(', ')}.`);
  }
  try {
    const { body, skipped } = readMapValues(options.values as string, options);
    if (skipped > 0) {
      console.error(chalk.yellow(`${skipped.toLocaleString()} ${skipped === 1 ? 'row has' : 'rows have'} no value or no place and ${skipped === 1 ? 'is' : 'are'} left out.`));
    }
    return body;
  } catch (error) {
    if (error instanceof MapValuesProblem) fail(error.message, 'See the kinds of file it reads with: dm map picture --help');
    throw error;
  }
}

/** Builds the request from flags; `--body` or `-f` sends a request as written instead. */
export function mapPictureRequest(propertyIds: string[], options: MapPictureOptions): Record<string, unknown> {
  const body: Record<string, unknown> = {};
  if (propertyIds.length > 0) body.property_ids = propertyIds;
  if (options.list) body.list_id = options.list;
  const search = searchFrom(options);
  if (search) body.search = search;

  if (options.values !== undefined) {
    Object.assign(body, valuesFrom(options));
  } else if (options.label || options.format) {
    fail('--label and --format describe the numbers in a --values file.');
  } else if (options.colorBy || options.regions || options.state) {
    if (!options.colorBy) fail(`--regions and --state need --color-by (${MAP_COLOR_BY.join(', ')}) or --values.`);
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

  if (options.layer && options.layer.length > 0) body.layers = options.layer;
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
    if (!(MAP_STYLES as readonly string[]).includes(options.style)) fail(`--style takes one of ${MAP_STYLES.join(', ')}.`);
    body.map_style = options.style;
  }

  // Asking for a tilt or a turn is asking for 3D.
  if (options['3d'] || options.tilt !== undefined || options.turn !== undefined) body.three_d = true;
  if (options.buildings) body.buildings = true;
  if (options.tilt !== undefined) body.tilt = within(options.tilt, '--tilt', 0, 75);
  if (options.turn !== undefined) body.turn = within(options.turn, '--turn', -180, 180);

  const looks = ['title', 'width', 'height', 'scale', 'map_style', 'three_d', 'buildings', 'tilt', 'turn'];
  if (Object.keys(body).every((key) => looks.includes(key))) {
    fail(
      'Say what to draw: property IDs, --list, --search, --saved-search, --color-by, --values, --layer, --pin, --circle, --center with --zoom, or --bounds.',
      'Example: dm map picture --list <listId> --out tampa.png'
    );
  }
  body.formats = mapFormats(options);
  return body;
}

/** `map.png`, or `map-2.png` and on when that name is taken; a name given with --out is used as is. */
export function pictureFileName(
  out: string | undefined,
  taken: (path: string) => boolean = existsSync,
  extension: MapFormat = 'png'
): string {
  return mapFileNames(out, [extension], taken)[extension] as string;
}

/**
 * Where each format is saved. One format: --out as given, or `map.<ext>` and then `map-2.<ext>`
 * and on. Both: the two files share a name, so --out's extension is swapped for each and the
 * numbering skips a name either file would take.
 */
export function mapFileNames(
  out: string | undefined,
  formats: MapFormat[],
  taken: (path: string) => boolean = existsSync
): Partial<Record<MapFormat, string>> {
  if (out) {
    if (formats.length === 1) return { [formats[0]]: resolve(out) };
    const stem = out.replace(/\.(png|html?)$/i, '');
    return Object.fromEntries(formats.map((format) => [format, resolve(`${stem}.${format}`)]));
  }
  for (let n = 1; ; n += 1) {
    const stem = n === 1 ? 'map' : `map-${n}`;
    const names = Object.fromEntries(formats.map((format) => [format, resolve(`${stem}.${format}`)]));
    if (!Object.values(names).some((path) => taken(path))) return names;
  }
}

function regionLines(regions: NonNullable<MapPictureResponse['data']['regions']>): string[] {
  const lines = [`Colored ${regions.colored.toLocaleString()} of ${regions.covers}`];
  const key = regions.key as { kind?: string; label?: string; low?: string; high?: string };
  if (key.kind === 'ramp' && key.low && key.high) lines.push(`${key.label ?? 'Key'}: ${key.low} to ${key.high}`);

  const list = (label: string, rows: RegionValue[] | undefined) => {
    const shown = (rows ?? []).slice(0, LISTED_ENDS);
    if (shown.length === 0) return;
    lines.push(chalk.cyan(label));
    const pad = Math.max(...shown.map((row) => row.name.length));
    shown.forEach((row, i) => lines.push(`  ${i + 1}. ${row.name.padEnd(pad)}  ${row.text}`));
  };
  list('Highest', regions.highest);
  // With few regions the ends meet; one already listed as high is not listed again as low.
  const high = new Set((regions.highest ?? []).slice(0, LISTED_ENDS).map((row) => row.id));
  list('Lowest', regions.lowest?.filter((row) => !high.has(row.id)));

  if (regions.categories && regions.categories.length > 0) {
    // "88 counties in Ohio" gives the word for the regions: counties, ZIP codes, school districts.
    const many = regions.covers.replace(/^[\d,]+\s+/, '').split(' in ')[0] || 'regions';
    lines.push(chalk.cyan(key.label ?? 'Leading'));
    const pad = Math.max(...regions.categories.map((category) => category.label.length));
    const width = Math.max(...regions.categories.map((category) => category.regions.toLocaleString().length));
    for (const category of regions.categories) {
      lines.push(`  ${category.label.padEnd(pad)}  ${category.regions.toLocaleString().padStart(width)} ${many}`);
    }
  }
  if (regions.unmatched && regions.unmatched.count > 0) {
    const { count, examples } = regions.unmatched;
    lines.push(chalk.yellow(`${count.toLocaleString()} ${count === 1 ? 'row names' : 'rows name'} no region that could be found: ${examples.join('; ')}`));
  }
  return lines;
}

function placeLines(places: NonNullable<MapPictureResponse['data']['places']>): string[] {
  const lines = [`${places.drawn.toLocaleString()} ${places.drawn === 1 ? 'place' : 'places'} by ${places.measure}`];
  const named = (row: PlaceValue) => row.label ?? `${row.latitude}, ${row.longitude}`;
  const at = (row: PlaceValue) => `${row.latitude},${row.longitude},${row.label},${row.text}`;
  const high = new Set(places.highest.slice(0, LISTED_ENDS).map(at));
  const ends: Array<[string, PlaceValue[]]> = [
    ['Highest', places.highest],
    ['Lowest', places.lowest.filter((row) => !high.has(at(row)))],
  ];
  for (const [label, rows] of ends) {
    const shown = rows.slice(0, LISTED_ENDS);
    if (shown.length === 0) continue;
    lines.push(chalk.cyan(label));
    const pad = Math.max(...shown.map((row) => named(row).length));
    shown.forEach((row, i) => lines.push(`  ${i + 1}. ${named(row).padEnd(pad)}  ${row.text}`));
  }
  return lines;
}

function describe(data: MapPictureResponse['data']): string[] {
  const lines: string[] = [];
  if (data.regions) lines.push(...regionLines(data.regions));
  if (data.places) lines.push(...placeLines(data.places));
  const { matched } = data.properties;
  if (matched != null && matched > data.properties.requested) {
    lines.push(
      `${data.properties.drawn.toLocaleString()} of ${matched.toLocaleString()} matching properties drawn (a map holds ${data.properties.requested.toLocaleString()})`
    );
  } else if (data.properties.requested > 0) {
    let line = `${data.properties.drawn.toLocaleString()} of ${data.properties.requested.toLocaleString()} properties drawn`;
    if (data.properties.without_location > 0) {
      line += `, ${data.properties.without_location.toLocaleString()} have no location on file`;
    }
    lines.push(line);
  }
  if (data.columns && data.columns.highest.length > 0) {
    const { latitude, longitude, properties } = data.columns.highest[0];
    lines.push(`Tallest column: ${properties.toLocaleString()} ${properties === 1 ? 'property' : 'properties'} around ${latitude}, ${longitude}`);
  }
  if (data.buildings) {
    const { drawn, holding, estimated, credit } = data.buildings;
    const notes = [
      ...(holding > 0 ? [`${holding.toLocaleString()} in color`] : []),
      ...(estimated > 0 ? [`${estimated.toLocaleString()} at a usual height, with none on record`] : []),
    ];
    lines.push(`${drawn.toLocaleString()} ${drawn === 1 ? 'building' : 'buildings'}${notes.length > 0 ? `, ${notes.join(', ')}` : ''}`);
    lines.push(chalk.dim(credit));
  }
  for (const layer of data.layers ?? []) {
    const drawn = layer.shapes === null ? 'drawn' : `${layer.shapes.toLocaleString()} drawn${layer.has_more ? ', and there are more' : ''}`;
    lines.push(layer.problem ? chalk.yellow(layer.problem) : `${layer.name} (${layer.publisher}): ${drawn}`);
  }
  if (data.pins > 0) lines.push(`${data.pins} ${data.pins === 1 ? 'pin' : 'pins'}`);
  if (!data.streets) lines.push(chalk.yellow('The street map could not be loaded, so this is drawn on a plain background.'));
  return lines;
}

export async function mapPicture(propertyIds: string[], options: MapPictureOptions): Promise<void> {
  const body =
    options.body || options.file ? await parseRequestBody(options) : mapPictureRequest(propertyIds, options);
  if ((options.body || options.file) && (options.html || options.png)) body.formats = mapFormats(options);

  const spinner = createSpinner('Drawing the map...').start();
  const response = await apiRequest<MapPictureResponse>('/map/picture', {
    method: 'POST',
    body,
    describeError: (status, error) => {
      // The gate's own words; a layer id nobody has is named by the API and says so itself.
      if (status === 404 && error.error?.message === 'Not found') {
        return { message: 'Map pictures are not on for this account yet.' };
      }
      return undefined;
    },
  });
  spinner.stop();

  const search = body.search as { saved_search_id?: unknown } | undefined;
  if (typeof search?.saved_search_id === 'string') {
    requireSavedSearchUsed({ saved_search_id: search.saved_search_id }, response);
  }

  const { image, page, ...rest } = response.data;
  const saved: MapFormat[] = [...(image ? ['png' as const] : []), ...(page ? ['html' as const] : [])];
  if (saved.length === 0) fail('The API sent back no picture or page.');
  const files = mapFileNames(options.out, saved);
  if (image && files.png) writeFileSync(files.png, Buffer.from(image.base64, 'base64'));
  if (page && files.html) writeFileSync(files.html, page.html, 'utf-8');
  // The page is the better thing to open when there is one: it zooms and lists every number.
  const main = (files.html ?? files.png) as string;

  if (options.json) {
    printJson({
      data: {
        file: main,
        files,
        ...(image ? { image: { mime_type: image.mime_type, width: image.width, height: image.height } } : {}),
        ...(page ? { page: { mime_type: page.mime_type, bytes: page.bytes } } : {}),
        ...rest,
      },
    });
  } else {
    console.log(chalk.bold(rest.title ?? 'Map'));
    for (const line of describe(response.data)) console.log(`  ${line}`);
    if (image && files.png) console.log(`  Saved ${chalk.cyan(files.png)} (${image.width}x${image.height})`);
    if (page && files.html) {
      console.log(`  Saved ${chalk.cyan(files.html)}, an interactive map to open in a browser`);
    }
  }

  if (options.open) await open(main);
}
