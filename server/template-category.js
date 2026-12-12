// Older catalogues and saved templates use translated category names.
const legacyTemplateCategories=new Map([['\u77e5\u8bc6\u5e72\u8d27','educational'], ['\u7f16\u8f91\u6587\u827a','editorial'], ['\u751f\u6d3b\u8bb0\u5f55','lifestyle'], ['\u9192\u76ee\u6d77\u62a5','bold_posters']]);

export function templateCategoryId(value) {
  return legacyTemplateCategories.get(value) ?? value;
}
