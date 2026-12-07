"""Extract local content; macros stay disabled and XLSX readers do not evaluate formulas."""
import hashlib
import json
import logging
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import zipfile
from email import policy
from email.parser import BytesParser
from html.parser import HTMLParser

logging.getLogger("pypdf").setLevel(logging.ERROR)
MAX_PAGES = 500
MAX_ROWS = 10000
MAX_COLUMNS = 100
MAX_TEXT = 6000000
warnings = []
sections = []
text_size = 0


def add(label, content="", images=None, **origin):
    global text_size
    content = str(content).strip()
    remaining = MAX_TEXT - text_size
    if len(content) > remaining:
        content = content[:max(0, remaining)]
        if "文档文字超过 600 万字，后续内容未导入，请拆分文件" not in warnings:
            warnings.append("文档文字超过 600 万字，后续内容未导入，请拆分文件")
    text_size += len(content)
    if content or images:
        sections.append({"label": label, "content": content, "images": images or [], "origin": origin})


def executable(name, extra=()):
    found = shutil.which(name)
    if found:
        return found
    for candidate in (*extra, f"/opt/homebrew/bin/{name}", f"/usr/local/bin/{name}"):
        if Path(candidate).is_file():
            return candidate
    return None


def run(args, timeout=90):
    result = subprocess.run(args, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=timeout)
    if result.returncode:
        raise ValueError((result.stderr or result.stdout or "格式转换失败")[-1500:])
    return result.stdout


def check_zip(filename):
    with zipfile.ZipFile(filename) as archive:
        entries = archive.infolist()
        if len(entries) > 10000 or sum(item.file_size for item in entries) > 256 * 1024 * 1024:
            raise ValueError("文档解压后内容过大，请拆分后导入")


def save_image(blob, suffix, directory):
    if len(blob) > 20 * 1024 * 1024:
        warnings.append("文档中一张超过 20 MB 的图片未提取")
        return None
    suffix = suffix.lower().lstrip(".")
    if not suffix.isalnum():
        suffix = "img"
    filename = directory / (hashlib.sha256(blob).hexdigest() + "." + suffix)
    filename.write_bytes(blob)
    return str(filename)


