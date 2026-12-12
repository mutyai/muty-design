import test from 'node:test';
import assert from 'node:assert/strict';
import {artworkPlan} from '../cloud/artwork-plan.js';

test('search plans require a quoted author direction, including when rebuilding legacy outlines',()=>{
  const search={mode:'search',query:'Shanghai skyline',fallback:'Shanghai'};
  const brief='Research the history of the Bund and create an illustrated post with a photographic cover.';
  const authorVisual='Search the web for a historical photo for page 2.';
  const generated={mode:'generate',prompt:'Shanghai skyline'};
  assert.deepEqual(artworkPlan(search,[brief]),generated);
  const directed={...search,searchRequest:'Search the web for a historical photo'};
  assert.deepEqual(artworkPlan(directed,[brief]),generated);
  assert.deepEqual(artworkPlan(directed,[brief,authorVisual]),directed);
});
