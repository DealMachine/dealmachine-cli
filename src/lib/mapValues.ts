/**
 * A person's own numbers for a map, read from a CSV or JSON file: rows with a latitude and a
 * longitude become places (`place_values`), and rows naming a state, county, city, ZIP code or
 * school district become regions (`region_values`).
 */

import { readFileSync } from 'node:fs';

export const MAP_VALUE_REGIONS = ['state', 'county', 'city', 'zip', 'school'] as const;
export const MAP_VALUE_FORMATS = ['number', 'percent', 'money'] as const;

type Row = Record<string, unknown>;

export interface MapValueOptions {
  /** What the numbers are, for the key; the column's own name when unsaid. */
  label?: string;
  format?: string;
  regions?: string;
  state?: string;
}

/** Why a file of numbers cannot be mapped, in words a person can act on. */
export class MapValuesProblem extends Error {}

const LATITUDE = ['latitude', 'lat'];
const LONGITUDE = ['longitude', 'lng', 'lon', 'long'];
const NAME = ['label', 'name', 'address', 'place'];
const REGION_COLUMNS: Record<string, (typeof MAP_VALUE_REGIONS)[number]> = {
  state: 'state',
  county: 'county',
  city: 'city',
  zip: 'zip',
  zip_code: 'zip',
  zipcode: 'zip',
  'zip code': 'zip',
  school: 'school',
  school_district: 'school',
  'school district': 'school',
};

/** The cells of a CSV: quoted cells may hold commas, line breaks and doubled quotes. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const source = text.replace(/^\uFEFF/, '');
  for (let at = 0; at < source.length; at += 1) {
    const char = source[at];
    if (quoted) {
      if (char !== '"') cell += char;
      else if (source[at + 1] === '"') {
        cell += '"';
        at += 1;
      } else quoted = false;
    } else if (char === '"' && cell.trim() === '') {
      cell = '';
      quoted = true;
    } else if (char === ',') {
      row.push(cell.trim());
      cell = '';
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && source[at + 1] === '\n') at += 1;
      rows.push([...row, cell.trim()]);
      row = [];
      cell = '';
    } else cell += char;
  }
  if (quoted) throw new MapValuesProblem('A quoted cell in that CSV is never closed.');
  if (cell !== '' || row.length > 0) rows.push([...row, cell.trim()]);
  return rows.filter((cells) => cells.some((value) => value !== ''));
}

function rowsOf(text: string): Row[] {
  if (/^\s*[[{]/.test(text)) {
    let read: unknown;
    try {
      read = JSON.parse(text);
    } catch {
      throw new MapValuesProblem('That file is not valid JSON.');
    }
    if (!Array.isArray(read) || read.some((row) => !row || typeof row !== 'object' || Array.isArray(row))) {
      throw new MapValuesProblem('A JSON file of values is a list of objects, such as [{"county":"Marion","value":12}].');
    }
    return read as Row[];
  }
  const [header, ...cells] = parseCsv(text);
  if (!header) return [];
  return cells.map((values) => Object.fromEntries(header.map((name, at) => [name, values[at] ?? ''])));
}

/** `$1,840` is 1840 and `28.4%` is 28.4; words are left as they are. */
function amount(cell: unknown): { value: number | string; format?: string } | null {
  if (typeof cell === 'number') return Number.isFinite(cell) ? { value: cell } : null;
  const text = String(cell ?? '').trim();
  if (!text) return null;
  const plain = text.replace(/^\((.*)\)$/, '-$1').replace(/[$,%\s]/g, '');
  if (!/^-?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(plain)) return { value: text };
  return {
    value: Number(plain),
    ...(text.includes('$') ? { format: 'money' } : text.includes('%') ? { format: 'percent' } : {}),
  };
}

const list = (words: readonly string[]) => words.map((word) => `"${word}"`).join(', ');

