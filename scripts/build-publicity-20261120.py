"""Reproducible publicity brochure and typography pass for skill-generated DOCX.

Run with the bundled workspace Python. Word sources are in docs/publicity/20261120.
The brochure contains a labelled interface illustration, not customer data.
"""
from pathlib import Path
import math, shutil, json, re, sys
from copy import deepcopy
from docx import Document
from docx.shared import Inches, Pt, RGBColor
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from reportlab.pdfgen import canvas
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.lib.colors import HexColor, Color, white
from reportlab.lib.utils import ImageReader

ROOT=Path(__file__).resolve().parents[1]
DEST=ROOT/'delivery/推广资料-20261120'
PDF=ROOT/'output/pdf'
WORK=ROOT/'.local/guide-20261120'
FONT=Path('C:/Windows/Fonts')

def typography():
    files=[DEST/(n+'.docx') for n in sys.argv[1:]] if len(sys.argv)>1 else list(DEST.glob('*.docx'))
    for p in files:
        doc=Document(p)
        for sec in doc.sections:
            sec.page_width=Inches(8.5);sec.page_height=Inches(11)
            sec.top_margin=sec.bottom_margin=Inches(.8)
            sec.left_margin=sec.right_margin=Inches(.85)
        for name in ['Normal','Title','Heading 1','Heading 2','Heading 3','List Paragraph']:
            s=doc.styles[name];s.font.name='Calibri';s.font.color.rgb=RGBColor(0,0,0)
            s._element.get_or_add_rPr().rFonts.set(qn('w:eastAsia'),'Microsoft YaHei')
            if name=='Normal':
                s.font.size=Pt(11);s.paragraph_format.line_spacing=1.35
                s.paragraph_format.space_after=Pt(7)
            elif name=='Title':s.font.size=Pt(21)
            elif name=='Heading 1':s.font.size=Pt(16)
            elif name=='Heading 2':s.font.size=Pt(12.5)
            elif name=='Heading 3':s.font.size=Pt(11.5)
        for para in doc.paragraphs:
            if para.style.name=='Normal':para.paragraph_format.first_line_indent=Pt(0)
        if p.stem=='售前推广说明':
            doc.styles['Normal'].paragraph_format.line_spacing=1.25
            doc.styles['Normal'].paragraph_format.space_after=Pt(5)
            doc.styles['Heading 1'].paragraph_format.space_before=Pt(12)
            doc.styles['Heading 1'].paragraph_format.space_after=Pt(6)
            doc.styles['Heading 2'].paragraph_format.space_before=Pt(8)
            doc.styles['Heading 2'].paragraph_format.space_after=Pt(5)
            for para in doc.paragraphs:
                if para.text=='三 功能与实际使用价值':para.paragraph_format.page_break_before=True
        if p.stem=='宣传动画脚本':
            # Each numbered shot is a single production instruction; do not
            # strand its prompt on a different page from its time and voiceover.
            active=[]
            for para in doc.paragraphs:
                if para.style.name.startswith('Heading'):
                    if active:
                        for item in active[:-1]:item.paragraph_format.keep_with_next=True
                        active=[]
                    if para.text.startswith('镜头'):active=[para]
                elif active:active.append(para)
        for section in doc.sections:
            for para in section.header.paragraphs:
                pr=para._p.get_or_add_pPr()
                for border in list(pr.findall(qn('w:pBdr'))):pr.remove(border)
                for run in para.runs:run.font.color.rgb=RGBColor(0,0,0)
        for table in doc.tables:
            for i,row in enumerate(table.rows):
                if i==0:
                    repeat=OxmlElement('w:tblHeader');row._tr.get_or_add_trPr().append(repeat)
                for j,cell in enumerate(row.cells):
                    if len(row.cells)==3:cell.width=Inches([1.2,2.6,2.9][j])
                    for para in cell.paragraphs:
                        para.paragraph_format.line_spacing=1.25
                        for run in para.runs:run.font.size=Pt(10)
                    tcpr=cell._tc.get_or_add_tcPr();borders=OxmlElement('w:tcBorders')
                    for side in ['top','left','bottom','right']:
                        e=OxmlElement('w:'+side);e.set(qn('w:val'),'single');e.set(qn('w:sz'),'4');e.set(qn('w:color'),'D9D9D9');borders.append(e)
                    tcpr.append(borders)
                    if i<2:
                        for para in cell.paragraphs:para.paragraph_format.keep_with_next=True
        # Keep native clickable source URLs in both Word and its PDF export.
        paragraphs=list(doc.paragraphs)+[p for t in doc.tables for row in t.rows for cell in row.cells for p in cell.paragraphs]
        for para in paragraphs:
            for run in list(para.runs):
                value=run.text;matches=list(re.finditer(r'https?://[A-Za-z0-9_./?=#%&+~-]+',value))
                if not matches:continue
                parent=run._r.getparent();pos=parent.index(run._r);cursor=0
                for match in matches:
                    if match.start()>cursor:
                        piece=deepcopy(run._r)
                        for node in list(piece):
                            if node.tag!=qn('w:rPr'):piece.remove(node)
                        txt=OxmlElement('w:t');txt.text=value[cursor:match.start()];txt.set(qn('xml:space'),'preserve');piece.append(txt);parent.insert(pos,piece);pos+=1
                    link=OxmlElement('w:hyperlink');rid=para.part.relate_to(match.group(), 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink',is_external=True);link.set(qn('r:id'),rid)
                    r=OxmlElement('w:r');pr=OxmlElement('w:rPr');color=OxmlElement('w:color');color.set(qn('w:val'),'164E91');pr.append(color);r.append(pr);txt=OxmlElement('w:t');txt.text=match.group();r.append(txt);link.append(r);parent.insert(pos,link);pos+=1;cursor=match.end()
                if cursor<len(value):
                    piece=deepcopy(run._r)
                    for node in list(piece):
                        if node.tag!=qn('w:rPr'):piece.remove(node)
                    txt=OxmlElement('w:t');txt.text=value[cursor:];txt.set(qn('xml:space'),'preserve');piece.append(txt);parent.insert(pos,piece)
                parent.remove(run._r)
        doc.core_properties.author='河北企元数智科技有限公司'
        doc.core_properties.subject='中企展馆 2026年11月20日最新功能'
        doc.save(p)

def brochure():
    PDF.mkdir(parents=True,exist_ok=True);DEST.mkdir(parents=True,exist_ok=True)
    pdfmetrics.registerFont(TTFont('YaHei',str(FONT/'msyh.ttc'),subfontIndex=0))
    pdfmetrics.registerFont(TTFont('YaHeiBold',str(FONT/'msyhbd.ttc'),subfontIndex=0))
    p=PDF/'中企展馆宣传彩页.pdf'
    c=canvas.Canvas(str(p),pagesize=(595.276,841.89))
    c.setTitle('中企展馆企业展厅宣传彩页');c.setAuthor('河北企元数智科技有限公司')
    navy='#071B36';blue='#164E91';muted='#52657A';teal='#57D7C0'
    def rect(x,y,w,h,color,r=0,stroke=None):
        c.setFillColor(HexColor(color));c.setStrokeColor(HexColor(stroke or color));c.setLineWidth(.6)
        if r:c.roundRect(x,y,w,h,r,fill=1,stroke=bool(stroke))
        else:c.rect(x,y,w,h,fill=1,stroke=bool(stroke))
    def text(x,y,s,size=11,color=navy,bold=False):
        c.setFillColor(HexColor(color));c.setFont('YaHeiBold' if bold else 'YaHei',size);c.drawString(x,y,s)
    def lines(x,y,items,size=10,color=muted,leading=17):
        for i,s in enumerate(items):text(x,y-i*leading,s,size,color)
    rect(0,0,595.276,841.89,'#FFFFFF');rect(0,494,595.276,348,navy)
    # Brand icon follows the existing tractor mark, using vector strokes.
    c.saveState();c.translate(34,786);c.scale(.72,.72);c.setStrokeColor(HexColor('#DCEAFF'));c.setLineWidth(2.2)
    c.circle(19,18,7,stroke=1,fill=0);c.circle(35,15,4,stroke=1,fill=0)
    shape=c.beginPath();shape.moveTo(16,20);shape.lineTo(16,32);shape.lineTo(26,32);shape.lineTo(29,24);shape.lineTo(36,24);shape.lineTo(36,16);shape.moveTo(22,32);shape.lineTo(22,37);shape.moveTo(30,24);shape.lineTo(30,34);shape.lineTo(34,34);c.drawPath(shape);c.restoreState()
    text(75,801,'中企展馆',20,'#FFFFFF',True);text(75,785,'制造企业线上展厅',9.5,'#BED0E5')
    text(34,740,'把企业和产品资料',28,'#FFFFFF',True)
    text(34,700,'集中成一个线上展厅',28,'#FFFFFF',True)
    text(34,671,'让客户更方便地了解你的工厂',13,'#BFD2EB')
    # Deliberately generic diagram, no private account or customer content.
    rect(34,516,527,129,'#FFFFFF',10);rect(34,623,527,22,'#EAF1F9',10)
    for i,color in enumerate(['#99ABC0','#B9C7D8','#D2DCE8']):rect(47+i*10,631,4,4,color,2)
    text(438,630,'企业展厅 · 示意',8,muted)
    rect(46,529,90,81,'#F0F5FB',5);text(56,588,'企业介绍',10,blue,True)
    for y,w in [(571,64),(561,53),(551,60)]:rect(56,y,w,3,'#C3D2E4',1)
    for i,label in enumerate(['产品与型号','参数与图纸','画册与视频']):
        x=147+i*134;rect(x,529,124,81,'#F8FAFD',5,stroke='#DDE7F2')
        # abstract mechanical component illustration
        c.setStrokeColor(HexColor('#8FA9C9'));c.setLineWidth(1)
        c.circle(x+27,581,9,stroke=1,fill=0);c.circle(x+27,581,3,stroke=1,fill=0)
        c.line(x+36,581,x+65,581);c.line(x+65,581,x+74,591);c.line(x+65,581,x+74,571)
        text(x+12,544,label,9.4,blue,True)
    text(34,464,'有画册，建馆少些重复录入',21,blue,True)
    text(34,442,'AI辅助整理，企业核对，产品分批办理。',11,muted)
    cards=[
        (34,331,'01','画册整理成草稿',['上传PDF或图片，整理企业、产品、','型号参数及图片，核对后再提交。']),
        (305,331,'02','企业与产品分开办',['企业单独提交，产品分批办理；','从原任务续办，保留已保存成果。']),
        (34,226,'03','照片画册视频集中管',['视频按需自动转换编码；手机网页','和安卓App均可使用。']),
        (305,226,'04','展厅分享更方便',['复制网址，保存二维码或海报；','客户查看产品后，按电话或微信联系。'])]
    for x,y,n,title,body in cards:
        rect(x,y,256,91,'#F3F7FC',7)
        text(x+13,y+65,n,10,blue,True);text(x+40,y+64,title,12,navy,True)
        lines(x+13,y+41,body,10,muted,17)
    text(34,202,'免费注册  →  完善资料  →  厂商核对提交  →  平台审核  →  分享展厅',9.5,blue,True)
    rect(34,78,527,108,navy,8)
    text(50,153,'基础入驻免费',22,'#FFFFFF',True)
    text(50,120,'zqzhg.com',22,teal,True)
    text(50,96,'从一款产品开始，完善企业展示',10,'#CCDAEB')
    c.drawImage(ImageReader(str(WORK/'join-qr.png')),449,96,width=82,height=82,mask='auto')
    text(457,85,'扫码了解并入驻',8,'#FFFFFF')
    c.linkURL('https://zqzhg.com/join',(34,78,561,186),relative=0)
    lines(34,59,['AI辅助整理须人工核对，公开展示须平台审核。默认存储300 MiB，视频最长5分钟；',
        '实际额度和文件限制以后台为准。当前AI功能未新增收费或自动扣费，服务以官网现行说明为准。'],7.4,muted,12)
    text(34,24,'河北企元数智科技有限公司',7.7,muted)
    text(420,24,'2026年11月 · zqzhg.com',7.7,muted)
    c.save();shutil.copy2(p,DEST/p.name)
    print(json.dumps({'brochure':str(p),'bytes':p.stat().st_size},ensure_ascii=False))

if __name__=='__main__':typography();brochure()
