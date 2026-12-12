import {quickDesignFixture} from './quick-design-fixture.js';
// Same three pages and full copy. A watercolor hero plus independent hand-drawn
// vector illustrations avoids asking ImageGen to redraw the same laptop seven times.
export const efficientDesignFixture=structuredClone(quickDesignFixture);
efficientDesignFixture.style.nativeIcons=true;
efficientDesignFixture.style.artwork='Delicate hand-painted watercolor with translucent washes on warm textured cream paper. A realistic silver MacBook, coffee, plants, and a notebook, with soft warm shadows and pale blue and green accents.';
for(const page of efficientDesignFixture.pages)for(const block of page.blocks)block.imageBrief='';
