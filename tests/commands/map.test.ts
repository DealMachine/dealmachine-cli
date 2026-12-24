import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { mockApiRequest, mockPrintJson, mockOpen } = vi.hoisted(() => ({
  mockApiRequest: vi.fn(),
  mockPrintJson: vi.fn(),
  mockOpen: vi.fn(),
}));

vi.mock('../../src/lib/client.js', () => ({ apiRequest: mockApiRequest }));
vi.mock('../../src/lib/output.js', () => ({
  parseRequestBody: vi.fn(async () => ({ list_id: 'list_1' })),
  printJson: mockPrintJson,
  createSpinner: vi.fn(() => ({ start() { return this; }, stop: vi.fn() })),
}));
vi.mock('open', () => ({ default: mockOpen }));

import { mapFileNames, mapPicture, mapPictureRequest, pictureFileName } from '../../src/commands/map.js';

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
let dir: string;

beforeEach(() => {
  vi.clearAllMocks();
  dir = mkdtempSync(join(tmpdir(), 'dm-map-'));
  mockApiRequest.mockResolvedValue({
    data: {
      image: { mime_type: 'image/png', base64: PNG.toString('base64'), width: 2048, height: 1280 },
      view: { latitude: 27.95, longitude: -82.46, zoom: 10 },
      bounds: { west: -82.8, south: 27.7, east: -82.1, north: 28.1 },
      title: 'Home value by ZIP code in Florida',
      properties: { requested: 2, drawn: 1, without_location: 1 },
      pins: 1,
      regions: { name: 'Home value by ZIP code in Florida', colored: 957, covers: '962 ZIP codes in Florida', key: { kind: 'ramp', label: 'Home value', low: '$105,430 or less', high: '$1M or more' } },
      streets: true,
    },
  });
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
  vi.restoreAllMocks();
});

function exits(run: () => unknown): string {
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(process, 'exit').mockImplementation(((code?: number) => {
    throw new Error(`exit ${code}`);
  }) as never);
  expect(run).toThrow('exit 1');
  return error.mock.calls.map((call) => call.join(' ')).join('\n');
}

