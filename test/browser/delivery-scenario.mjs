// Read actual sanitized output from e2e:delivery. This creates only runner
// assertions, never a response fixture or a copy of the user's installation.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const dir = path.resolve(process.argv[2]);
const raw = fs.readFileSync(path.join(dir, 'state.json'), 'utf8');
const state = JSON.parse(raw);
assert.equal(state.snapshot.redacted, true);
assert.doesNotMatch(raw, /Command failed:|language_server\.exe|--as-user|[A-Z]:\\\\Users\\\\/i);
const record = state.recent.find(r => r.verdict === 'roast');
const failed = record.deliveryStatus === 'failed';
assert.ok(failed || record.deliveryStatus === 'confirmed');
if (failed) {
  assert.ok(record.diagnostic?.code);
  assert.ok(!record.message && !record.roast && !record.deliveredAt);
}
const steps = action => [
  { action: 'assertVisible', selector: '#banner' },
  { action: 'assertText', selector: '#top-anger', text: state.anger.level + '%' },
  { action: 'assertText', selector: '#s-anger', text: state.anger.level + '%' },
  { action: 'assertText', selector: '#s-today', text: String(state.stats.today.delivered) },
  { action: 'assertText', selector: '#s-typed', text: failed ? '0' : String(state.stats.today.charsSaved) },
  { action: 'assertText', selector: '#preview', text: failed ? '暂无已确认送达的代骂' : '最近送达' },
  ...(failed ? [
    { action: 'assertText', selector: '#delivery-notice', text: '消息发送失败' },
    { action, selector: '#delivery-notice summary' },
    { action: 'assertText', selector: '#delivery-notice code', text: record.diagnostic.code },
  ] : [
    { action: 'assertVisible', selector: '#preview .text' },
    { action, selector: '[data-tab-btn=moments]' },
    { action: 'assertText', selector: '#report-roasts-val', text: String(state.dailyReport.roasts) + ' 次' },
    { action, selector: '[data-tab-btn=overview]' },
    { action: 'assertText', selector: '#preview .caption', text: '最近送达' },
  ]),
];
const file = dir + '.scenario.json';
fs.writeFileSync(file, JSON.stringify({ desktop: steps('click'), mobile: steps('tap') }, null, 2));
console.log(file);
