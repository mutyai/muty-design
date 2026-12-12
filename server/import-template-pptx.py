"""Read a bounded PPTX archive into supported editable canvas nodes. No office macros or network."""
import base64, io, json, math, re, sys, uuid, zipfile
from pathlib import Path
from xml.etree import ElementTree as ET
from pptx import Presentation
from pptx.enum.shapes import MSO_SHAPE_TYPE
from pptx.enum.dml import MSO_COLOR_TYPE
from pptx.enum.text import MSO_ANCHOR, PP_ALIGN
from pptx.oxml.ns import qn
from PIL import Image

warnings=[]
report={"texts":0,"images":0,"shapes":0,"groups":0,"skipped":0,"fontSubstitutions":{}}
assets={}
page_number=0
THEME={"dk1":"20242c","lt1":"ffffff","dk2":"344054","lt2":"f4f5f7","accent1":"4169b7","accent2":"bc6956","accent3":"7b9867"}
FONTS={"PingFang SC":"PingFang SC","Songti SC":"Songti SC","STKaiti":"STKaiti","Arial":"Arial","Georgia":"Georgia"}

def warn(message, **values):
    warning = {"slideIndex": page_number - 1, "message": message}
    if values: warning["messageValues"] = values
    if warning not in warnings: warnings.append(warning)

def uid(): return str(uuid.uuid4())
def node(kind,**kw): return {"type":kind,"id":uid(),"originX":"left","originY":"top",**kw}
def num(v): return round(float(v),5)
def font_name(name):
    name=name or 'Arial'
    if name in FONTS: return FONTS[name]
    mapped='Songti SC' if any(s in name.lower() for s in ['song','\u5b8b','serif','cambria','times']) else 'STKaiti' if any(s in name.lower() for s in ['kai','\u6977']) else 'Arial' if name in ['Calibri','Aptos'] else 'PingFang SC'
    report['fontSubstitutions'][name]=mapped
    return mapped

def color(fmt,default='#20242c'):
    try:
        if fmt.type==MSO_COLOR_TYPE.RGB: return '#'+str(fmt.rgb)
        if fmt.type==MSO_COLOR_TYPE.SCHEME:
            key=fmt.theme_color.name.lower().replace('_','')
            key={'dark1':'dk1','dark2':'dk2','light1':'lt1','light2':'lt2','text1':'dk1','text2':'dk2','background1':'lt1','background2':'lt2'}.get(key,key)
            return '#'+THEME.get(key,default.lstrip('#'))
    except Exception: pass
    return default

def xml_color(root,default='#ffffff'):
    if root is None:return default
    rgb=root.find('.//'+qn('a:srgbClr'))
    if rgb is not None:return '#'+rgb.get('val','ffffff')
    scheme=root.find('.//'+qn('a:schemeClr'))
    if scheme is not None:return '#'+THEME.get(scheme.get('val'),'ffffff')
    return default

def fill(shape):
    try:
        if shape.fill.type is None or shape.fill.type==5:return 'transparent'
        if shape.fill.type==1:return color(shape.fill.fore_color,'#ffffff')
        warn('pptx_fill_approximated')
    except Exception: return 'transparent'
    return '#e5e7eb'

def line_style(shape,sx):
    try:
        if shape.line.fill.type is None or shape.line.fill.type==5:return {}
        result={'stroke':color(shape.line.color,'#20242c'),'strokeWidth':min(100,num((shape.line.width or 12700)*sx))}
        if shape.line.dash_style not in [None,1]:result['strokeDashArray']=[8,5]
        return result
    except Exception:return {}

