import english from '../../web/locales/public-design/en.json' with {type:'json'};
import chinese from '../../web/locales/public-design/zh-CN.json' with {type:'json'};

const copy = {en:english, 'zh-CN':chinese};
export const locales = Object.fromEntries(Object.entries(copy).map(([locale, value])=>[locale, value.labels]));
export const pages = Object.fromEntries(Object.keys(english.pages).map(page=>[
  page, Object.fromEntries(Object.entries(copy).map(([locale, value])=>[locale, value.pages[page]])),
]));
export const socialChannels = [
  {
    "name": "Instagram",
    "ratios": "4:5 · 1:1 · 9:16"
  },
  {
    "name": "LinkedIn",
    "ratios": "4:5 · 1:1 · 16:9"
  },
  {
    "name": "TikTok",
    "ratios": "9:16 · 1:1"
  },
  {
    "name": "YouTube",
    "ratios": "16:9 · 9:16 · 1:1"
  },
  {
    "name": "Facebook",
    "ratios": "4:5 · 1:1 · 16:9 · 9:16"
  },
  {
    "name": "Pinterest",
    "ratios": "2:3 · 1:1 · 9:16"
  },
  {
    "name": "X",
    "ratios": "16:9 · 1:1 · 4:5"
  },
  {
    "name": "WhatsApp",
    "ratios": "9:16 · 1:1"
  },
  {
    "name": "Xiaohongshu (RED)",
    "ratios": "3:4 · 1:1 · 2:3"
  },
  {
    "name": "Douyin",
    "ratios": "9:16 · 3:4"
  },
  {
    "name": "WeChat",
    "ratios": "2.35:1 · 1:1 · 4:3"
  },
  {
    "name": "Bilibili",
    "ratios": "4:3 · 16:9 · 1:1"
  }
].map(({name, ratios})=>({
  name, ratios, zhName:chinese.channels[name].name, en:english.channels[name].description, zh:chinese.channels[name].description,
}));

export function publicPath(page, locale) {
  const prefix = locale === 'zh-CN' ? '/zh' : '';
  if (page === 'overview') return prefix || '/about';
  return prefix + (page === 'social' ? '/social-media-post-maker' : '/canvas-editor');
}
