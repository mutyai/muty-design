"""Original PPTX fixtures for the editable-template importer and visual QA."""
import sys
from pathlib import Path
from PIL import Image,ImageDraw
from pptx import Presentation
from pptx.util import Inches,Pt
from pptx.dml.color import RGBColor
from pptx.enum.shapes import MSO_SHAPE
from pptx.oxml.xmlchemy import OxmlElement
from pptx.oxml.ns import qn
from copy import deepcopy
root=Path(sys.argv[1]);root.mkdir(parents=True,exist_ok=True)
picture=Image.new('RGB',(600,400),'#d6e4d7');draw=ImageDraw.Draw(picture);draw.ellipse((400,40,510,150),fill='#edc96d');draw.polygon([(0,400),(0,270),(230,80),(500,400)],fill='#7e9f87');draw.polygon([(180,400),(450,150),(600,280),(600,400)],fill='#385d48');picture.save(root/'original-landscape.png')

def text(shapes,value,x,y,w,h,size=26,color='28382f',bold=False):
    box=shapes.add_textbox(Inches(x),Inches(y),Inches(w),Inches(h));box.text_frame.word_wrap=True;box.text_frame.margin_left=0;box.text_frame.margin_right=0;box.text_frame.margin_top=0;box.text_frame.margin_bottom=0
    for i,line in enumerate(value.split('\n')):
        p=box.text_frame.paragraphs[0] if i==0 else box.text_frame.add_paragraph();p.text=line;p.font.size=Pt(size);p.font.name='PingFang SC';p.font.bold=bold;p.font.color.rgb=RGBColor.from_string(color);p.space_after=Pt(0);p.line_spacing=1.15
    return box

def rect(shapes,x,y,w,h,color,rounded=False):
    s=shapes.add_shape(MSO_SHAPE.ROUNDED_RECTANGLE if rounded else MSO_SHAPE.RECTANGLE,Inches(x),Inches(y),Inches(w),Inches(h));s.fill.solid();s.fill.fore_color.rgb=RGBColor.from_string(color);s.line.fill.background();return s

prs=Presentation();prs.slide_width=Inches(7.5);prs.slide_height=Inches(10)
s=prs.slides.add_slide(prs.slide_layouts[6]);s.background.fill.solid();s.background.fill.fore_color.rgb=RGBColor.from_string('FAF5EC')
text(s.shapes,'FIELDNOTES / ORIGINAL',.6,.5,6.3,.5,16,'B85234')
text(s.shapes,'Make your experience clear\nand share your ideas',.6,2,6.3,2.3,40,bold=True)
rect(s.shapes,.6,5.7,6.3,2.5,'EFE4D2',True)
text(s.shapes,'Start with an observation.\nEdit text and shapes independently.',.9,6.15,5.7,1.6,20)
text(s.shapes,'01 / 03',.6,9.2,6.3,.35,12,'8D8275')
s=prs.slides.add_slide(prs.slide_layouts[6]);s.background.fill.solid();s.background.fill.fore_color.rgb=RGBColor.from_string('F3F5EE')
text(s.shapes,'Crop the image within its frame',.6,.8,6.3,1,30,bold=True)
pic=s.shapes.add_picture(str(root/'original-landscape.png'),Inches(.6),Inches(2.2),Inches(6.3),Inches(4.2));pic.crop_left=.12;pic.crop_right=.08;pic.crop_top=.05;pic.crop_bottom=.05
text(s.shapes,'Artwork imports as an editable image.\nAdjust the crop, dimensions and copy.',.6,7.2,6.3,1.6,20)
s=prs.slides.add_slide(prs.slide_layouts[6]);s.background.fill.solid();s.background.fill.fore_color.rgb=RGBColor.from_string('15223B')
text(s.shapes,'GROUP / KEEP EDITABLE',.6,.55,6.3,.6,16,'A7BADB')
group=s.shapes.add_group_shape();rect(group.shapes,.7,2,6.1,5.8,'E5EEFF',True)
text(group.shapes,'Preserve layers\nand groups',1.05,2.55,5.4,1.9,30,bold=True)
text(group.shapes,'Reuse the same design in new projects.\nOpen a group and edit its text after import.',1.05,5.1,5.4,1.9,20)
group.rotation=5
prs.save(root/'original-template-samples.pptx')
wide=Presentation();wide.slide_width=Inches(13.333);wide.slide_height=Inches(7.5);s=wide.slides.add_slide(wide.slide_layouts[6]);text(s.shapes,'A landscape design keeps its ratio',.5,1,12,1,32,bold=True);text(s.shapes,'The design retains its proportions.',.5,3,12,1,24);wide.save(root/'wide-template.pptx')
landscape=Presentation()
landscape.slide_width=Inches(10)
landscape.slide_height=Inches(7.5)
slide=landscape.slides.add_slide(landscape.slide_layouts[6])
text(slide.shapes,'Native landscape',.5,1,9,1,32,bold=True)
text(slide.shapes,'Landscape layouts can be applied directly.',.5,3,9,1,24)
landscape.save(root/'landscape-4-3.pptx')
unsupported=Presentation();s=unsupported.slides.add_slide(unsupported.slide_layouts[6]);text(s.shapes,'Unsupported content gives a warning',.5,.5,8,1,28,bold=True);s.shapes.add_table(2,2,Inches(1),Inches(2),Inches(6),Inches(2));unsupported.save(root/'unsupported-template.pptx')