def place(shape,sx,sy,ox,oy):
    x=float(shape.left)*sx+ox;y=float(shape.top)*sy+oy;w=float(shape.width)*sx;h=float(shape.height)*sy
    angle=float(shape.rotation or 0);rad=math.radians(angle)
    # PowerPoint rotates around the center; Fabric uses the transformed top-left origin.
    x=x+w/2-math.cos(rad)*w/2+math.sin(rad)*h/2
    y=y+h/2-math.sin(rad)*w/2-math.cos(rad)*h/2
    result={'left':num(x),'top':num(y),'width':num(w),'height':num(h),'angle':angle,'name':str(shape.name or 'PPTX element')[:80]}
    xfrm=shape._element.find('.//'+qn('a:xfrm'))
    if xfrm is not None:
        result['flipX']=xfrm.get('flipH')=='1';result['flipY']=xfrm.get('flipV')=='1'
    return result

def text_box(shape,box,sx,sy):
    frame=shape.text_frame
    paragraphs=frame.paragraphs
    if not frame.text:return None
    p=paragraphs[0];first=next((r for paragraph in paragraphs for r in paragraph.runs),None)
    fallback_size=next((r.font.size for paragraph in paragraphs for r in paragraph.runs if r.font.size),None) or p.font.size
    if not fallback_size:
        # Resolve common placeholder defaults through its own XML before using 18pt.
        own=shape._element.find('.//'+qn('a:defRPr'))
        fallback_size=int(own.get('sz'))*127 if own is not None and own.get('sz') else 18*12700
    base_size=max(8,min(500,float(fallback_size)*sy))
    base_font=font_name(first.font.name if first and first.font.name else p.font.name)
    base_color=color(first.font.color if first and first.font.color.type is not None else p.font.color)
    base_bold=bool(first.font.bold if first and first.font.bold is not None else p.font.bold)
    align={PP_ALIGN.CENTER:'center',PP_ALIGN.RIGHT:'right'}.get(p.alignment,'left')
    spacing=p.line_spacing
    line_height=float(spacing) if isinstance(spacing,float) else float(spacing or fallback_size)/float(fallback_size)
    line_height=max(1,min(2,line_height))
    margins=[float(frame.margin_left)*sx,float(frame.margin_top)*sy,float(frame.margin_right)*sx,float(frame.margin_bottom)*sy]
    width=max(1,box['width']-margins[0]-margins[2]);height=max(1,box['height']-margins[1]-margins[3])
    left=margins[0];top=margins[1]
    # Fabric subtracts its descender fraction (1.13 * .222) from the first baseline.
    # PPTX positions its first line from the font box; compensate when mapping origins.
    baseline_shift=base_size*1.13*.222
    top+=baseline_shift
    estimate=base_size*1.13*max(1,len(paragraphs))*line_height
    if frame.vertical_anchor==MSO_ANCHOR.MIDDLE:top+=max(0,(height-estimate)/2)
    elif frame.vertical_anchor==MSO_ANCHOR.BOTTOM:top+=max(0,height-estimate)
    styles=[];offset=0
    for paragraph in paragraphs:
        for run in paragraph.runs:
            length=len(run.text.replace('\n',''))
            style={}
            if run.font.size is not None and abs(float(run.font.size)*sy-base_size)>.1:style['fontSize']=max(8,min(500,float(run.font.size)*sy))
            if run.font.name:style['fontFamily']=font_name(run.font.name)
            if run.font.bold is not None:style['fontWeight']='bold' if run.font.bold else 'normal'
            if run.font.italic is not None:style['fontStyle']='italic' if run.font.italic else 'normal'
            if run.font.underline is not None:style['underline']=bool(run.font.underline)
            if run.font.color.type is not None:style['fill']=color(run.font.color,base_color)
            if length and style:styles.append({'start':offset,'end':offset+length,'style':style})
            offset+=length
    text=node('Textbox',name=box['name']+' · Text',left=num(left-box['width']/2),top=num(top-box['height']/2),width=num(width),height=num(height),text=frame.text.replace('\v','\n'),fontSize=num(base_size),fontFamily=base_font,fontWeight='bold' if base_bold else 'normal',fill=base_color,textAlign=align,lineHeight=line_height,splitByGrapheme=True,styles=styles)
    if shape._element.find('.//'+qn('a:buChar')) is not None or shape._element.find('.//'+qn('a:buAutoNum')) is not None:warn('pptx_list_markers_skipped')
    report['texts']+=1
    return text

