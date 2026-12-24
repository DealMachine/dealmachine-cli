import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { mockApiRequest, mockPrintJson } = vi.hoisted(() => ({ mockApiRequest: vi.fn(), mockPrintJson: vi.fn() }));

vi.mock('../../src/lib/client.js', () => ({ apiRequest: mockApiRequest }));
vi.mock('../../src/lib/output.js', () => ({
  printJson: mockPrintJson,
  parseRequestBody: vi.fn(),
  createSpinner: vi.fn(() => ({ start() { return this; }, stop: vi.fn() })),
}));

import { mapPictureRequest } from '../../src/commands/map.js';
import { mapAt, mapExport, mapLayer, mapLayers, mapShapes } from '../../src/commands/mapLayers.js';

const FLOOD = {
  id: 'flood-zones',
  name: 'Flood zones',
  kind: 'Hazards',
  description: 'Where FEMA expects a one in a hundred year flood.',
  publisher: 'FEMA',
  coverage: 'United States',
  freshness: 'Its publisher changes it at least every month.',
  uses: { read_shapes: true, look_up_spot: true, draw_on_picture: true, search_properties: true },
  sensitive: false,
};
const HOSPITAL = { id: '7', kind: 'Hospital', name: 'Tampa General', facts: ['1,041 beds'], at: null, miles: 0.8 };

let printed: string[];
beforeEach(() => {
  vi.clearAllMocks();
  printed = [];
  vi.spyOn(console, 'log').mockImplementation((line = '') => { printed.push(String(line)); });
  vi.spyOn(console, 'error').mockImplementation((line = '') => { printed.push(String(line)); });
  vi.spyOn(process, 'exit').mockImplementation(((code?: number) => { throw new Error(`exit ${code}`); }) as never);
});
afterEach(() => vi.restoreAllMocks());

const asked = () => mockApiRequest.mock.calls[0][0] as string;

describe('dm map layers', () => {
  it('searches by plain words and kind, and says how to see the next page', async () => {
    mockApiRequest.mockResolvedValue({
      data: [FLOOD],
      kinds: ['Hazards', 'Transport'],
      pagination: { page: 1, total_results: 2, total_pages: 2, has_next_page: true },
    });
    await mapLayers(['flood', 'zones'], { kind: 'Hazards', perPage: '1' });
    expect(asked()).toBe('/map/layers?q=flood+zones&kind=Hazards&per_page=1');
    const text = printed.join('\n');
    expect(text).toContain('flood-zones');
    expect(text).toContain('Next: --page 2');

    await mapLayers([], { json: true });
    expect(mockApiRequest.mock.calls[1][0]).toBe('/map/layers');
    expect(mockPrintJson).toHaveBeenCalledWith(expect.objectContaining({ data: [FLOOD] }));
  });

  it('tells an account without map layers so, and leaves other not-found answers alone', async () => {
    mockApiRequest.mockResolvedValue({ data: { ...FLOOD, color_regions: null, picture_from_zoom: 10.5 } });
    await mapLayer('flood-zones', {});
    expect(printed.join('\n')).toContain('dm map at <lat>,<lng> --layers flood-zones');
    const { describeError } = mockApiRequest.mock.calls[0][1];
    expect(describeError(404, { error: { code: 'not_found', message: 'Not found' } }).message).toMatch(/turned off right now/);
    expect(describeError(404, { error: { code: 'not_found', message: 'No map layer has that id.' } })).toBeUndefined();
  });

  it('reads shapes near a place, and one shape with the places that search it', async () => {
    mockApiRequest.mockResolvedValue({ layer: { ...FLOOD, id: 'hospitals', name: 'Hospitals' }, data: [HOSPITAL], has_more: true });
    await mapShapes('hospitals', { near: '27.95, -82.46', miles: '3', limit: '1' });
    expect(asked()).toBe('/map/layers/hospitals/shapes?latitude=27.95&longitude=-82.46&miles=3&limit=1');
    expect(printed.join('\n')).toMatch(/Tampa General.*0\.8 mi.*\n.*1,041 beds\n.*There are more/);

    const one = { layer: FLOOD, data: { ...HOSPITAL, within_miles: 1, locations: [{ type: 'radius' }], parts_left_out: 0 } };
    mockApiRequest.mockResolvedValue(one);
    await mapShapes('hospitals', { shape: '7', within: '1', json: true });
    expect(mockApiRequest.mock.calls[1][0]).toBe('/map/layers/hospitals/shapes/7?within_miles=1');
    expect(mockPrintJson).toHaveBeenCalledWith(one);
  });

  it('says what each layer has at a place, or that nothing is there', async () => {
    mockApiRequest.mockResolvedValue({
      data: [
        { layer: FLOOD, within_miles: 0, found: [], has_more: false, problem: null },
        { layer: { ...FLOOD, name: 'Hospitals' }, within_miles: 3, found: [], has_more: false, problem: 'HHS did not answer.' },
      ],
    });
    await mapAt('27.95,-82.46', { layers: 'flood-zones,hospitals' });
    expect(asked()).toBe('/map/at?latitude=27.95&longitude=-82.46&layers=flood-zones%2Chospitals');
    const text = printed.join('\n');
    expect(text.match(/Nothing there/g)).toHaveLength(1);
    expect(text).toContain('HHS did not answer.');
  });

  it('refuses a question it cannot ask before calling the API', async () => {
    await expect(mapShapes('hospitals', {})).rejects.toThrow('exit 1');
    await expect(mapShapes('hospitals', { near: '27.95' })).rejects.toThrow('exit 1');
    await expect(mapShapes('hospitals', { near: '27.95,-82.46', bounds: '1,2,3,4' })).rejects.toThrow('exit 1');
    await expect(mapAt('27.95,-82.46', {})).rejects.toThrow('exit 1');
    expect(mockApiRequest).not.toHaveBeenCalled();
  });

  it('refuses an option it would have ignored, and a number out of range, in a sentence', async () => {
    const near = '27.95,-82.46';
    for (const [ask, says] of [
      [() => mapShapes('hospitals', { shape: '7', near }), '--near cannot be used with --shape'],
      [() => mapShapes('hospitals', { shape: '7', name: 'Mercy', limit: '5' }), '--name, --limit cannot be used with --shape'],
      [() => mapShapes('hospitals', { bounds: '1,2,3,4', miles: '3' }), '--miles cannot be used with --bounds'],
      [() => mapShapes('hospitals', { near, within: '1' }), '--within goes with --shape'],
      [() => mapShapes('hospitals', { near, limit: '500' }), '--limit takes a whole number from 1 to 100'],
      [() => mapShapes('hospitals', { near, miles: '' }), '--miles takes miles, from 0 to 100'],
      [() => mapShapes('hospitals', { shape: '7', within: '9' }), '--within takes miles, from 0 to 5'],
      [() => mapAt(near, { layers: 'hospitals', miles: 'far' }), '--miles takes miles, from 0 to 5'],
      [() => mapLayers([], { page: '0' }), '--page takes a whole number from 1 up'],
      [() => mapLayers([], { perPage: '101' }), '--per-page takes a whole number from 1 to 100'],
    ] as Array<[() => Promise<void>, string]>) {
      printed = [];
      await expect(ask()).rejects.toThrow('exit 1');
      expect(printed.join('\n')).toContain(says);
    }
    expect(mockApiRequest).not.toHaveBeenCalled();
  });

  it('draws layers on a map picture', () => {
    expect(mapPictureRequest([], { layer: ['flood-zones', 'hospitals'], center: '27.95,-82.46', zoom: '13' })).toEqual({
      layers: ['flood-zones', 'hospitals'],
      view: { latitude: 27.95, longitude: -82.46, zoom: 13 },
      formats: ['png'],
    });
  });
});

