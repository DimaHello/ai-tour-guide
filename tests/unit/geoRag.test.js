import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseWikipediaGeoSearch,
  parseOverpassElements,
  fetchNearbyFacts,
  formatRagContextForPrompt,
} from '../../src/services/geoRag.js';

test('parseWikipediaGeoSearch merges titles and extracts', () => {
  const geo = {
    query: {
      geosearch: [
        { pageid: 101, title: 'Красная площадь', dist: 12.4, lat: 55.7539, lon: 37.6208 },
      ],
    },
  };
  const extracts = {
    query: {
      pages: {
        101: { pageid: 101, extract: 'Главная площадь Москвы.\n Исторический центр.' },
      },
    },
  };
  const items = parseWikipediaGeoSearch(geo, extracts);
  assert.equal(items.length, 1);
  assert.equal(items[0].name, 'Красная площадь');
  assert.equal(items[0].source, 'Wikipedia');
  assert.equal(items[0].distanceM, 12);
  assert.equal(items[0].summary, 'Главная площадь Москвы. Исторический центр.');
});

test('parseOverpassElements extracts named monuments sorted by distance', () => {
  const data = {
    elements: [
      {
        type: 'way',
        center: { lat: 55.7525, lon: 37.6231 },
        tags: { 'name:ru': 'Храм Василия Блаженного', tourism: 'attraction', start_date: '1561' },
      },
      {
        type: 'node',
        lat: 55.7539,
        lon: 37.6209,
        tags: { name: 'Спасская башня', historic: 'monument' },
      },
    ],
  };
  const items = parseOverpassElements(data, 55.7539, 37.6208);
  assert.equal(items.length, 2);
  assert.equal(items[0].name, 'Спасская башня');
  assert.equal(items[0].source, 'OSM');
  assert.ok(items[1].summary.includes('1561'));
});

test('fetchNearbyFacts tolerates upstream failures and formats fallback cleanly', async () => {
  const failingFetch = async () => { throw new Error('timeout'); };
  const res = await fetchNearbyFacts({
    lat: 55.7539,
    lon: 37.6208,
    lang: 'ru',
    fetchImpl: failingFetch,
  });
  assert.deepEqual(res.landmarks, []);
  const ctx = formatRagContextForPrompt(res.landmarks, 'ru');
  assert.ok(ctx.includes('не найдены'));
});