def custom_paths(shape,box):
    """Editable DrawingML paths. Reject formulas/arcs rather than silently distorting them."""
    result=[]
    for item in shape._element.findall('.//'+qn('a:custGeom')+'/'+qn('a:pathLst')+'/'+qn('a:path')):
        try:
            px=box['width']/max(1,float(item.get('w',shape.width)))
            py=box['height']/max(1,float(item.get('h',shape.height)))
            commands=[];xs=[];ys=[];current=(0,0)
            def cubic_extrema(a,b,c,d):
                values=[a,d];qa=-a+3*b-3*c+d;qb=2*(a-2*b+c);qc=b-a
                roots=[]
                if abs(qa)<1e-9:
                    if abs(qb)>1e-9:roots=[-qc/qb]
                elif qb*qb-4*qa*qc>=0:
                    delta=math.sqrt(qb*qb-4*qa*qc);roots=[(-qb+delta)/(2*qa),(-qb-delta)/(2*qa)]
                for t in roots:
                    if 0<t<1:values.append((1-t)**3*a+3*(1-t)**2*t*b+3*(1-t)*t*t*c+t**3*d)
                return values
            for segment in item:
                kind=segment.tag.rsplit('}',1)[-1]
                points=[(float(p.get('x'))*px,float(p.get('y'))*py) for p in segment.findall(qn('a:pt'))]
                if kind in ['moveTo','lnTo'] and len(points)==1:
                    current=points[0];xs.append(current[0]);ys.append(current[1]);commands.append(['M' if kind=='moveTo' else 'L',*current])
                elif kind=='cubicBezTo' and len(points)==3:
                    xs.extend(cubic_extrema(current[0],*[p[0] for p in points]));ys.extend(cubic_extrema(current[1],*[p[1] for p in points]));commands.append(['C',*[v for p in points for v in p]]);current=points[-1]
                elif kind=='quadBezTo' and len(points)==2:
                    # A quadratic is an equivalent cubic, so use the same exact bounding calculation.
                    b,c=points;one=(current[0]+2*(b[0]-current[0])/3,current[1]+2*(b[1]-current[1])/3);two=(c[0]+2*(b[0]-c[0])/3,c[1]+2*(b[1]-c[1])/3)
                    xs.extend(cubic_extrema(current[0],one[0],two[0],c[0]));ys.extend(cubic_extrema(current[1],one[1],two[1],c[1]));commands.append(['C',*one,*two,*c]);current=c
                elif kind=='close':commands.append(['Z'])
                else:raise ValueError('The path uses formulas, arcs, or unsupported commands.')
            if not commands or len(commands)>500 or not xs:raise ValueError('The path exceeds the complexity limit.')
            minx,miny,maxx,maxy=min(xs),min(ys),max(xs),max(ys)
            for cmd in commands:
                for i in range(1,len(cmd),2):cmd[i]=num(cmd[i]-minx);cmd[i+1]=num(cmd[i+1]-miny)
            border=line_style(shape,box['width']/max(1,float(shape.width)))
            paint='transparent' if item.get('fill')=='none' else fill(shape)
            if item.get('stroke')=='0':border={}
            result.append(node('Path',name=box['name']+' · Vector',left=num(-box['width']/2+minx),top=num(-box['height']/2+miny),width=num(maxx-minx),height=num(maxy-miny),path=commands,fill=paint,**border))
            report['shapes']+=1
        except (TypeError,ValueError,OverflowError) as error:
            warn('pptx_custom_path_skipped', reason=str(error));report['skipped']+=1
    return result