describe('dm map export', () => {
  const area = '-82.6,27.8,-82.3,28.1';
  let folder: string;
  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), 'dm-map-'));
  });
  afterEach(() => rmSync(folder, { recursive: true, force: true }));

  it('saves a layer as GeoJSON and says who to credit and that there is more', async () => {
    const file = { type: 'FeatureCollection', features: [{ type: 'Feature' }], credit: 'FEMA', has_more: true };
    mockApiRequest.mockResolvedValue(Response.json(file));
    const out = join(folder, 'zones.geojson');
    await mapExport('flood-zones', { bounds: area, out });
    expect(asked()).toBe('/map/layers/flood-zones/geojson?west=-82.6&south=27.8&east=-82.3&north=28.1');
    expect(mockApiRequest.mock.calls[0][1]).toMatchObject({ asResponse: true });
    expect(JSON.parse(readFileSync(out, 'utf-8'))).toEqual(file);
    const text = printed.join('\n');
    expect(text).toContain('1 shape');
    expect(text).toContain('FEMA');
    expect(text).toMatch(/smaller area/);
  });

  it('saves an image, byte for byte', async () => {
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 255]);
    mockApiRequest.mockResolvedValue(new Response(png, { headers: { 'X-Map-Layer-Credit': 'US Geological Survey', 'X-Map-Layer-Has-More': 'true' } }));
    const out = join(folder, 'terrain.png');
    await mapExport('terrain', { bounds: area, image: true, sharp: true, width: '800', out, json: true });
    expect(asked()).toContain('/map/layers/terrain/image?');
    expect(asked()).toContain('width=800&scale=2');
    expect(readFileSync(out)).toEqual(png);
    expect(mockPrintJson).toHaveBeenCalledWith({
      data: { path: out, credit: 'US Geological Survey', shapes: null, has_more: true },
    });
  });

  it('asks for the area first, and refuses what does not fit', async () => {
    await expect(mapExport('flood-zones', {})).rejects.toThrow('exit 1');
    await expect(mapExport('flood-zones', { bounds: '1,2,3' })).rejects.toThrow('exit 1');
    await expect(mapExport('flood-zones', { bounds: area, sharp: true })).rejects.toThrow('exit 1');
    await expect(mapExport('flood-zones', { bounds: area, width: '10' })).rejects.toThrow('exit 1');
    await expect(mapExport('flood-zones', { bounds: area, out: join(folder, 'none', 'a.geojson') })).rejects.toThrow('exit 1');
    expect(mockApiRequest).not.toHaveBeenCalled();
  });
});