# Original equivalents of DrawingML constructs observed in Canva's official export.
special=Presentation();special.slide_width=Inches(7.5);special.slide_height=Inches(10);s=special.slides.add_slide(special.slide_layouts[6])
box=text(s.shapes,'\u66ff\u4ee3\u5b57\u4f53\u540e\u4ecd\u80fd\u5b8c\u6574\u9605\u8bfb\u7684\u957f\u6807\u9898',.6,.7,6.3,1.2,50,bold=True)
for p in box.text_frame.paragraphs:p.font.name='Original Test Display Font'
shape=rect(s.shapes,.7,2.7,2.7,2.3,'D19C8A');pr=shape._element.find(qn('p:spPr'));pr.remove(pr.find(qn('a:prstGeom')))
geom=OxmlElement('a:custGeom');lst=OxmlElement('a:pathLst');curve=OxmlElement('a:path');curve.set('w','1000');curve.set('h','1000')
for tag,points in [('moveTo',[(0,1000)]),('lnTo',[(0,400)]),('cubicBezTo',[(200,0),(600,200),(1000,0)]),('lnTo',[(1000,1000)]),('close',[])]:
    segment=OxmlElement('a:'+tag)
    for x,y in points:
        point=OxmlElement('a:pt');point.set('x',str(x));point.set('y',str(y));segment.append(point)
    curve.append(segment)
lst.append(curve);geom.append(lst);pr.append(geom)
picture_shape=s.shapes.add_picture(str(root/'original-landscape.png'),Inches(4),Inches(2.7),Inches(2.7),Inches(2.3))
picture_fill=deepcopy(picture_shape._element.find(qn('p:blipFill')));picture_fill.tag=qn('a:blipFill')
alpha=OxmlElement('a:alphaModFix');alpha.set('amt','50000');picture_fill.find(qn('a:blip')).append(alpha)
filled=rect(s.shapes,4,2.7,2.7,2.3,'FFFFFF');pr=filled._element.find(qn('p:spPr'));pr.remove(pr.find(qn('a:solidFill')));pr.append(picture_fill)
s.shapes._spTree.remove(picture_shape._element)
text(s.shapes,'Paths stay editable and fill images preserve transparency.',.6,6.3,6.3,1.4,24)
special.save(root/'drawingml-template.pptx')

large=Image.new('RGB',(2400,1600),'#cedac8');large_draw=ImageDraw.Draw(large);large_draw.rectangle((1200,0,2400,1600),fill='#41634e');large.save(root/'large-photo.jpg',quality=92)
resized=Presentation();resized.slide_width=Inches(7.5);resized.slide_height=Inches(10);s=resized.slides.add_slide(resized.slide_layouts[6]);text(s.shapes,'Large image scaling preserves crop',.6,.7,6.3,1.2,32)
pic=s.shapes.add_picture(str(root/'large-photo.jpg'),Inches(.7),Inches(3),Inches(6),Inches(4));pic.crop_left=.1;pic.crop_right=.1;pic.crop_top=.05;pic.crop_bottom=.05
resized.save(root/'large-picture-template.pptx')

# A sprite-sheet selection expressed as a stretched picture fill, rather than
# p:pic crop attributes. Include source cropping and an inset rotated fill too.
sprite=Presentation();sprite.slide_width=Inches(7.5);sprite.slide_height=Inches(10)
s=sprite.slides.add_slide(sprite.slide_layouts[6]);text(s.shapes,'Crop preserves the original picture window',.6,.4,6.3,1,30)
for inset in [False,True]:
    picture_shape=s.shapes.add_picture(str(root/'original-landscape.png'),Inches(1),Inches(2),Inches(3),Inches(2))
    picture_fill=deepcopy(picture_shape._element.find(qn('p:blipFill')));picture_fill.tag=qn('a:blipFill')
    source=picture_fill.find(qn('a:srcRect'))
    if source is None:source=OxmlElement('a:srcRect');picture_fill.insert(1,source)
    source.set('l','10000');source.set('r','10000')
    target=picture_fill.find(qn('a:stretch')+'/'+qn('a:fillRect'))
    for key in ['l','t','r','b']:target.set(key,'10000' if inset else '-100000')
    filled=rect(s.shapes,1,6 if inset else 2,3,2,'FFFFFF');filled.name='Inset fill' if inset else 'Sprite fill'
    if inset:filled.rotation=90
    pr=filled._element.find(qn('p:spPr'));pr.remove(pr.find(qn('a:solidFill')));pr.append(picture_fill)
    s.shapes._spTree.remove(picture_shape._element)
sprite.save(root/'sprite-fill-template.pptx')
