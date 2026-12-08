import { extract, jsonPath } from '../extract';

describe('local parsing', () => {
  const json = JSON.stringify({ data: { token: 'abc', items: [{ id: 1, name: 'a' }, { id: 2, name: 'b' }] }, 'x-y': 3 });
  it('JSONPath: keys, indexes, wildcards and recursive keys', () => {
    expect(extract(json, '$.data.token')).toEqual(['abc']);
    expect(extract(json, '$.data.items[1].name')).toEqual(['b']);
    expect(extract(json, '$.data.items[*].id')).toEqual(['1', '2']);
    expect(extract(json, '$..name')).toEqual(['a', 'b']);
    expect(extract(json, "$['x-y']")).toEqual(['3']);
    expect(extract(json, '$.nope')).toEqual([]);
    expect(jsonPath({ a: [1] }, 'a')).toEqual([]);
  });
  const xml = '<?xml version="1.0"?><root xmlns:u="urn:x"><device><friendlyName>Sala &amp; TV</friendlyName><serviceList><service id="a"><controlURL>/a</controlURL></service><service id="b"><controlURL>/b</controlURL></service></serviceList></device><!-- c --><v><![CDATA[<raw>]]></v></root>';
  it('XPath: paths, deep, index, attribute filters, attributes and text()', () => {
    expect(extract(xml, '/root/device/friendlyName')).toEqual(['Sala & TV']);
    expect(extract(xml, '//controlURL')).toEqual(['/a', '/b']);
    expect(extract(xml, '//service[2]/controlURL')).toEqual(['/b']);
    expect(extract(xml, "//service[@id='b']/controlURL/text()")).toEqual(['/b']);
    expect(extract(xml, '//service/@id')).toEqual(['a', 'b']);
    expect(extract(xml, '//v')).toEqual(['<raw>']);
    expect(extract(xml, '//nada')).toEqual([]);
  });
  it('returns nothing for bad input', () => {
    expect(extract('not json', '$.a')).toEqual([]);
    expect(extract('x', 'a.b')).toEqual([]);
  });
});
