"""Synthetic fixtures for the importer, not user-facing artifact outputs."""
import sys
import zipfile
from email.message import EmailMessage
from pathlib import Path
from PIL import Image, ImageDraw
from reportlab.pdfgen import canvas
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.cidfonts import UnicodeCIDFont
from pypdf import PdfReader, PdfWriter
from docx import Document
from docx.shared import Inches as WordInches
from pptx import Presentation
from pptx.util import Inches
from openpyxl import Workbook

root = Path(sys.argv[1])
root.mkdir(parents=True, exist_ok=True)
image = Image.new("RGB", (320, 160), "#e1eacf")
ImageDraw.Draw(image).text((20, 30), "SCAN AND IMAGE FIXTURE", fill="#21382b")
for suffix, format in [("png", "PNG"), ("bmp", "BMP"), ("tiff", "TIFF")]:
    image.save(root / f"picture.{suffix}", format=format)

pdfmetrics.registerFont(UnicodeCIDFont("STSong-Light"))
pdf = canvas.Canvas(str(root / "document.pdf"))
pdf.setFont("STSong-Light", 18)
pdf.drawString(40, 750, "\u7b2c\u4e00\u9875 \u4e2d\u6587\u8bed\u4e49\u5c42 PDF \u7b2c\u4e00\u9875")
pdf.showPage()
pdf.setFont("STSong-Light", 18)
pdf.drawString(40, 750, "\u7b2c\u4e8c\u9875 PDF Page Two")
pdf.save()
scan = canvas.Canvas(str(root / "scanned.pdf"))
scan.drawImage(str(root / "picture.png"), 50, 500, width=320, height=160)
scan.save()
writer = PdfWriter()
for page in PdfReader(root / "document.pdf").pages:
    writer.add_page(page)
writer.encrypt("synthetic-test-password")
with open(root / "encrypted.pdf", "wb") as output:
    writer.write(output)

document = Document()
document.add_heading("Word section one", level=1)
document.add_paragraph("DOCX paragraph preserves \u4e2d\u6587\u77e5\u8bc6\u70b9")
table = document.add_table(rows=2, cols=2)
table.cell(0, 0).text, table.cell(0, 1).text = "\u9879\u76ee", "\u6570\u91cf"
table.cell(1, 0).text, table.cell(1, 1).text = "\u8bed\u4e49\u5c42", "0"
document.add_picture(str(root / "picture.png"), width=WordInches(1))
document.add_heading("Word section two", level=1)
document.add_paragraph("Second section contents")
document.save(root / "word.docx")

presentation = Presentation()
for index in range(2):
    slide = presentation.slides.add_slide(presentation.slide_layouts[5])
    slide.shapes.title.text = f"PPTX slide {index + 1} \u4e2d\u6587"
    box = slide.shapes.add_textbox(Inches(1), Inches(1), Inches(5), Inches(1))
    box.text_frame.text = f"Slide body {index + 1} Business semantics"
    slide.notes_slide.notes_text_frame.text = f"Speaker notes {index + 1}"
    slide.shapes.add_picture(str(root / "picture.png"), Inches(1), Inches(3), width=Inches(2))
    if index == 1:
        table = slide.shapes.add_table(2, 2, Inches(4), Inches(3), Inches(3), Inches(1)).table
        table.cell(0, 0).text, table.cell(0, 1).text = "Name", "Count"
        table.cell(1, 0).text, table.cell(1, 1).text = "Data", "42"
presentation.save(root / "slides.pptx")

workbook = Workbook()
sheet = workbook.active
sheet.title = "\u4e2d\u6587\u5de5\u4f5c\u8868"
sheet.append(["Name", "Quantity", "Calculation"])
sheet.append(["\u4ea7\u54c1\u7532", 0, "=B2+1"])
for i in range(3, 122):
    sheet.append([f"Product-{i}", i, False])
second = workbook.create_sheet("Second")
second.append(["Second sheet", "preserved"])
workbook.save(root / "workbook.xlsx")

(root / "chinese.txt").write_bytes("\u4e2d\u6587\u7f16\u7801\u6750\u6599 GB18030".encode("gb18030"))
(root / "utf16.txt").write_text("UTF16 \u4e2d\u6587\u5185\u5bb9", encoding="utf-16")
(root / "notes.yaml").write_text("subject: \u8bed\u4e49\u5c42\ncount: 2", encoding="utf-8")
(root / "table.tsv").write_text("\u9879\u76ee\t\u6570\u91cf\n\u7532\t0\n\u4e59\t2", encoding="utf-8")
(root / "source.py").write_text("# Python source\nprint('semantic layer')\n", encoding="utf-8")
(root / "email.eml").write_text("Subject: Import test\nContent-Type: text/plain; charset=utf-8\n\nEmail \u4e2d\u6587\u6b63\u6587", encoding="utf-8")
(root / "bad.pdf").write_text("this is not a PDF", encoding="utf-8")
(root / "example.rtf").write_text(r"{\rtf1\ansi RTF source content}")

with zipfile.ZipFile(root / "book.epub", "w") as archive:
    archive.writestr("META-INF/container.xml", '<container xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf"/></rootfiles></container>')
    archive.writestr("OEBPS/content.opf", '<package xmlns="http://www.idpf.org/2007/opf"><manifest><item id="one" href="chapter%201.xhtml"/></manifest><spine><itemref idref="one"/></spine></package>')
    archive.writestr("OEBPS/chapter 1.xhtml", '<html><body><h1>EPUB \u7b2c\u4e00\u7ae0</h1><p>Book excerpt</p><script>script must not be imported</script></body></html>')
message = EmailMessage()
message["Subject"] = "MHTML fixture"
message.set_content('<html><body><h1>MHTML \u6807\u9898</h1><p>Archived article text</p></body></html>', subtype="html", charset="utf-8")
(root / "archive.mhtml").write_bytes(message.as_bytes())
