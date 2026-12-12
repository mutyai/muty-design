import sharp from 'sharp';
import {launchRenderBrowser} from './runtime-dependencies.js';

export async function encodeAnimation(frames,width,height,delay) {
  return sharp(Buffer.concat(frames),{raw:{width,height:height*frames.length,channels:4,pageHeight:height}})
    .webp({quality:82,loop:0,delay}).toBuffer();
}

export async function renderAnimatedSvg(bytes,width,height) {
  const svg=bytes.toString('utf8');
  if(/<script|<foreignObject|\son\w+=|\b(?:xlink:)?href=["'](?!#)|url\(\s*["']?(?!#)/i.test(svg.replace(/url\(#[-\w]+\)/g,'')))throw Error('unsupported_animated_svg');
  const seconds=[...svg.matchAll(/\bdur=["'](\d*\.?\d+)(ms|s)["']/g)].map(([,n,unit])=>Number(n)/(unit==='ms'?1000:1));
  const duration=Math.min(10,Math.max(1,...seconds));
  const frameCount=Math.ceil(duration*12), delay=Math.round(duration*1000/frameCount);
  const browser=await launchRenderBrowser();
  try {
    const page=await browser.newPage({viewport:{width,height},deviceScaleFactor:1});
    await page.route('**/*',route=>route.abort());
    await page.setContent('<style>body{margin:0}svg{display:block;width:100vw;height:100vh}</style>'+svg);
    const element=page.locator('svg').first(),frames=[];
    for(let i=0;i<frameCount;i++){
      await element.evaluate((node,time)=>{node.pauseAnimations();node.setCurrentTime(time);},i*delay/1000);
      frames.push(await sharp(await element.screenshot({omitBackground:true})).ensureAlpha().raw().toBuffer());
    }
    return await encodeAnimation(frames,width,height,Array(frameCount).fill(delay));
  }finally{await browser.close();}
}