export function mapValues(
  text: string,
  options: MapValueOptions
): { body: Record<string, unknown>; skipped: number } {
  const rows = rowsOf(text);
  if (rows.length === 0) throw new MapValuesProblem('That file has no rows under its header.');
  const columns = [...new Set(rows.flatMap((row) => Object.keys(row)))];
  const column = (names: readonly string[]) => columns.find((name) => names.includes(name.trim().toLowerCase()));
  const latitude = column(LATITUDE);
  const longitude = column(LONGITUDE);
  const isPlaces = Boolean(latitude && longitude);
  // The regions asked for with --regions, else the smallest kind there is: a state column beside a
  // county, a city or a ZIP code only says where each one is.
  const kinds = options.regions ? [options.regions] : ['zip', 'school', 'city', 'county', 'state'];
  const named = kinds
    .map((kind) => column(Object.keys(REGION_COLUMNS).filter((name) => REGION_COLUMNS[name] === kind)))
    .find(Boolean);
  const region = isPlaces ? undefined : (named ?? column(['region']));
  if (!isPlaces && !region) {
    throw new MapValuesProblem(
      `Say where each row is: a column named state, county, city, zip or school (or region, with --regions), or latitude and longitude. The file has ${list(columns)}.`
    );
  }
  // A state column beside counties or cities says which state each is in.
  const beside = region && region.trim().toLowerCase() !== 'state' ? column(['state']) : undefined;
  const name = isPlaces ? column(NAME) : undefined;
  const others = columns.filter(
    (one) => ![latitude, longitude, region, beside, name].includes(one) && !(one.trim().toLowerCase() in REGION_COLUMNS)
  );
  const measured = column(['value']) ?? (others.length === 1 ? others[0] : undefined);
  if (!measured) {
    throw new MapValuesProblem(
      others.length === 0
        ? 'The file has no column of numbers. Name it "value".'
        : `Name the column to map "value". It could be ${list(others)}.`
    );
  }

  const read = rows.map((row) => ({ row, cell: amount(row[measured]) }));
  const given = read.flatMap(({ row, cell }) => (cell ? [{ row, ...cell }] : []));
  if (given.length === 0) throw new MapValuesProblem(`Every row's "${measured}" is empty.`);
  const written = new Set(given.map(({ format }) => format));
  const format = options.format ?? (written.size === 1 ? [...written][0] : undefined);
  // The API takes a label of up to 60 characters; a long column name is cut to fit the key.
  const label =
    options.label ?? (measured.trim().toLowerCase() === 'value' ? 'Value' : measured.trim().slice(0, 60).trim());
  const head = { label, ...(format ? { format } : {}) };

  if (latitude && longitude) {
    const points = given.flatMap(({ row, value }) => {
      const at = [amount(row[latitude])?.value, amount(row[longitude])?.value];
      if (typeof value !== 'number') {
        throw new MapValuesProblem(`"${value}" is not a number. A place's value has to be one.`);
      }
      if (typeof at[0] !== 'number' || typeof at[1] !== 'number') return [];
      const words = name ? String(row[name] ?? '').trim() : '';
      return [{ latitude: at[0], longitude: at[1], value, ...(words ? { label: words } : {}) }];
    });
    if (points.length === 0) throw new MapValuesProblem('No row has both a latitude and a longitude.');
    return { body: { place_values: { ...head, points } }, skipped: rows.length - points.length };
  }

  const regions = options.regions ?? REGION_COLUMNS[(region as string).trim().toLowerCase()];
  if (!regions) {
    throw new MapValuesProblem(`Say what the regions are with --regions: ${MAP_VALUE_REGIONS.join(', ')}.`);
  }
  // Numbers beside a few words, such as "n/a", are a file to fix and not categories.
  const words = given.filter(({ value }) => typeof value === 'string');
  if (words.length > 0 && words.length < given.length) {
    throw new MapValuesProblem(`"${words[0].value}" is not a number, but other values are. Empty the cell or fix it.`);
  }
  const values = given.flatMap(({ row, value }) => {
    const words = String(row[region as string] ?? '').trim();
    const inState = beside ? String(row[beside] ?? '').trim() : '';
    return words ? [{ region: inState && regions !== 'zip' ? `${words}, ${inState}` : words, value }] : [];
  });
  if (values.length === 0) throw new MapValuesProblem(`Every row's "${region}" is empty.`);
  return {
    body: { region_values: { ...head, regions, ...(options.state ? { state: options.state } : {}), values } },
    skipped: rows.length - values.length,
  };
}

/** Reads the file `--values` names. */
export function readMapValues(path: string, options: MapValueOptions) {
  let text: string;
  try {
    text = readFileSync(path, 'utf-8');
  } catch (error) {
    throw new MapValuesProblem(`Could not read ${path}: ${error instanceof Error ? error.message : 'unknown error'}`);
  }
  return mapValues(text, options);
}
