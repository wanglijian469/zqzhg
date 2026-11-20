from pathlib import Path
import re,json
R=Path(__file__).resolve().parents[1];D=R/'delivery/推广资料-20261120';D.mkdir(parents=True,exist_ok=True);s=(R/'docs/publicity/20261120/宣传动画脚本.md').read_text(encoding='utf8')
part=s.split('## 三 九个镜头分镜',1)[1].split('## 四',1)[0];shots=[]
for i,block in enumerate(re.split(r'\n### ',part)[1:],1):
    title=block.splitlines()[0];start,end=map(int,re.search(r'时间(\d+)至(\d+)秒',block).groups())
    get=lambda name:re.search(name+'：(.+)',block).group(1).strip()
    shots.append({'shot':i,'title':title,'start_seconds':start,'end_seconds':end,'voiceover':get('旁白'),'overlay_text':get('屏幕文案'),'generation_prompt':get('GPT画面提示词')})
assert len(shots)==9 and shots[0]['start_seconds']==0 and shots[-1]['end_seconds']==90
assert all(shots[i]['end_seconds']==shots[i+1]['start_seconds'] for i in range(8))
data={'title':'中企展馆90秒宣传动画','aspect_ratio':'9:16','duration_seconds':90,'fps':25,'script_only':True,'subtitle_timing':'预排时间轴，实际配音后校准','shots':shots}
(D/'动画分镜.json').write_text(json.dumps(data,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
def time(x):
    ms=round(x*1000);return '%02d:%02d:%02d,%03d'%(ms//3600000,ms//60000%60,ms//1000%60,ms%1000)
subs=[]
for shot in shots:
    # Split at punctuation, proportional timing is a draft for the editor.
    clauses=re.findall(r'[^，。？！]+[，。？！]?',shot['voiceover']);groups=[];line=''
    for clause in clauses:
        if line and len(line)+len(clause)>28:groups.append(line);line=''
        line+=clause
    if line:groups.append(line)
    n=sum(map(len,groups));cursor=shot['start_seconds']
    for idx,g in enumerate(groups):
        finish=shot['end_seconds'] if idx==len(groups)-1 else cursor+(shot['end_seconds']-shot['start_seconds'])*len(g)/n
        lines=[];remaining=g
        while len(remaining)>16:
            breaks=[m.end() for m in re.finditer(r'[，。？！]',remaining[:16]) if m.end()>=5]
            if breaks:cut=breaks[-1]
            else:
                ends=[m.end() for m in re.finditer(r'[A-Za-z0-9./]+|.',remaining) if m.end()<=16]
                cut=ends[-1] if ends else len(remaining)
            lines.append(remaining[:cut].strip());remaining=remaining[cut:].strip()
        if remaining:lines.append(remaining)
        wrapped='\n'.join(lines)
        subs.append(str(len(subs)+1)+'\n'+time(cursor)+' --> '+time(finish)+'\n'+wrapped);cursor=finish
(D/'90秒旁白预排字幕.srt').write_text('\n\n'.join(subs)+'\n',encoding='utf-8-sig')
print(json.dumps({'shots':len(shots),'subtitles':len(subs),'seconds':90}))
