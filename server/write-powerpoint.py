import json
import math
import re
import sys
from pathlib import Path

from pptx import Presentation
from pptx.dml.color import RGBColor
from pptx.enum.shapes import MSO_SHAPE
from pptx.enum.text import MSO_ANCHOR, MSO_AUTO_SIZE, PP_ALIGN
from pptx.oxml.xmlchemy import OxmlElement
from pptx.util import Emu


def xml_text(value, soft_breaks=False):
    # DrawingML cannot store control characters accepted by the canvas editor.
    value = re.sub(r"[\x00-\x08\x0c\x0e-\x1f\ud800-\udfff\ufffe\uffff]", "", value)
    return value if soft_breaks else value.replace('\v', '')


def rgb(value):
    hex_code = value[1:]
    if len(hex_code) == 3:
        hex_code = ''.join(ch * 2 for ch in hex_code)
    return RGBColor.from_string(hex_code.upper())


def position(layer, unit):
    width = layer['width'] * layer['scaleX']
    height = layer['height'] * layer['scaleY']
    dx = width * {'left': 0.5, 'center': 0, 'right': -0.5}[layer['originX']]
    dy = height * {'top': 0.5, 'center': 0, 'bottom': -0.5}[layer['originY']]
    angle = math.radians(layer['angle'])
    left = layer['left'] + dx * math.cos(angle) - dy * math.sin(angle) - width / 2
    top = layer['top'] + dx * math.sin(angle) + dy * math.cos(angle) - height / 2
    return tuple(round(value * unit) for value in (left, top, width, height))


def add_text(slide, layer, bounds, unit):
    left, top, width, height = bounds
    font_size = layer['fontSize'] * layer['scaleY'] * unit
    # Align the first baseline with the canvas text origin.
    baseline_shift = font_size * 0.28
    angle = math.radians(layer['angle'])
    shape = slide.shapes.add_textbox(left + round(baseline_shift * math.sin(angle)),
                                    top - round(baseline_shift * math.cos(angle)), width, height)
    text_frame = shape.text_frame
    text_frame.margin_top = text_frame.margin_bottom = 0
    text_frame.margin_left = text_frame.margin_right = 0
    text_frame.vertical_anchor = MSO_ANCHOR.TOP
    text_frame.auto_size = MSO_AUTO_SIZE.NONE
    text_frame.word_wrap = False
    text_frame.text = xml_text(layer['text'], soft_breaks=True).replace('\r', '')
    alignment = {'left': PP_ALIGN.LEFT, 'center': PP_ALIGN.CENTER,
                 'right': PP_ALIGN.RIGHT, 'justify': PP_ALIGN.JUSTIFY}
    for paragraph in text_frame.paragraphs:
        paragraph.alignment = alignment[layer['textAlign']]
        paragraph.space_before = paragraph.space_after = 0
        paragraph.line_spacing = Emu(round(font_size * 1.13 * layer['lineHeight']))
        font = paragraph.font
        font.name = layer['fontFamily']
        font.size = max(12700, round(font_size))
        for script in ('a:ea', 'a:cs'):
            face = OxmlElement(script)
            face.set('typeface', layer['fontFamily'])
            font._rPr.append(face)
        weight = layer['fontWeight']
        font.bold = weight == 'bold' or (isinstance(weight, int) and weight >= 600)
        font.italic = layer['fontStyle'] == 'italic'
        font.underline = layer['underline']
        font.color.rgb = rgb(layer['fill'])
    return shape


def add_layer(slide, layer, presentation, unit):
    if 'raster' in layer:
        slide.shapes.add_picture(layer['raster'], 0, 0, presentation.slide_width, presentation.slide_height)
        return
    bounds = position(layer, unit)
    if layer['type'] == 'Image':
        asset = layer['asset']
        shape = slide.shapes.add_picture(asset['file'], *bounds)
        shape.crop_left = layer['cropX'] / asset['width']
        shape.crop_top = layer['cropY'] / asset['height']
        shape.crop_right = max(0, 1 - (layer['cropX'] + layer['width']) / asset['width'])
        shape.crop_bottom = max(0, 1 - (layer['cropY'] + layer['height']) / asset['height'])
    elif layer['type'] in ('Rect', 'Circle'):
        kind = MSO_SHAPE.RECTANGLE if layer['type'] == 'Rect' else MSO_SHAPE.OVAL
        shape = slide.shapes.add_shape(kind, *bounds)
        shape.fill.solid()
        shape.fill.fore_color.rgb = rgb(layer['fill'])
        shape.line.fill.background()
    else:
        shape = add_text(slide, layer, bounds, unit)
    shape.name = xml_text(layer['name'])
    shape.rotation = layer['angle'] % 360


def main(manifest, output):
    data = json.loads(Path(manifest).read_text(encoding='utf-8'))
    presentation = Presentation()
    presentation.slide_width = Emu(data['size']['width'])
    presentation.slide_height = Emu(data['size']['height'])
    size_node = presentation._element.find('{http://schemas.openxmlformats.org/presentationml/2006/main}sldSz')
    size_node.set('type', 'custom')
    presentation.core_properties.title = xml_text(data['title'])
    for page in data['slides']:
        slide = presentation.slides.add_slide(presentation.slide_layouts[6])
        if page['background'] != 'transparent':
            slide.background.fill.solid()
            slide.background.fill.fore_color.rgb = rgb(page['background'])
        unit = presentation.slide_width / page['width']
        for layer in page['layers']:
            add_layer(slide, layer, presentation, unit)
    presentation.save(output)


if __name__ == '__main__':
    main(*sys.argv[1:])
