import re, math
from lxml import etree
NS={'s':'http://www.w3.org/2000/svg','x':'http://www.w3.org/1999/xlink'}
def mat_mul(a,b):  # 2x3 affine as (a,b,c,d,e,f): x'=a x + c y + e, y'=b x + d y + f
    return (a[0]*b[0]+a[2]*b[1], a[1]*b[0]+a[3]*b[1], a[0]*b[2]+a[2]*b[3], a[1]*b[2]+a[3]*b[3], a[0]*b[4]+a[2]*b[5]+a[4], a[1]*b[4]+a[3]*b[5]+a[5])
I=(1,0,0,1,0,0)
def parse_tf(t):
    m=I
    for name,args in re.findall(r'(\w+)\s*\(([^)]*)\)',t or ''):
        v=[float(x) for x in re.findall(r'-?[\d.]+(?:e-?\d+)?',args)]
        if name=='translate': n=(1,0,0,1,v[0],v[1] if len(v)>1 else 0)
        elif name=='scale': n=(v[0],0,0,v[1] if len(v)>1 else v[0],0,0)
        elif name=='matrix': n=tuple(v)
        elif name=='rotate':
            r=math.radians(v[0]);c,s=math.cos(r),math.sin(r);n=(c,s,-s,c,0,0)
            if len(v)==3: n=mat_mul(mat_mul((1,0,0,1,v[1],v[2]),n),(1,0,0,1,-v[1],-v[2]))
        else: n=I
        m=mat_mul(m,n)
    return m
def ap(m,p): return (m[0]*p[0]+m[2]*p[1]+m[4], m[1]*p[0]+m[3]*p[1]+m[5])
TOK=re.compile(r'[MmLlHhVvCcSsQqTtAaZz]|-?(?:\d+\.?\d*|\.\d+)(?:e-?\d+)?')
def path_polys(d):
    toks=TOK.findall(d);i=0;cmd=None;cur=(0,0);start=(0,0);polys=[];pts=[]
    def num():
        nonlocal i; v=float(toks[i]); i+=1; return v
    while i<len(toks):
        t=toks[i]
        if re.match(r'[A-Za-z]',t): cmd=t;i+=1
        if cmd in 'Zz':
            if pts: polys.append((pts,True))
            pts=[];cur=start;cmd=None;continue
        rel=cmd.islower();C=cmd.upper()
        if C=='M':
            x,y=num(),num();cur=(cur[0]+x,cur[1]+y) if rel else (x,y)
            if pts: polys.append((pts,False))
            pts=[cur];start=cur;cmd='l' if rel else 'L';continue
        if C=='L': x,y=num(),num();cur=(cur[0]+x,cur[1]+y) if rel else (x,y)
        elif C=='H': x=num();cur=(cur[0]+x if rel else x,cur[1])
        elif C=='V': y=num();cur=(cur[0],cur[1]+y if rel else y)
        elif C=='C':
            for _ in range(2): num();num()
            x,y=num(),num();cur=(cur[0]+x,cur[1]+y) if rel else (x,y)
        elif C in 'SQ':
            num();num();x,y=num(),num();cur=(cur[0]+x,cur[1]+y) if rel else (x,y)
        elif C=='T': x,y=num(),num();cur=(cur[0]+x,cur[1]+y) if rel else (x,y)
        elif C=='A':
            for _ in range(5): num()
            x,y=num(),num();cur=(cur[0]+x,cur[1]+y) if rel else (x,y)
        pts.append(cur)
    if pts: polys.append((pts,False))
    return polys
def shapes(el,m):
    """all polygons (svg coords) under element el with accumulated transform m"""
    out=[]
    tag=etree.QName(el).localname
    m=mat_mul(m,parse_tf(el.get('transform')))
    if tag=='path': out+= [([ap(m,p) for p in ps],cl) for ps,cl in path_polys(el.get('d',''))]
    elif tag=='rect':
        x,y,w,h=[float(el.get(k,0)) for k in ('x','y','width','height')]
        out.append(([ap(m,p) for p in [(x,y),(x+w,y),(x+w,y+h),(x,y+h)]],True))
    elif tag in ('polygon','polyline'):
        v=[float(x) for x in re.findall(r'-?[\d.]+(?:e-?\d+)?',el.get('points',''))]
        out.append(([ap(m,(v[k],v[k+1])) for k in range(0,len(v)-1,2)],tag=='polygon'))
    elif tag=='use':
        ref=el.get('{http://www.w3.org/1999/xlink}href') or el.get('href')
        tgt=el.getroottree().getroot().xpath('//*[@id=$i]',i=ref[1:])
        if tgt: out+=shapes(tgt[0],mat_mul(m,(1,0,0,1,float(el.get('x',0)),float(el.get('y',0)))))
    for ch in el:
        if isinstance(ch.tag,str) and etree.QName(ch).localname not in ('defs','style','title'): out+=shapes(ch,m)
    return out
def ancestors_tf(el):
    chain=[];p=el.getparent()
    while p is not None: chain.append(p);p=p.getparent()
    m=I
    for a in reversed(chain): m=mat_mul(m,parse_tf(a.get('transform')))
    return m
def layer(root,lid):
    els=root.xpath('//*[@id=$i]',i=lid)
    out=[]
    for e in els: out+=shapes(e,ancestors_tf(e))
    return out
