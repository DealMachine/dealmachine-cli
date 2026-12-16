import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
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

import { mapPicture, mapPictureRequest, pictureFileName } from '../../src/commands/map.js';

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
    expect(mockApiRequest.mock.calls[0][1].body).toEqual({ color_regions: { by: 'absentee', regions: 'county' } });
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
    expect(mockApiRequest).not.toHaveBeenCalled();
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
  });
});