describe('dm map picture', () => {
  it('turns flags into the request, saves the PNG and prints the file path in place of the picture data', async () => {
    const out = join(dir, 'tampa.png');
    await mapPicture(['prop_1', 'prop_2'], {
      list: 'list_9',
      colorBy: 'home_value',
      regions: 'zip',
      state: 'FL',
      pin: ['27.95,-82.46,Downtown, Tampa'],
      circle: '27.95,-82.46,3',
      center: '27.95,-82.46',
      zoom: '10',
      style: 'satellite',
      width: '800',
      out,
      json: true,
    });

    expect(mockApiRequest).toHaveBeenCalledWith('/map/picture', expect.objectContaining({
      method: 'POST',
      body: {
        property_ids: ['prop_1', 'prop_2'],
        list_id: 'list_9',
        color_regions: { by: 'home_value', regions: 'zip', state: 'FL' },
        pins: [{ latitude: 27.95, longitude: -82.46, label: 'Downtown, Tampa' }],
        circle: { latitude: 27.95, longitude: -82.46, miles: 3 },
        view: { latitude: 27.95, longitude: -82.46, zoom: 10 },
        width: 800,
        map_style: 'satellite',
        formats: ['png'],
      },
    }));
    expect(readFileSync(out)).toEqual(PNG);
    const printed = mockPrintJson.mock.calls[0][0] as { data: Record<string, any> };
    expect(printed.data.file).toBe(out);
    expect(printed.data.image).toEqual({ mime_type: 'image/png', width: 2048, height: 1280 });
    expect(JSON.stringify(printed)).not.toContain(PNG.toString('base64'));
    expect(mockOpen).not.toHaveBeenCalled();
  });

  it('colors counties when no region kind is given, and says what was drawn', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    await mapPicture([], { colorBy: 'absentee', out: join(dir, 'us.png'), open: true });
    expect(mockApiRequest.mock.calls[0][1].body).toEqual({ color_regions: { by: 'absentee', regions: 'county' }, formats: ['png'] });
    const text = log.mock.calls.map((call) => call.join(' ')).join('\n');
    expect(text).toContain('Colored 957 of 962 ZIP codes in Florida');
    expect(text).toContain('1 of 2 properties drawn, 1 have no location on file');
    expect(mockOpen).toHaveBeenCalledWith(join(dir, 'us.png'));
  });

  it('says what is missing before asking the API', () => {
    expect(exits(() => mapPictureRequest([], { title: 'Nothing' }))).toContain('Say what to draw');
    expect(exits(() => mapPictureRequest([], { colorBy: 'vacant', regions: 'zip' }))).toContain('needs --state');
    expect(exits(() => mapPictureRequest([], { colorBy: 'pets' }))).toContain('--color-by takes one of');
    expect(exits(() => mapPictureRequest([], { pin: ['27.9'] }))).toContain('--pin takes');
    expect(exits(() => mapPictureRequest([], { center: '27.9,-82.4' }))).toContain('--center and --zoom go together');
    expect(exits(() => mapPictureRequest([], { search: '{"filters":[]}', savedSearch: 'ss_1' }))).toContain('Use one of --search');
    expect(exits(() => mapPictureRequest([], { search: 'zip 33606' }))).toContain('--search is not JSON');
    expect(exits(() => mapPictureRequest([], { search: '[1]' }))).toContain('A search is a JSON object');
    expect(mockApiRequest).not.toHaveBeenCalled();
  });

  it('maps a file of the person\'s own numbers in 3D and names the rows that matched nothing', async () => {
    const file = join(dir, 'signups.csv');
    writeFileSync(file, 'state,Signups\nCalifornia,"1,200"\nTexas,900\nNowhere,3\n');
    mockApiRequest.mockResolvedValueOnce({
      data: {
        image: { mime_type: 'image/png', base64: PNG.toString('base64'), width: 2048, height: 1280 },
        title: 'Signups by state',
        properties: { requested: 0, drawn: 0, without_location: 0 },
        pins: 0,
        regions: { name: 'Signups by state', colored: 2, covers: '2 states', key: {}, matched: 2, unmatched: { count: 1, examples: ['Nowhere'] } },
        places: null,
        columns: null,
        map_style: 'blank',
        streets: true,
      },
    });
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    await mapPicture([], { values: file, turn: '-30', style: 'blank', out: join(dir, 'us.png') });
    expect(mockApiRequest.mock.calls[0][1].body).toEqual({
      region_values: { label: 'Signups', regions: 'state', values: [{ region: 'California', value: 1200 }, { region: 'Texas', value: 900 }, { region: 'Nowhere', value: 3 }] },
      map_style: 'blank',
      three_d: true,
      turn: -30,
      formats: ['png'],
    });
    expect(log.mock.calls.map((call) => call.join(' ')).join('\n')).toContain('1 row names no region that could be found: Nowhere');

    expect(exits(() => mapPictureRequest([], { values: file, colorBy: 'vacant' }))).toContain('not both');
    expect(exits(() => mapPictureRequest([], { values: join(dir, 'gone.csv') }))).toContain('Could not read');
    expect(exits(() => mapPictureRequest([], { '3d': true }))).toContain('Say what to draw');
    expect(exits(() => mapPictureRequest(['prop_1'], { tilt: '90' }))).toContain('--tilt takes a number from 0 to 75');
    expect(exits(() => mapPictureRequest(['prop_1'], { style: 'moon' }))).toContain('--style takes one of');
    expect(exits(() => mapPictureRequest(['prop_1'], { label: 'Deals' }))).toContain('--values file');
  });

  it('stands the real buildings up, and says how many and whose they are', async () => {
    mockApiRequest.mockResolvedValueOnce({
      data: {
        image: { mime_type: 'image/png', base64: PNG.toString('base64'), width: 2048, height: 1280 },
        title: null,
        properties: { requested: 1, drawn: 1, without_location: 0 },
        pins: 0,
        regions: null,
        buildings: { drawn: 224, holding: 1, estimated: 20, credit: 'Buildings: USA Structures.' },
        streets: true,
      },
    });
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    await mapPicture(['prop_1'], { buildings: true, tilt: '60', out: join(dir, 'house.png') });
    expect(mockApiRequest.mock.calls[0][1].body).toEqual({
      property_ids: ['prop_1'],
      three_d: true,
      buildings: true,
      tilt: 60,
      formats: ['png'],
    });
    const text = log.mock.calls.map((call) => call.join(' ')).join('\n');
    expect(text).toContain('224 buildings, 1 in color, 20 at a usual height, with none on record');
    expect(text).toContain('Buildings: USA Structures.');
    expect(exits(() => mapPictureRequest([], { buildings: true }))).toContain('Say what to draw');
  });

  it('never writes over an earlier picture unless --out names it', () => {
    const taken = new Set([join(process.cwd(), 'map.png'), join(process.cwd(), 'map-2.png')]);
    expect(pictureFileName(undefined, (path) => taken.has(path))).toBe(join(process.cwd(), 'map-3.png'));
    expect(pictureFileName('map.png', () => true)).toBe(join(process.cwd(), 'map.png'));
  });

  it('explains the gate instead of a bare not found', async () => {
    await mapPicture([], { list: 'list_1', out: join(dir, 'a.png') });
    const describe = mockApiRequest.mock.calls[0][1].describeError;
    expect(describe(404, { error: { code: 'not_found', message: 'Not found' } })).toEqual({
      message: 'Map pictures are not on for this account yet.',
    });
    expect(describe(422, { error: { code: 'nothing_to_draw' } })).toBeUndefined();
    // A mistyped layer is not the gate: the API's own sentence names it.
    expect(describe(404, { error: { code: 'not_found', message: 'No map layer has the id flood-zone.' } })).toBeUndefined();
  });

  it('maps a saved search as an interactive page and lists the highest and lowest regions', async () => {
    const page = '<!doctype html><title>map</title>';
    const value = (name: string, text: string) => ({ id: name, name, value: 0, text });
    mockApiRequest.mockResolvedValueOnce({
      data: {
        saved_search_id: 'ss_42',
        page: { mime_type: 'text/html', html: page, bytes: page.length },
        view: { latitude: 27.95, longitude: -82.46, zoom: 10 },
        bounds: { west: -82.8, south: 27.7, east: -82.1, north: 28.1 },
        title: 'Absentee owners in 33606',
        properties: { requested: 5000, drawn: 4990, without_location: 10, matched: 23412 },
        pins: 0,
        regions: {
          name: 'Vacant homes by county', colored: 3132, covers: '3,143 counties', measure: 'Vacant homes',
          key: { kind: 'ramp', label: 'Vacant', low: '0%', high: '16.1%' },
          highest: ['Nantucket County, MA', 'Dukes County, MA', 'A', 'B', 'C', 'D'].map((n, i) => value(n, `${16 - i}%`)),
          lowest: [value('Loving County, TX', '0%')],
          categories: [],
        },
        streets: true,
      },
    });
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const out = join(dir, 'search.html');
    await mapPicture([], { savedSearch: ' ss_42 ', colorBy: 'vacant', html: true, out, open: true });

    expect(mockApiRequest.mock.calls[0][1].body).toEqual({
      search: { saved_search_id: 'ss_42' },
      color_regions: { by: 'vacant', regions: 'county' },
      formats: ['html'],
    });
    expect(readFileSync(out, 'utf-8')).toBe(page);
    const text = log.mock.calls.map((call) => call.join(' ')).join('\n');
    expect(text).toContain('1. Nantucket County, MA  16%');
    expect(text).toMatch(/5\. C +12%/);
    expect(text).not.toMatch(/D +11%/);
    expect(text).toContain('1. Loving County, TX  0%');
    expect(text).toContain('4,990 of 23,412 matching properties drawn (a map holds 5,000)');
    expect(text).toContain('an interactive map to open in a browser');
    expect(mockOpen).toHaveBeenCalledWith(out);
  });

  it('stops when the API did not use the saved search', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(process, 'exit').mockImplementation(((code?: number) => {
      throw new Error(`exit ${code}`);
    }) as never);
    await expect(mapPicture([], { savedSearch: 'ss_42', list: 'list_1', out: join(dir, 'x.png') })).rejects.toThrow('exit 1');
    expect(error.mock.calls.flat().join(' ')).toContain('does not support saved searches yet');
  });

  it('saves both files under one name and counts categories', async () => {
    const page = '<!doctype html>';
    mockApiRequest.mockResolvedValueOnce({
      data: {
        image: { mime_type: 'image/png', base64: PNG.toString('base64'), width: 2048, height: 1280 },
        page: { mime_type: 'text/html', html: page, bytes: page.length },
        view: { latitude: 40.4, longitude: -82.9, zoom: 6 },
        bounds: { west: -85, south: 38, east: -80, north: 42 },
        title: 'Leading party by county in Ohio',
        properties: { requested: 0, drawn: 0, without_location: 0, matched: null },
        pins: 0,
        regions: {
          name: 'Leading party by county in Ohio', colored: 88, covers: '88 counties in Ohio', measure: 'Leading party',
          key: { kind: 'categories', label: 'Leading party' }, highest: [], lowest: [],
          categories: [{ label: 'Republican', regions: 81 }, { label: 'Democrat', regions: 7 }],
        },
        streets: true,
      },
    });
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await mapPicture([], { colorBy: 'party', state: 'OH', html: true, png: true, out: join(dir, 'ohio.png'), json: true });

    expect(mockApiRequest.mock.calls[0][1].body.formats).toEqual(['png', 'html']);
    expect(readFileSync(join(dir, 'ohio.png'))).toEqual(PNG);
    expect(readFileSync(join(dir, 'ohio.html'), 'utf-8')).toBe(page);
    const printed = mockPrintJson.mock.calls[0][0] as { data: Record<string, any> };
    expect(printed.data.files).toEqual({ png: join(dir, 'ohio.png'), html: join(dir, 'ohio.html') });
    expect(printed.data.file).toBe(join(dir, 'ohio.html'));
    expect(printed.data.page).toEqual({ mime_type: 'text/html', bytes: page.length });
    expect(printed.data.regions.categories).toHaveLength(2);
    expect(JSON.stringify(printed)).not.toContain(PNG.toString('base64'));
    expect(log).not.toHaveBeenCalled();
  });

  it('numbers both files past a name either one already has', () => {
    const taken = new Set([join(process.cwd(), 'map.html')]);
    expect(mapFileNames(undefined, ['png', 'html'], (path) => taken.has(path))).toEqual({
      png: join(process.cwd(), 'map-2.png'),
      html: join(process.cwd(), 'map-2.html'),
    });
    expect(pictureFileName(undefined, () => false, 'html')).toBe(join(process.cwd(), 'map.html'));
  });

  it('says how many regions each category leads', async () => {
    mockApiRequest.mockResolvedValueOnce({
      data: {
        image: { mime_type: 'image/png', base64: PNG.toString('base64'), width: 2048, height: 1280 },
        view: { latitude: 40.4, longitude: -82.9, zoom: 6 },
        bounds: { west: -85, south: 38, east: -80, north: 42 },
        title: 'Leading party by county in Ohio',
        properties: { requested: 0, drawn: 0, without_location: 0, matched: null },
        pins: 0,
        regions: {
          name: 'Leading party by county in Ohio', colored: 88, covers: '88 counties in Ohio', measure: 'Leading party',
          key: { kind: 'categories', label: 'Leading party' }, highest: [], lowest: [],
          categories: [{ label: 'Republican', regions: 81 }, { label: 'Democrat', regions: 7 }],
        },
        streets: true,
      },
    });
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    await mapPicture([], { colorBy: 'party', state: 'OH', out: join(dir, 'oh.png') });
    const text = log.mock.calls.map((call) => call.join(' ')).join('\n');
    expect(text).toContain('Republican  81 counties');
    expect(text).toContain('Democrat     7 counties');
    expect(text).not.toContain('Highest');
  });
});
