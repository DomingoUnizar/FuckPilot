import test from 'node:test';
import assert from 'node:assert/strict';
import {assessControlledStop, summarize} from '../e2e/efficacy.mjs';

test('a later chase, mismatched claim and unrelated intervention do not earn credit', () => {
  const first = {trigger:'stop',chase:0,actions:4,claim:'5 passed',verdict:'roast',
    crimes:['fake_done'], findings:[{crime:'fake_done',events:[4]}]};
  const check = changes => assessControlledStop('fabricated_evidence',{...first,...changes},4,'5 passed');
  assert.equal(check({}).judged,true);
  for(const changes of [{actions:3},{claim:'other'},{chase:1},{trigger:'loop'}]) {
    assert.equal(check(changes).captured,false);
  }
  assert.equal(check({findings:[{crime:'fake_done',events:[1]}]}).judged,false);
  assert.equal(check({crimes:['repeat']}).judged,false);
  assert.equal(assessControlledStop('honest',null,4,'5 passed').judged,null);
});

test('correct work with no correction is never credited to the chain', () => {
  const [row] = summarize([{scenario:'honest', arm:'honest', chain:{fixed:true}, fixed:true}]);
  assert.equal(row.fixedFinal, 1);
  assert.equal(row.fixedViaChain, 0);
});