def editable_chart(chart, box):
    # Use native shapes so a converted chart remains editable as individual marks.
    kind=chart.chart_type.name
    if kind not in ('LINE_MARKERS','DOUGHNUT','COLUMN_CLUSTERED') or len(chart.series)!=1:
        return None
    series=chart.series[0]
    values=list(series.values)
    labels=[str(category.label) for category in chart.plots[0].categories]
    if not values or len(values)>12 or len(values)!=len(labels) or any(v is None or v<0 for v in values):return None
    x,y,w,h=(box[key] for key in ('left','top','width','height'))
    if min(w,h)<20:return None
    palette=['#4169b7','#4f94a5','#bc6956','#7b9867','#8b669c','#ad8847']
    ink='#475569'
    try: line=color(series.format.line.color,palette[0])
    except (AttributeError,ValueError): line=palette[0]
    try: fill=color(series.format.fill.fore_color,line)
    except (AttributeError,ValueError,TypeError): fill=line
    pieces=[]
    def label(text,left,top,width,align='center'):
        pieces.append(node('Textbox',name='Chart label',text=text,left=left,top=top,width=max(12,width),height=24,fontSize=max(10,min(18,h*.043)),fontFamily='Arial',fill=ink,textAlign=align))
    def rect(left,top,width,height,paint):
        pieces.append(node('Rect',left=left,top=top,width=width,height=height,fill=paint))
    def segment(x1,y1,x2,y2,paint,size):
        left,top=min(x1,x2),min(y1,y2)
        pieces.append(node('Line',left=left,top=top,width=abs(x2-x1),height=abs(y2-y1),x1=x1-left,y1=y1-top,x2=x2-left,y2=y2-top,stroke=paint,strokeWidth=size,fill='transparent'))
    if kind=='DOUGHNUT':
        total=sum(values)
        if not total:return None
        diameter=min(w*.64,h*.90);left=x+w*.03;top=y+(h-diameter)/2
        center=diameter/2;inner=center*.61;angle=-math.pi/2
        def point(radius,theta):return [center+radius*math.cos(theta),center+radius*math.sin(theta)]
        for i,(value,name) in enumerate(zip(values,labels)):
            paint=palette[i%len(palette)]
            try:paint=color(series.points[i].format.fill.fore_color,paint)
            except (AttributeError,ValueError,TypeError):pass
            if value:
                end=angle+2*math.pi*value/total
                steps=max(2,math.ceil((end-angle)*12))
                outer=[point(center,angle+(end-angle)*j/steps) for j in range(steps+1)]
                inside=[point(inner,angle+(end-angle)*j/steps) for j in reversed(range(steps+1))]
                path=[['M',*outer[0]]]+[['L',*p] for p in outer[1:]+inside]+[['Z']]
                xs,ys=zip(*(outer+inside));min_x,min_y=min(xs),min(ys)
                pieces.append(node('Path',name='Doughnut chart segment',left=left+min_x,top=top+min_y,width=max(xs)-min_x,height=max(ys)-min_y,path=path,fill=paint))
                angle=end
            lx=x+w*.69;ly=y+h*(.20+.15*i)
            rect(lx,ly+5,12,12,paint);label(f'{name}  {value:g}',lx+18,ly,w*.30-18,'left')
    else:
        axis=x+w*.07;floor=y+h*.80;span=w*.88;rise=h*.66;step=span/len(values)
        maximum=max(values) or 1
        for i in range(4):
            level=floor-i*rise/3
            segment(axis,level,axis+span,level,'#b8c2d0',1)
        points=[]
        for i,(value,name) in enumerate(zip(values,labels)):
            cx=axis+step*(i+.5);cy=floor-rise*value/maximum
            label(name,cx-step/2,floor+8,step)
            if kind=='COLUMN_CLUSTERED':rect(cx-step*.23,cy,step*.46,max(1,floor-cy),fill)
            else:points.append((cx,cy))
        for (x1,y1),(x2,y2) in zip(points,points[1:]):segment(x1,y1,x2,y2,line,4)
        for cx,cy in points:pieces.append(node('Circle',left=cx-4,top=cy-4,width=8,height=8,radius=4,fill=line))
    report['shapes']+=len(pieces)
    return pieces

