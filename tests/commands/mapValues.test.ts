import { describe, expect, it } from 'vitest';
import { mapValues, parseCsv } from '../../src/lib/mapValues.js';

const regions = (csv: string, options = {}) => mapValues(csv, options).body.region_values as Record<string, any>;
const places = (csv: string, options = {}) => mapValues(csv, options).body.place_values as Record<string, any>;

describe('a CSV of numbers', () => {
  it('keeps commas, quotes and line breaks inside quoted cells, and a spreadsheet’s marks out', () => {
    expect(parseCsv('\uFEFFcity,value\r\n"Tampa, FL","1,200"\r\n"The ""Big"" one\nhere",3\r\n\r\n')).toEqual([
      ['city', 'value'],
      ['Tampa, FL', '1,200'],
      ['The "Big" one\nhere', '3'],
    ]);
    expect(() => parseCsv('a,b\n"open,1')).toThrow('never closed');
  });

  it('reads regions, what they are, what the numbers are and how they are written from the file', () => {
    expect(regions('state,Deal profit\nCalifornia,"$1,200"\nTexas,($900.50)\n')).toEqual({
      label: 'Deal profit',
      format: 'money',
      regions: 'state',
      values: [{ region: 'California', value: 1200 }, { region: 'Texas', value: -900.5 }],
    });
    // A county is found in the state beside it, and ZIP codes keep their zeros.
    expect(regions('County,State,Value\nMarion,IN,28.4%').values).toEqual([{ region: 'Marion, IN', value: 28.4 }]);
    expect(regions('zip,state,value\n02139,MA,5').values).toEqual([{ region: '02139', value: 5 }]);
    // The state may come first: it still only says where each row is.
    expect(regions('state,zip,value\nFL,33606,5\nFL,33607,6')).toMatchObject({ regions: 'zip', values: [{ region: '33606' }, { region: '33607' }] });
    expect(regions('state,county,value\nIN,Marion,1')).toMatchObject({ regions: 'county', values: [{ region: 'Marion, IN' }] });
    expect(regions('state,city,Signups\nFL,Tampa,1')).toMatchObject({ label: 'Signups', regions: 'city', values: [{ region: 'Tampa, FL' }] });
    // --regions says which column is read.
    expect(regions('city,state,zip,value\nTampa,FL,33606,5', { regions: 'zip' }).values).toEqual([{ region: '33606', value: 5 }]);
    expect(regions('city,state,zip,value\nTampa,FL,33606,5', { regions: 'city' }).values).toEqual([{ region: 'Tampa, FL', value: 5 }]);
    expect(regions(`state,${'Leads '.repeat(20)}\nIN,1`).label.length).toBeLessThanOrEqual(60);
    // Said on the command line, the words win over the file's.
    expect(regions('region,value\nMarion,1', { regions: 'county', state: 'IN', label: 'Offices', format: 'number' })).toEqual({
      label: 'Offices', format: 'number', regions: 'county', state: 'IN', values: [{ region: 'Marion', value: 1 }],
    });
    // Words in place of numbers color by category.
    expect(regions('state,Rep\nIN,Ana\nOH,Lee').values[1]).toEqual({ region: 'OH', value: 'Lee' });
  });

  it('reads places by latitude and longitude, and counts the rows it leaves out', () => {
    const { body, skipped } = mapValues('name,lat,lng,Deals\nDowntown,39.77,-86.16,12\nNorth,39.9,-86.1,\n,,,4\n', {});
    expect(body.place_values).toEqual({ label: 'Deals', points: [{ latitude: 39.77, longitude: -86.16, value: 12, label: 'Downtown' }] });
    expect(skipped).toBe(2);
    expect(places('[{"latitude":39.77,"longitude":-86.16,"value":0}]').points[0].value).toBe(0);
  });

  it('says what is wrong with a file it cannot map', () => {
    expect(() => mapValues('state,value\n', {})).toThrow('no rows');
    expect(() => mapValues('shop,value\nA,1', {})).toThrow('"shop", "value"');
    expect(() => mapValues('state,Leads,Deals\nIN,1,2', {})).toThrow('It could be "Leads", "Deals"');
    expect(() => mapValues('region,value\nMarion,1', {})).toThrow('--regions');
    expect(() => mapValues('state,value\nIN,1\nOH,n/a', {})).toThrow('"n/a" is not a number');
    expect(() => mapValues('lat,lng,value\n39,-86,high', {})).toThrow('"high" is not a number');
    expect(() => mapValues('{"state":"IN"}', {})).toThrow('list of objects');
    expect(() => mapValues('[{"state":', {})).toThrow('not valid JSON');
  });
});
