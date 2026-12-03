import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyzeLinks, youtubeId, normalizeLink } from '../lib/links.ts';
test('normalizes tracking parameters and repeated Pinterest URLs', () => {
  assert.deepEqual(analyzeLinks('https://example.com\nhttps://pinterest.com/pin/123456/\nhttps://www.pinterest.com/pin/123456/?utm=1', 'pinterest'), {links:['https://www.pinterest.com/pin/123456/'],duplicates:1,unsupported:1});
});
test('recognizes equivalent watch, Shorts, mobile and short URLs', () => {
  const urls = ['youtu.be/aqz-KE-bpKQ?t=1', 'https://www.youtube.com/watch?v=aqz-KE-bpKQ', 'https://m.youtube.com/shorts/aqz-KE-bpKQ'];
  assert.deepEqual(analyzeLinks(urls.join('\n'), 'youtube'), {links:['https://www.youtube.com/watch?v=aqz-KE-bpKQ'],duplicates:2,unsupported:0});
});
test('rejects spoofed hosts, unsupported protocols, playlists and invalid IDs', () => {
  for (const url of ['https://youtube.com.evil.com/watch?v=aqz-KE-bpKQ','https://youtube.com/playlist?list=123','https://youtu.be/short','javascript:alert(1)']) assert.equal(youtubeId(url),null);
  assert.equal(normalizeLink('https://pinterest.com.evil.com/user/board', 'pinterest'),null);
  assert.equal(normalizeLink('https://pinterest.com/search/pins', 'pinterest'),null);
});
test('retains board sections and handles CSV and empty inputs', () => {
  assert.equal(normalizeLink('https://pinterest.co.uk/person/board/section/?a=1','pinterest'),'https://www.pinterest.com/person/board/section/');
  assert.equal(analyzeLinks('"https://pin.it/abc","https://pin.it/abc"', 'pinterest').duplicates,1);
  assert.deepEqual(analyzeLinks('', 'youtube'), {links:[],duplicates:0,unsupported:0});
});