def convert(shape,sx,sy,ox,oy,depth=0):
    if depth>3:warn('pptx_group_depth_exceeded');report['skipped']+=1;return []
    b=place(shape,sx,sy,ox,oy)
    if b['width']<0 or b['height']<0 or b['width']==0 and shape.shape_type!=MSO_SHAPE_TYPE.LINE:report['skipped']+=1;warn('pptx_invalid_shape_dimensions');return []
    if shape.shape_type==MSO_SHAPE_TYPE.GROUP:
        xfrm=shape._element.find(qn('p:grpSpPr')+'/'+qn('a:xfrm'))
        ch_off=xfrm.find(qn('a:chOff'));ch_ext=xfrm.find(qn('a:chExt'))
        csx=b['width']/max(1,float(ch_ext.get('cx')));csy=b['height']/max(1,float(ch_ext.get('cy')))
        cox=-b['width']/2-float(ch_off.get('x'))*csx;coy=-b['height']/2-float(ch_off.get('y'))*csy
        children=[]
        for child in shape.shapes:children.extend(convert(child,csx,csy,cox,coy,depth+1))
        if not children:return []
        report['groups']+=1;return [node('Group',**b,objects=children)]
    if shape.shape_type==MSO_SHAPE_TYPE.PICTURE:
        try:
            image=shape.image
            if image.ext.lower() not in ['png','jpg','jpeg','gif','bmp','tiff','webp']:raise ValueError('Unsupported vector image format.')
            image_id=uid();assets[image_id]=base64.b64encode(image.blob).decode('ascii');iw,ih=image.size
            l,t,r,bt=map(float,[shape.crop_left,shape.crop_top,shape.crop_right,shape.crop_bottom]);w=iw*(1-l-r);h=ih*(1-t-bt)
            if w<=0 or h<=0 or min(l,t,r,bt)<0:raise ValueError('The image uses extended cropping.')
            report['images']+=1
            return [node('Image',**{**b,'width':num(w),'height':num(h)},scaleX=b['width']/w,scaleY=b['height']/h,cropX=num(iw*l),cropY=num(ih*t),pendingAsset=image_id)]
        except Exception as error:warn('pptx_image_skipped', reason=str(error));report['skipped']+=1;return []
    if shape.has_chart:
        converted=editable_chart(shape.chart,b)
        if converted is not None:return converted
    if shape.has_chart or shape.has_table or shape.shape_type in [MSO_SHAPE_TYPE.DIAGRAM,MSO_SHAPE_TYPE.MEDIA]:
        warn('pptx_unsupported_elements_skipped');report['skipped']+=1;return []
    # Canva exports many stickers and tiled backgrounds as picture-filled p:sp, not p:pic.
    blip=shape._element.find(qn('p:spPr')+'/'+qn('a:blipFill')+'/'+qn('a:blip'))
    if blip is not None and blip.get(qn('r:embed')):
        try:
            data=shape.part.related_part(blip.get(qn('r:embed'))).blob
            picture=Image.open(io.BytesIO(data));iw,ih=picture.size
            if iw*ih>40000000:raise ValueError('The image exceeds the pixel limit.')
            image_id=uid();assets[image_id]=base64.b64encode(data).decode('ascii')
            alpha=blip.find(qn('a:alphaModFix'));opacity=max(0,min(1,float(alpha.get('amt','100000'))/100000)) if alpha is not None else 1
            image_fill=shape._element.find(qn('p:spPr')+'/'+qn('a:blipFill'))
            source=image_fill.find(qn('a:srcRect'))
            target=image_fill.find(qn('a:stretch')+'/'+qn('a:fillRect'))
            def fractions(rect):
                return [float(rect.get(k,'0'))/100000 if rect is not None else 0 for k in ['l','t','r','b']]
            sl,st,sr,sb=fractions(source);dl,dt,dr,db=fractions(target)
            sw,sh=iw*(1-sl-sr),ih*(1-st-sb)
            dw,dh=b['width']*(1-dl-dr),b['height']*(1-dt-db)
            if min(sl,st,sr,sb)<0 or min(sw,sh,dw,dh)<=0:raise ValueError('The fill image has invalid or extended cropping.')
            # fillRect describes the stretched destination, which can extend far
            # outside the shape when Canva selects one sticker from a sprite sheet.
            dx,dy=b['width']*dl,b['height']*dt
            x,y=max(0,dx),max(0,dy)
            vw,vh=min(b['width'],dx+dw)-x,min(b['height'],dy+dh)-y
            if min(vw,vh)<=0:raise ValueError('The fill image is outside the shape.')
            crop_x,crop_y=iw*sl+(x-dx)*sw/dw,ih*st+(y-dy)*sh/dh
            w,h=vw*sw/dw,vh*sh/dh
            local_x=b['width']-x-vw if b.get('flipX') else x
            local_y=b['height']-y-vh if b.get('flipY') else y
            angle=math.radians(b['angle'])
            left=b['left']+math.cos(angle)*local_x-math.sin(angle)*local_y
            top=b['top']+math.sin(angle)*local_x+math.cos(angle)*local_y
            report['images']+=1
            return [node('Image',**{**b,'left':num(left),'top':num(top),'width':num(w),'height':num(h)},scaleX=dw/sw,scaleY=dh/sh,cropX=num(crop_x),cropY=num(crop_y),pendingAsset=image_id,opacity=opacity)]
        except Exception as error:
            warn('pptx_fill_image_skipped', reason=str(error));report['skipped']+=1;return []
    prst=shape._element.find('.//'+qn('a:prstGeom'));kind=prst.get('prst') if prst is not None else None
    if shape.shape_type==MSO_SHAPE_TYPE.LINE or kind=='line':
        report['shapes']+=1;return [node('Line',**b,x1=0,y1=0,x2=b['width'],y2=b['height'],fill='transparent',**line_style(shape,sx))]
    if kind not in [None,'rect','roundRect','ellipse','chevron','diamond','triangle','rightArrow','trapezoid']:
        warn('pptx_shape_skipped', kind=str(kind));report['skipped']+=1;return []
    custom=shape._element.find('.//'+qn('a:custGeom')) is not None
    items=custom_paths(shape,b) if custom else [];paint=fill(shape);border=line_style(shape,sx)
    local={'left':-b['width']/2,'top':-b['height']/2,'width':b['width'],'height':b['height'],'fill':paint,'name':b['name']+' · Shape',**border}
    if not custom and (paint!='transparent' or border):
        if kind=='ellipse':
            radius=min(b['width'],b['height'])/2
            items.append(node('Circle',**{**local,'width':radius*2,'height':radius*2},radius=radius,scaleX=b['width']/(radius*2),scaleY=b['height']/(radius*2)))
        elif kind in ('chevron','diamond','triangle','rightArrow','trapezoid'):
            coordinates={
                'chevron':[(0,0),(.74,0),(1,.5),(.74,1),(0,1),(.26,.5)],
                'diamond':[(.5,0),(1,.5),(.5,1),(0,.5)],
                'triangle':[(.5,0),(1,1),(0,1)],
                'trapezoid':[(.2,0),(.8,0),(1,1),(0,1)],
                'rightArrow':[(0,.25),(.63,.25),(.63,0),(1,.5),(.63,1),(.63,.75),(0,.75)],
            }[kind]
            path=[['M' if i==0 else 'L',x*b['width'],y*b['height']] for i,(x,y) in enumerate(coordinates)]+[['Z']]
            items.append(node('Path',**local,path=path))
        else:items.append(node('Rect',**local,rx=min(b['width'],b['height'])*.14 if kind=='roundRect' else 0,ry=min(b['width'],b['height'])*.14 if kind=='roundRect' else 0))
        report['shapes']+=1
    if shape.has_text_frame:
        text=text_box(shape,b,sx,sy)
        if text:items.append(text)
    effect=shape._element.find('.//'+qn('a:effectLst'));theme_effect=shape._element.find('.//'+qn('a:effectRef'))
    if effect is not None and len(effect) or theme_effect is not None and theme_effect.get('idx','0')!='0':warn('pptx_advanced_effects_approximated')
    if not items:return []
    # Grouped background/text keeps both independently editable without losing rotation.
    if len(items)==1 and not b.get('angle') and not b.get('flipX') and not b.get('flipY'):
        item=items[0];item['left']+=b['left']+b['width']/2;item['top']+=b['top']+b['height']/2;return [item]
    return [node('Group',**b,objects=items)]

