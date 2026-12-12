import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import sharp from 'sharp';
import { CANVAS_RATIOS, powerPointSize } from '../web/canvas-limits.js';

const execute = promisify(execFile);

test('PowerPoint export preserves slide dimensions, order, and native layers and rasterizes complex effects', {timeout: 60000}, async () => {
  const home = await fs.mkdtemp(path.join(os.tmpdir(), 'studio-powerpoint-export-'));
  process.env.CONTENT_STUDIO_HOME = home;
  const { action } = await import('../server/service.js');
  const { loadProject, writeProject, projectDir } = await import('../server/store.js');
  const { localPython } = await import('../server/local-extractor.js');
  try {
    const created = await action('canvas_new', { title: 'Export check' });
    const project = await loadProject(created.id);
    const image = path.join(projectDir(project.id), 'sample.png');
    await sharp({ create: { width: 180, height: 100, channels: 3, background: '#264ec5' } }).png().toFile(image);
    project.sources = [{ id: 'source-1', title: 'Source', content: 'A test fixture', images: [image] }];
    const base = project.draft.slides[0];
    const layers = text => [
      { id: 'rounded', type: 'Rect', left: 20, top: 30, width: 400, height: 280, rx: 30, ry: 30, fill: '#2244aa' },
      { id: 'rectangle', type: 'Rect', left: 330, top: 55, width: 400, height: 66, fill: '#bee898' },
      { id: 'title', type: 'Textbox', left: 330, top: 150, width: 520, height: 150, fontFamily: 'Arial', fontSize: 64, text, fill: '#202125' },
      { id: 'image', type: 'Image', left: 330, top: 400, width: 140, height: 80, cropX: 20, cropY: 10, assetRef: { kind: 'source', sourceId: 'source-1' } },
    ];
    const python = await localPython(['pptx']);
    for (const [width, height] of [[1920, 1080], [1080, 810], [1080, 1080], [1080, 1440]]) {
      project.draft.slides = ['First page', 'Second page'].map(text => ({ ...base,
        canvas: { version: 1, width, height, background: '#faf5ea', objects: layers(text) },
      }));
      await writeProject(project);
      const latest = await action('save_pptx', { id: project.id, revision: project.revision });
      await execute(python, ['-c', `
import io, sys
from PIL import Image
from pptx import Presentation
from pptx.enum.shapes import MSO_SHAPE_TYPE
deck = Presentation(sys.argv[1])
w, h = map(int, sys.argv[2:4])
assert deck.slide_width * h == deck.slide_height * w
assert len(deck.slides) == 2
for slide, title in zip(deck.slides, ('First page', 'Second page')):
    effects, rectangle, text, picture = slide.shapes
    assert effects.shape_type == MSO_SHAPE_TYPE.PICTURE
    assert Image.open(io.BytesIO(effects.image.blob)).getpixel((900, 700))[3] == 0
    assert rectangle.shape_type == MSO_SHAPE_TYPE.AUTO_SHAPE
    assert text.text == title
    assert picture.shape_type == MSO_SHAPE_TYPE.PICTURE
    assert abs(picture.crop_left - 20/180) < 0.001
    assert abs(picture.crop_bottom - 0.1) < 0.001
`, latest.pptxExportPath, String(width), String(height)]);
      project.revision = latest.revision;
    }
  } finally {
    await fs.rm(home, { recursive: true, force: true });
  }
});

test('PowerPoint sizing preserves all canvas presets and rejects mixed ratios', () => {
  for (const [width, height] of Object.values(CANVAS_RATIOS)) {
    const size = powerPointSize([{canvas:{width,height}}]);
    assert.equal(size.width * height, size.height * width);
  }
  assert.equal(powerPointSize([{canvas:{width:1080,height:1080}}, {canvas:{width:1080,height:1440}}]), null);
});
