import {quickDesignFixture} from './quick-design-fixture.js';
// Same three pages and full copy. A watercolor hero plus independent hand-drawn
// vector illustrations avoids asking ImageGen to redraw the same laptop seven times.
export const efficientDesignFixture=structuredClone(quickDesignFixture);
efficientDesignFixture.style.nativeIcons=true;
efficientDesignFixture.style.artwork='细腻自然水彩手绘，半透明晕染，温暖奶油纸张颗粒，精致真实的银色MacBook、咖啡、绿植和笔记本，柔和暖色阴影，浅蓝与浅绿点缀';
for(const page of efficientDesignFixture.pages)for(const block of page.blocks)block.imageBrief='';