class HTMLText(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.parts = []
        self.hidden = 0

    def handle_starttag(self, tag, attrs):
        if tag in ("script", "style"):
            self.hidden += 1
        if tag in ("p", "div", "br", "tr", "h1", "h2", "h3", "li"):
            self.parts.append("\n")

    def handle_endtag(self, tag):
        if tag in ("script", "style"):
            self.hidden = max(0, self.hidden - 1)

    def handle_data(self, data):
        if not self.hidden:
            self.parts.append(data)


def html_text(value):
    parser = HTMLText()
    parser.feed(value)
    return "".join(parser.parts).strip()


def pdf(filename, directory):
    from pypdf import PdfReader
    reader = PdfReader(filename)
    if reader.is_encrypted and not reader.decrypt(""):
        raise ValueError("PDF 已加密，请先解锁文件再导入")
    if len(reader.pages) > MAX_PAGES:
        warnings.append(f"PDF 共 {len(reader.pages)} 页，仅导入前 {MAX_PAGES} 页，请分批导入其余页面")
    for index, page in enumerate(reader.pages[:MAX_PAGES], 1):
        content = page.extract_text(extraction_mode="layout") or ""
        if content.strip():
            add(f"第 {index} 页", content, page=index)
        else:
            renderer = executable("pdftoppm")
            if not renderer:
                raise ValueError(f"第 {index} 页为扫描页，需要 Poppler 才能转成可分析图片；请安装 poppler 后重试")
            prefix = directory / f"page-{index:04d}"
            if not Path(str(prefix) + ".png").is_file():
                run([renderer, "-f", str(index), "-l", str(index), "-singlefile", "-scale-to", "1800", "-png", str(filename), str(prefix)])
            add(f"第 {index} 页（扫描页）", "此页为图片，请结合本页配图阅读。", [str(prefix) + ".png"], page=index, scanned=True)
            warnings.append(f"PDF 第 {index} 页没有可提取文字，已转为图片素材")


def word(filename, directory):
    from docx import Document
    from docx.text.paragraph import Paragraph
    from docx.table import Table
    document = Document(filename)
    label, parts, images = "正文", [], []
    for block in document.element.body:
        tag = block.tag.rsplit("}", 1)[-1]
        if tag == "p":
            paragraph = Paragraph(block, document)
            style = paragraph.style.name if paragraph.style else ""
            if paragraph.text.strip() and (style.startswith("Heading") or style.startswith("标题")):
                add(label, "\n\n".join(parts), images)
                label, parts, images = paragraph.text.strip(), [], []
            if paragraph.text.strip():
                parts.append(paragraph.text)
        elif tag == "tbl":
            table = Table(block, document)
            parts.append("\n".join("\t".join(cell.text for cell in row.cells) for row in table.rows))
        for blip in block.iter("{http://schemas.openxmlformats.org/drawingml/2006/main}blip"):
            relationship = blip.get("{http://schemas.openxmlformats.org/officeDocument/2006/relationships}embed")
            part = document.part.related_parts.get(relationship)
            if part:
                image = save_image(part.blob, Path(str(part.partname)).suffix, directory)
                if image and image not in images:
                    images.append(image)
    add(label, "\n\n".join(parts), images)


def slides(filename, directory):
    from pptx import Presentation
    presentation = Presentation(filename)
    if len(presentation.slides) > MAX_PAGES:
        warnings.append(f"演示文稿仅导入前 {MAX_PAGES} 张幻灯片")

    def read_shapes(shapes, parts, images):
        for shape in shapes:
            if hasattr(shape, "shapes"):
                read_shapes(shape.shapes, parts, images)
            if getattr(shape, "has_text_frame", False) and shape.text.strip():
                parts.append(shape.text)
            if getattr(shape, "has_table", False):
                parts.append("\n".join("\t".join(cell.text for cell in row.cells) for row in shape.table.rows))
            if getattr(shape, "has_chart", False):
                try:
                    categories = [str(category.label) for category in shape.chart.plots[0].categories]
                    parts.append("图表分类：" + "\t".join(categories))
                    for series in shape.chart.series:
                        parts.append(series.name + "：" + "\t".join(str(v) for v in series.values))
                except Exception:
                    warnings.append("一张幻灯片图表无法提取数据，建议另存为 PDF 后导入以核对图表")
            try:
                image = shape.image
            except (AttributeError, ValueError):
                image = None
            if image:
                saved = save_image(image.blob, image.ext, directory)
                if saved and saved not in images:
                    images.append(saved)

    for index, slide in enumerate(presentation.slides, 1):
        if index > MAX_PAGES:
            break
        parts, images = [], []
        read_shapes(slide.shapes, parts, images)
        if slide.has_notes_slide and slide.notes_slide.notes_text_frame:
            notes = slide.notes_slide.notes_text_frame.text.strip()
            if notes:
                parts.append("演讲者备注：\n" + notes)
        add(f"第 {index} 张幻灯片", "\n\n".join(parts), images, slide=index)


def sheets(filename, directory):
    from openpyxl import load_workbook
    workbook = load_workbook(filename, read_only=True, data_only=False, keep_links=False)
    cached = load_workbook(filename, read_only=True, data_only=True, keep_links=False)
    try:
        for sheet in workbook:
            rows, start = [], 1
            max_row, max_column = sheet.max_row or 0, sheet.max_column or 0
            if max_row > MAX_ROWS or max_column > MAX_COLUMNS:
                warnings.append(f"工作表 {sheet.title} 仅导入前 {MAX_ROWS} 行、{MAX_COLUMNS} 列，请分批导入其余单元格")
            values = cached[sheet.title].iter_rows(max_row=min(max_row, MAX_ROWS), max_col=min(max_column, MAX_COLUMNS), values_only=True)
            no_cache = False
            for row_number, (row, cached_row) in enumerate(zip(sheet.iter_rows(max_row=min(max_row, MAX_ROWS), max_col=min(max_column, MAX_COLUMNS)), values), 1):
                cells = []
                for cell, cache in zip(row, cached_row):
                    value = cell.value
                    if cell.data_type == "f":
                        if cache is not None:
                            value = f"{cache}（公式：{value}）"
                        else:
                            value = f"{value}（无缓存结果）"
                            no_cache = True
                    if hasattr(value, "isoformat"):
                        value = value.isoformat()
                    cells.append("" if value is None else str(value).replace("\t", " ").replace("\n", " / "))
                while cells and not cells[-1]:
                    cells.pop()
                if cells:
                    rows.append(f"第 {row_number} 行\t" + "\t".join(cells))
                if row_number % 100 == 0:
                    add(f"工作表 {sheet.title} · 第 {start}–{row_number} 行", "\n".join(rows), sheet=sheet.title, rowStart=start, rowEnd=row_number)
                    rows, start = [], row_number + 1
                if text_size >= MAX_TEXT:
                    break
            if rows:
                add(f"工作表 {sheet.title} · 第 {start}–{min(max_row, MAX_ROWS)} 行", "\n".join(rows), sheet=sheet.title, rowStart=start, rowEnd=min(max_row, MAX_ROWS))
            if no_cache:
                warnings.append(f"工作表 {sheet.title} 有公式未保存计算结果，已保留公式文字；导入不会执行或重新计算公式")
    finally:
        workbook.close()
        cached.close()


def convert_office(filename, directory, target):
    converter = executable("soffice", ("/Applications/LibreOffice.app/Contents/MacOS/soffice",))
    if not converter:
        raise ValueError(f"{filename.suffix.upper()} 需要本机 LibreOffice 转换，请安装 LibreOffice 或另存为 DOCX、PPTX、XLSX 后导入")
    with tempfile.TemporaryDirectory(prefix="studio-office-") as temporary:
        temporary = Path(temporary)
        source = temporary / ("source" + filename.suffix.lower())
        shutil.copyfile(filename, source)
        profile = temporary / "profile"
        user = profile / "user"
        user.mkdir(parents=True)
        (user / "registrymodifications.xcu").write_text('''<?xml version="1.0"?><oor:items xmlns:oor="http://openoffice.org/2001/registry"><item oor:path="/org.openoffice.Office.Common/Security/Scripting"><prop oor:name="MacroSecurityLevel" oor:op="fuse"><value>3</value></prop></item></oor:items>''')
        run([converter, "-env:UserInstallation=" + profile.as_uri(), "--headless", "--convert-to", target, "--outdir", str(temporary), str(source)], timeout=120)
        converted = temporary / ("source." + target)
        if not converted.is_file():
            raise ValueError(f"{filename.suffix.upper()} 转换失败，请确认文件完整且未加密，或另存为 {target.upper()} 后重试")
        check_zip(converted)
        {"docx": word, "pptx": slides, "xlsx": sheets}[target](converted, directory)


def image_file(filename, directory):
    output = directory / "converted.png"
    try:
        from PIL import Image, ImageOps
        with Image.open(filename) as image:
            image = ImageOps.exif_transpose(image)
            image.thumbnail((2400, 2400))
            image.convert("RGBA").save(output)
    except Exception:
        sips = executable("sips")
        if not sips:
            raise ValueError("本机暂时无法解码此图片格式，请另存为 PNG/JPEG 后重试")
        run([sips, "-s", "format", "png", str(filename), "--out", str(output)])
    add("图片", images=[str(output)])


def epub(filename, directory):
    import xml.etree.ElementTree as ET
    import posixpath
    from urllib.parse import unquote
    check_zip(filename)
    with zipfile.ZipFile(filename) as archive:
        container = ET.fromstring(archive.read("META-INF/container.xml"))
        package = next(el.get("full-path") for el in container.iter() if el.tag.endswith("rootfile"))
        opf = ET.fromstring(archive.read(package))
        manifest = {el.get("id"): el.get("href") for el in opf.iter() if el.tag.endswith("}item")}
        for index, item in enumerate((el for el in opf.iter() if el.tag.endswith("}itemref")), 1):
            if index > MAX_PAGES:
                warnings.append(f"EPUB 仅导入前 {MAX_PAGES} 个章节")
                break
            href = manifest.get(item.get("idref"))
            if href:
                name = posixpath.normpath(posixpath.join(posixpath.dirname(package), unquote(href.split("#")[0])))
                add(f"第 {index} 节", html_text(archive.read(name).decode("utf-8-sig", errors="replace")), chapter=index)


def email_file(filename, directory):
    message = BytesParser(policy=policy.default).parsebytes(filename.read_bytes())
    body = message.get_body(preferencelist=("plain", "html"))
    for index, part in enumerate([body] if body else message.walk(), 1):
        if part.get_content_disposition() == "attachment":
            continue
        if part.get_content_type() in ("text/plain", "text/html"):
            value = part.get_content()
            add(f"邮件正文 {index}", html_text(value) if part.get_content_type() == "text/html" else value)


def main(filename, directory):
    suffix = filename.suffix.lower()
    if suffix in (".docx", ".docm", ".dotx", ".pptx", ".pptm", ".ppsx", ".potx", ".xlsx", ".xlsm", ".xltx"):
        check_zip(filename)
    if suffix == ".pdf":
        pdf(filename, directory)
    elif suffix == ".docx":
        word(filename, directory)
    elif suffix == ".pptx":
        slides(filename, directory)
    elif suffix in (".xlsx", ".xlsm", ".xltx"):
        sheets(filename, directory)
    elif suffix in (".doc", ".docm", ".dot", ".dotx", ".rtf", ".odt"):
        convert_office(filename, directory, "docx")
    elif suffix in (".ppt", ".pptm", ".pps", ".ppsx", ".pot", ".potx", ".odp"):
        convert_office(filename, directory, "pptx")
    elif suffix in (".xls", ".xlsb", ".xlt", ".ods"):
        convert_office(filename, directory, "xlsx")
    elif suffix == ".epub":
        epub(filename, directory)
    elif suffix in (".eml", ".mht", ".mhtml"):
        email_file(filename, directory)
    else:
        image_file(filename, directory)
    return {"sections": sections, "warnings": warnings}


if __name__ == "__main__":
    try:
        result = main(Path(sys.argv[1]), Path(sys.argv[2]))
    except ModuleNotFoundError as error:
        result = {"error": f"文档解析依赖缺失：{error.name}。请检查 Codex 本地运行环境或设置 CONTENT_STUDIO_PYTHON。"}
    except subprocess.TimeoutExpired:
        result = {"error": "文档转换超时，请拆分文件或另存为较新的格式后重试"}
    except Exception as error:
        result = {"error": str(error) or "文档无法解析，请确认文件完整且未加密"}
    print(json.dumps(result, ensure_ascii=False))
