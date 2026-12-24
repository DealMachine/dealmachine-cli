/**
 * Map layer commands: find a layer in DealMachine's library by plain words, read what it is, read
 * its shapes near a place or in an area, read what layers say at a spot, and save one for a map of
 * your own. Drawing layers on our map is `dm map picture --layer`. Every read is free.
 */

import { existsSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

import chalk from 'chalk';

import { apiRequest } from '../lib/client.js';
import { createSpinner, printJson } from '../lib/output.js';

interface LayerName {
  id: string;
  name: string;
  publisher: string;
}

interface MapLayer extends LayerName {
  kind: string;
  description: string;
  coverage: string;
  freshness: string;
  uses: {
    read_shapes: boolean;
    look_up_spot: boolean;
    draw_on_picture: boolean;
    get_geojson?: boolean;
    get_image?: boolean;
    search_properties: boolean;
  };
  sensitive: boolean;
  color_regions?: { by: string; regions: string[]; premium: boolean } | null;
  picture_from_zoom?: number;
}

interface MapShape {
  id: string;
  kind: string;
  name: string;
  facts: string[];
  at: string | null;
  miles: number | null;
}

export interface MapLayersOptions {
  kind?: string;
  page?: string;
  perPage?: string;
  json?: boolean;
}

export interface MapShapesOptions {
  near?: string;
  miles?: string;
  bounds?: string;
  name?: string;
  from?: string;
  to?: string;
  limit?: string;
  geometry?: boolean;
  shape?: string;
  within?: string;
  json?: boolean;
}

export interface MapExportOptions {
  bounds?: string;
  image?: boolean;
  width?: string;
  sharp?: boolean;
  from?: string;
  to?: string;
  regions?: string;
  state?: string;
  out?: string;
  json?: boolean;
}

export interface MapAtOptions {
  layers?: string;
  miles?: string;
  json?: boolean;
}

function fail(message: string, usage?: string): never {
  console.error(chalk.red(`Error: ${message}`));
  if (usage) console.log(chalk.dim(usage));
  process.exit(1);
}

/** Exactly as many numbers as asked for, or the command stops with what it takes. */
function numbers(value: string, names: string[], flag: string): Record<string, string> {
  const parts = value.split(',').map((part) => part.trim());
  if (parts.length !== names.length || parts.some((part) => part === '' || !Number.isFinite(Number(part)))) {
    fail(`${flag} takes ${names.map((name) => `<${name}>`).join(',')}.`);
  }
  return Object.fromEntries(names.map((name, index) => [name, parts[index]]));
}

/** Stops when an option was given that this way of reading does not take, rather than dropping it. */
function refuseUnused(options: MapShapesOptions, unused: Array<keyof MapShapesOptions>, way: string): void {
  const given = unused.filter((key) => options[key] !== undefined);
  if (given.length > 0) fail(`${given.map((key) => `--${key}`).join(', ')} cannot be used with ${way}.`);
}

/** A whole number in range, checked here so the answer is a sentence. */
function whole(value: string | undefined, flag: string, most?: number): string | undefined {
  if (value === undefined) return undefined;
  const given = Number(value);
  if (!Number.isInteger(given) || given < 1 || (most !== undefined && given > most)) {
    fail(`${flag} takes a whole number from 1${most === undefined ? ' up' : ` to ${most}`}.`);
  }
  return String(given);
}

/** A distance in miles, 0 included. */
function distance(value: string | undefined, flag: string, most: number): string | undefined {
  if (value === undefined) return undefined;
  const given = Number(value);
  if (value.trim() === '' || !Number.isFinite(given) || given < 0 || given > most) fail(`${flag} takes miles, from 0 to ${most}.`);
  return String(given);
}

async function read<T>(
  path: string,
  query: Record<string, string | undefined> = {},
  asResponse = false
): Promise<T> {
  const given = Object.entries(query).filter((entry): entry is [string, string] => entry[1] !== undefined);
  const search = new URLSearchParams(given).toString();
  const spinner = createSpinner('Reading map layers...').start();
  try {
    return await apiRequest<T>(`${path}${search ? `?${search}` : ''}`, {
      ...(asResponse ? { asResponse } : {}),
      describeError: (status, error) =>
        // The gate's own words; a layer or shape that is not there says so itself.
        status === 404 && error.error?.message === 'Not found'
          ? { message: 'Map layers are turned off right now. Try again later.' }
          : undefined,
    });
  } finally {
    spinner.stop();
  }
}

/** What can be done with a layer, as the Commands that do it. */
function usesOf(layer: MapLayer): string[] {
  const { uses } = layer;
  const lines: string[] = [];
  if (layer.color_regions) {
    lines.push(`Color a map by it: dm map picture --color-by ${layer.color_regions.by}`);
  } else if (uses.draw_on_picture) {
    lines.push(`Draw it: dm map picture --layer ${layer.id} --center <lat>,<lng> --zoom ${Math.max(12, Math.ceil(layer.picture_from_zoom ?? 0))}`);
  }
  if (uses.look_up_spot) lines.push(`Read it at a place: dm map at <lat>,<lng> --layers ${layer.id}`);
  if (uses.read_shapes) lines.push(`Read its shapes: dm map shapes ${layer.id} --near <lat>,<lng> --miles 3`);
  if (uses.get_geojson || uses.get_image) {
    lines.push(`Save it for a map of your own: dm map export ${layer.id} --bounds <west>,<south>,<east>,<north>${uses.get_geojson ? '' : ' --image'}`);
  }
  if (uses.search_properties) {
    lines.push(`Search properties by a shape: dm map shapes ${layer.id} --shape <id> --json, then send data.locations to dm properties count`);
  }
  return lines;
}

/** `dm map layers [words...]`: the whole library, or what answers some plain words. */
export async function mapLayers(words: string[], options: MapLayersOptions): Promise<void> {
  const found = await read<{
    data: MapLayer[];
    kinds: string[];
    pagination: { page: number; total_results: number; total_pages: number; has_next_page: boolean };
  }>('/map/layers', {
    q: words.join(' ').trim() || undefined,
    kind: options.kind,
    page: whole(options.page, '--page'),
    per_page: whole(options.perPage, '--per-page', 100),
  });
  if (options.json) return printJson(found);

  const { page, total_results, total_pages, has_next_page } = found.pagination;
  if (found.data.length === 0) {
    console.log('No map layer answers that. Try fewer words, or run dm map layers to see them all.');
    return;
  }
  console.log(chalk.bold(`${total_results} map ${total_results === 1 ? 'layer' : 'layers'}`));
  for (const layer of found.data) {
    console.log(`\n  ${chalk.cyan(layer.id)}  ${layer.name} ${chalk.dim(`(${layer.kind}, ${layer.publisher})`)}`);
    console.log(`    ${layer.description}`);
  }
  console.log('');
  if (has_next_page) console.log(chalk.dim(`Page ${page} of ${total_pages}. Next: --page ${page + 1}`));
  console.log(chalk.dim(`Kinds for --kind: ${found.kinds.join(', ')}`));
}

/** `dm map layer <id>`: one layer in full, with the Commands that use it. */
export async function mapLayer(id: string, options: { json?: boolean }): Promise<void> {
  const found = await read<{ data: MapLayer }>(`/map/layers/${encodeURIComponent(id)}`);
  if (options.json) return printJson(found);
  const layer = found.data;
  console.log(`${chalk.bold(layer.name)} ${chalk.dim(`(${layer.kind})`)}`);
  console.log(`  ${layer.description}`);
  console.log(`  From ${layer.publisher}. Covers: ${layer.coverage}.`);
  console.log(`  ${layer.freshness}`);
  if (layer.sensitive) {
    console.log(chalk.yellow('  Sensitive: do not use it to choose or leave out people for housing or credit.'));
  }
  for (const line of usesOf(layer)) console.log(`  ${chalk.dim(line)}`);
}

function printShapes(shapes: MapShape[], indent = '  '): void {
  for (const shape of shapes) {
    const away = shape.miles === null ? '' : shape.miles === 0 ? ', here' : `, ${shape.miles} mi`;
    console.log(`${indent}${chalk.cyan(shape.name)} ${chalk.dim(`(${shape.kind}${away}, id ${shape.id})`)}`);
    for (const fact of shape.facts) console.log(`${indent}  ${fact}`);
  }
}

/** `dm map shapes <layer_id>`: shapes near a place or in an area, or one shape to search with. */
export async function mapShapes(layerId: string, options: MapShapesOptions): Promise<void> {
  const path = `/map/layers/${encodeURIComponent(layerId)}/shapes`;
  if (options.shape !== undefined) {
    refuseUnused(options, ['near', 'bounds', 'miles', 'name', 'from', 'to', 'limit'], '--shape');
    const one = await read<{
      layer: LayerName;
      data: MapShape & { within_miles: number; locations: unknown[]; parts_left_out: number };
    }>(`${path}/${encodeURIComponent(options.shape)}`, { within_miles: distance(options.within, '--within', 5) });
    if (options.json) return printJson(one);
    printShapes([one.data], '');
    console.log(chalk.dim(`${one.data.locations.length} search ${one.data.locations.length === 1 ? 'place' : 'places'} with ${one.data.within_miles} miles around it. Add --json for data.locations, which dm properties count --body takes as "locations".`));
    return;
  }
  if (options.within !== undefined) fail('--within goes with --shape.');
  if (Boolean(options.near) === Boolean(options.bounds)) {
    fail(
      'Say where to look: --near <lat>,<lng> or --bounds <west>,<south>,<east>,<north>.',
      `Example: dm map shapes ${layerId} --near 27.95,-82.46 --miles 3`
    );
  }
  if (options.bounds) refuseUnused(options, ['miles'], '--bounds');
  const where = options.near
    ? { ...numbers(options.near, ['latitude', 'longitude'], '--near'), miles: distance(options.miles, '--miles', 100) ?? '1' }
    : numbers(options.bounds as string, ['west', 'south', 'east', 'north'], '--bounds');
  const found = await read<{ layer: LayerName; data: MapShape[]; has_more: boolean }>(path, {
    ...where,
    name: options.name,
    from: options.from,
    to: options.to,
    limit: whole(options.limit, '--limit', 100),
    geometry: options.geometry ? 'true' : undefined,
  });
  if (options.json) return printJson(found);
  console.log(`${chalk.bold(found.layer.name)} ${chalk.dim(`from ${found.layer.publisher}`)}`);
  if (found.data.length === 0) console.log('  Nothing there.');
  printShapes(found.data);
  if (found.has_more) console.log(chalk.dim('There are more. Use --limit up to 100, or look at a smaller place.'));
}

/** `flood-zones.geojson`, or `flood-zones-2.geojson` and on when that name is taken. */
function exportFile(layerId: string, out: string | undefined, extension: string): string {
  if (out) return resolve(out);
  // A name from the person's own words, kept to what a file name takes.
  const stem = layerId.replace(/[^a-z0-9-]+/gi, '-');
  for (let n = 1; ; n += 1) {
    const path = resolve(`${stem}${n === 1 ? '' : `-${n}`}.${extension}`);
    if (!existsSync(path)) return path;
  }
}

/** `dm map export <layer_id>`: one layer saved for a map of your own, as GeoJSON or an image. */
export async function mapExport(layerId: string, options: MapExportOptions): Promise<void> {
  if (!options.bounds) {
    fail(
      'Say which area your map shows with --bounds <west>,<south>,<east>,<north>.',
      `Example: dm map export ${layerId} --bounds -82.48,27.93,-82.44,27.97`
    );
  }
  if (options.sharp && !options.image) fail('--sharp goes with --image.');
  if (options.width !== undefined && Number(options.width) < 64) fail('--width takes a whole number from 64 to 1280.');
  // Said before anything is asked for, not after the wait.
  if (options.out && !existsSync(dirname(resolve(options.out)))) fail(`There is no folder ${dirname(resolve(options.out))}.`);
  const response = await read<Response>(
    `/map/layers/${encodeURIComponent(layerId)}/${options.image ? 'image' : 'geojson'}`,
    {
      ...numbers(options.bounds, ['west', 'south', 'east', 'north'], '--bounds'),
      width: whole(options.width, '--width', 1280),
      from: options.from,
      to: options.to,
      regions: options.regions,
      state: options.state,
      scale: options.sharp ? '2' : undefined,
    },
    true
  );
  const bytes = Buffer.from(await response.arrayBuffer());
  const made = options.image
    ? {
        credit: response.headers.get('x-map-layer-credit') ?? '',
        shapes: null,
        has_more: response.headers.get('x-map-layer-has-more') === 'true',
      }
    : (() => {
        const file = JSON.parse(bytes.toString('utf-8')) as { features: unknown[]; credit: string; has_more: boolean };
        return { credit: file.credit, shapes: file.features.length, has_more: file.has_more };
      })();
  const path = exportFile(layerId, options.out, options.image ? 'png' : 'geojson');
  writeFileSync(path, bytes);
  if (options.json) return printJson({ data: { path, ...made } });
  console.log(`${chalk.green('Saved')} ${path}`);
  if (made.shapes !== null) console.log(`  ${made.shapes.toLocaleString()} ${made.shapes === 1 ? 'shape' : 'shapes'}, each with its colors.`);
  if (made.credit) console.log(chalk.dim(`  Show this beside your map: ${made.credit}`));
  if (made.has_more) console.log(chalk.yellow('  There is more there than one file holds. Ask for a smaller area to get it all.'));
}

/** `dm map at <lat,lng>`: what each layer says at a place. */
export async function mapAt(place: string, options: MapAtOptions): Promise<void> {
  if (!options.layers) {
    fail('Name the layers to read with --layers.', 'Example: dm map at 27.95,-82.46 --layers flood-zones,hospitals');
  }
  const found = await read<{
    data: Array<{ layer: LayerName; within_miles: number; found: MapShape[]; has_more: boolean; problem: string | null }>;
  }>('/map/at', {
    ...numbers(place, ['latitude', 'longitude'], 'The place'),
    layers: options.layers,
    miles: distance(options.miles, '--miles', 5),
  });
  if (options.json) return printJson(found);
  for (const answer of found.data) {
    const where = answer.within_miles > 0 ? `within ${answer.within_miles} mi` : 'here';
    console.log(`${chalk.bold(answer.layer.name)} ${chalk.dim(`${where}, from ${answer.layer.publisher}`)}`);
    if (answer.problem) console.log(chalk.yellow(`  ${answer.problem}`));
    else if (answer.found.length === 0) console.log('  Nothing there.');
    printShapes(answer.found);
    if (answer.has_more) console.log(chalk.dim('  There are more.'));
  }
}
