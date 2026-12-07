import test from 'node:test';
import assert from 'node:assert/strict';
import {artworkPlan} from '../cloud/artwork-plan.js';

test('search plans require a quoted author direction, including when rebuilding legacy outlines',()=>{
  const search={mode:'search',query:'Shanghai skyline',fallback:'Shanghai'};
  const brief='查一下外滩的历史，做一篇图文并茂的帖子，封面用摄影风格。';
  const authorVisual='第 2 页请上网找一张历史照片。';
  const generated={mode:'generate',prompt:'Shanghai skyline'};
  assert.deepEqual(artworkPlan(search,[brief]),generated);
  const directed={...search,searchRequest:'上网找一张历史照片'};
  assert.deepEqual(artworkPlan(directed,[brief]),generated);
  assert.deepEqual(artworkPlan(directed,[brief,authorVisual]),directed);
});
