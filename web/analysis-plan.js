// Shared by the browser and server. These are limits for each model call,
// never limits on how many materials the user may collect or select.
export const analysisLimits = Object.freeze({ sources: 80, images: 8, characters: 120000, materialCharacters: 112000, unitCharacters: 20000, readingUnits: 32 });

export function analysisImageKeys(source) {
  return (source.images || []).map((image, index) => source.origin?.imagePaths?.[index] || (typeof image === "string" ? image : `${source.id}:${index}`));
}
export function analysisOrigin(source) {
  const origin = source.origin || {};
  return origin.url ? { url: origin.url, title: origin.title, publishedAt: origin.publishedAt, readStatus: origin.readStatus }
    : { path: origin.path, page: origin.page, slide: origin.slide, sheet: origin.sheet, rows: origin.rows, packageName: origin.packageName };
}
export function analysisRecord(source) {
  return { id: source.id, title: source.title, category: source.category, origin: analysisOrigin(source), content: source.content || "", images: (source.images || []).map((_, index) => index + 1) };
}
export function analysisUnits(sources) {
  const units = [];
  for (const source of sources) {
    const text = source.content || "", images = source.images || [], keys = analysisImageKeys(source);
    const textParts = Math.max(1, Math.ceil(text.length / analysisLimits.unitCharacters));
    const imageParts = Math.max(1, Math.ceil(images.length / analysisLimits.images));
    const count = Math.max(textParts, imageParts);
    for (let index = 0; index < count; index++) {
      const start = Math.min(index * analysisLimits.unitCharacters, text.length), end = Math.min(start + analysisLimits.unitCharacters, text.length);
      const pictureStart = index * analysisLimits.images;
      units.push({
        id: `${source.id}:part:${index + 1}`, sourceId: source.id, title: source.title, category: source.category,
        origin: analysisOrigin(source), materialKey: source.origin?.url || source.origin?.path || source.id,
        content: text.slice(start, end), start, end, part: index + 1, parts: count,
        images: images.slice(pictureStart, pictureStart + analysisLimits.images), imageKeys: keys.slice(pictureStart, pictureStart + analysisLimits.images),
      });
    }
  }
  return units;
}
export function analysisUnitRecord(unit) {
  return { unitId: unit.id, sourceId: unit.sourceId, title: unit.title, origin: unit.origin, start: unit.start, end: unit.end, part: unit.part, parts: unit.parts, content: unit.content, images: unit.images.map((_, index) => index + 1) };
}
export function analysisMetrics(source) {
  return {
    textCharacters: (source.content || "").length,
    recordCharacters: JSON.stringify(analysisRecord(source)).length,
    parts: analysisUnits([source]).map((unit) => ({ characters: JSON.stringify(analysisUnitRecord(unit)).length + 1, imageKeys: unit.imageKeys })),
  };
}
export function analysisPlan(allSources, selectedIds) {
  const selected = new Set(selectedIds || []);
  const sources = allSources.filter((source) => selected.has(source.id) && !source.archived);
  const known = new Set(sources.map((source) => source.id));
  const errors = [];
  if (!sources.length) errors.push("analysis_requires_a_source");
  if ([...selected].some((id) => !known.has(id))) errors.push("analysis_source_selection_changed");
  const metrics = sources.map((source) => source.analysisMetrics || analysisMetrics(source));
  const textCharacters = metrics.reduce((sum, item) => sum + item.textCharacters, 0);
  const characters = 2 + metrics.reduce((sum, item) => sum + item.recordCharacters + 1, 0);
  const imageCount = new Set(sources.flatMap(analysisImageKeys)).size;
  const direct = sources.length <= analysisLimits.sources && imageCount <= analysisLimits.images && characters <= analysisLimits.materialCharacters;
  const groups = new Set();
  sources.forEach((source, index) => {
    if (!metrics[index].textCharacters && !(source.images || []).length) errors.push("analysis_source_has_no_readable_content");
    const key = source.origin?.url || source.origin?.path || source.id;
    groups.add(key);
  });
  let batches = 0, units = 0, size = 2, count = 0, images = new Set();
  for (const part of metrics.flatMap((item) => item.parts)) {
    units++;
    const nextImages = new Set([...images, ...part.imageKeys]);
    if (part.characters + 2 > analysisLimits.materialCharacters || part.imageKeys.length > analysisLimits.images) errors.push("analysis_source_metadata_too_large");
    if (count && (size + part.characters > analysisLimits.materialCharacters || count >= analysisLimits.readingUnits || nextImages.size > analysisLimits.images)) {
      batches++; size = 2; count = 0; images = new Set();
    }
    size += part.characters; count++;
    for (const image of part.imageKeys) images.add(image);
  }
  if (count) batches++;
  return {
    valid: !errors.length, errors: [...new Set(errors)], strategy: direct ? "direct" : "batched",
    sourceCount: sources.length, materialCount: groups.size, textCharacters, serializedCharacters: characters,
    imageCount, unitCount: units, batchCount: sources.length ? direct ? 1 : batches : 0,
    message: !sources.length ? "analysis_add_sources_to_begin" : direct ? "analysis_sources_ready_for_direct_reading" : "analysis_sources_will_be_read_in_batches",
    ...(sources.length && !direct ? { messageValues: { count: groups.size } } : {}),
  };
}