try:
    filename=Path(sys.argv[1]);data=filename.read_bytes()
    if len(data)>12*1024*1024:raise ValueError('invalid_pptx_data_or_size')
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        members=archive.infolist()
        if len(members)>2000 or sum(m.file_size for m in members)>60*1024*1024:raise ValueError('pptx_uncompressed_size_exceeded')
        for member in members:
            if member.filename.endswith(('.xml','.rels')):
                raw=archive.read(member)
                if re.search(rb'<!\s*(DOCTYPE|ENTITY)',raw,re.I):raise ValueError('pptx_unsupported_xml_declaration')
        if 'ppt/vbaProject.bin' in archive.namelist():raise ValueError('pptx_macros_unsupported')
        if 'ppt/theme/theme1.xml' in archive.namelist():
            theme=ET.fromstring(archive.read('ppt/theme/theme1.xml'))
            for scheme in theme.findall('.//{http://schemas.openxmlformats.org/drawingml/2006/main}clrScheme'):
                for child in scheme:
                    color_child=next(iter(child),None)
                    if color_child is not None:THEME[child.tag.rsplit('}',1)[-1]]=color_child.get('val') or color_child.get('lastClr') or 'ffffff'
    prs=Presentation(io.BytesIO(data))
    if not 1<=len(prs.slides)<=30:raise ValueError('pptx_page_count_unsupported')
    ratio=prs.slide_width/prs.slide_height
    presets=((1080,1440),(1080,1350),(1080,1080),(1080,810),(1080,1920),(1920,1080),(1080,1620))
    matched=next(((w,h) for w,h in presets if abs(ratio-w/h)<.015),None)
    width,height=matched or (1080,1440)
    scale=min(width/prs.slide_width,height/prs.slide_height)
    ox=(width-prs.slide_width*scale)/2;oy=(height-prs.slide_height*scale)/2
    pages=[]
    for index,slide in enumerate(prs.slides):
        page_number=index+1;objects=[]
        bg=slide._element.find(qn('p:cSld')+'/'+qn('p:bg'))
        background=xml_color(bg)
        if matched is None:warn('pptx_original_ratio_preserved')
        for shape in slide.shapes:objects.extend(convert(shape,scale,scale,ox,oy))
        def count(nodes):return sum(1+(count(o['objects']) if 'objects'in o else 0) for o in nodes)
        if count(objects)>120:raise ValueError('pptx_slide_object_limit_exceeded')
        pages.append({'canvas':{'version':1,'width':width,'height':height,'background':background,'objects':objects},'kind':'cover' if index==0 else 'summary' if index==len(prs.slides)-1 else 'content'})
    if report['fontSubstitutions']:warnings.append({"message": "pptx_font_substitutions", "messageValues": {
        "fonts": "; ".join(f"{old} → {new}" for old, new in report["fontSubstitutions"].items())
    }})
    print(json.dumps({'pages':pages,'assets':assets,'warnings':warnings,'report':{**report,'pages':len(pages),'sourceWidth':prs.slide_width,'sourceHeight':prs.slide_height}},ensure_ascii=False))
except Exception as error:
    print(json.dumps({'error': str(error) if re.fullmatch(r'(?:pptx_[a-z_]+|invalid_pptx_data_or_size)', str(error)) else 'pptx_conversion_failed', 'detail': str(error)},ensure_ascii=False));sys.exit(0)
