import json, math, sys
# 사용: python3 mkcapital.py skorea_municipalities_geo_simple.json skorea_submunicipalities_geo_simple.json apps/web/lib/capitalMap.ts (shapely 필요)
# 원본: https://github.com/southkorea/southkorea-maps (kostat/2013/json)
from shapely.geometry import shape, mapping
from shapely.ops import unary_union
d=json.load(open(sys.argv[1]))
# 화성시 동탄구(2026.2.1 신설)는 2013년 경계의 동탄1·2·3동과 동탄면을 합친 것과 같다
DONGTAN={'3124044','3124060','3124061','3124062'}
sub=[shape(f['geometry']) for f in json.load(open(sys.argv[2]))['features'] if f['properties']['code'] in DONGTAN]
assert len(sub)==4
u=unary_union([g.buffer(2e-4) for g in sub]).buffer(-2e-4)  # 단순화하며 벌어진 실틈을 메운다
if u.geom_type=='MultiPolygon': u=max(u.geoms,key=lambda g:g.area)
from shapely.geometry import Polygon
d['features'].append({'properties':{'code':'dongtan'},'geometry':json.loads(json.dumps(mapping(Polygon(u.exterior))))})
TARGET={'31011':('수원시 장안구','41111'),'31013':('수원시 팔달구','41115'),'31014':('수원시 영통구','41117'),
'31021':('성남시 수정구','41131'),'31022':('성남시 중원구','41133'),'31023':('성남시 분당구','41135'),
'31042':('안양시 동안구','41173'),'31060':('광명시','41210'),'31110':('과천시','41290'),'31120':('구리시','41310'),
'31170':('의왕시','41430'),'31180':('하남시','41450'),'31192':('용인시 기흥구','41463'),'31193':('용인시 수지구','41465'),
'dongtan':('화성시 동탄구','41597')}
polys_of=lambda f: [f['geometry']['coordinates']] if f['geometry']['type']=='Polygon' else f['geometry']['coordinates']
lat0=37.4; k=math.cos(math.radians(lat0))
frame=[f for f in d['features'] if f['properties']['code'] in TARGET or f['properties']['code'].startswith('11')]
pts=[p for f in frame for poly in polys_of(f) for p in poly[0]]
minx=min(p[0] for p in pts)*k; maxx=max(p[0] for p in pts)*k
miny=min(p[1] for p in pts); maxy=max(p[1] for p in pts)
padf=0.03
w=maxx-minx; h=maxy-miny
minx-=w*padf; maxx+=w*padf; miny-=h*padf; maxy+=h*padf
W=1000; s=W/(maxx-minx); H=round((maxy-miny)*s)
proj=lambda p: ((p[0]*k-minx)*s, (maxy-p[1])*s)
def dp(points, eps):
    if len(points)<3: return points
    (x1,y1),(x2,y2)=points[0],points[-1]
    L=math.hypot(x2-x1,y2-y1)
    dmax,idx=0,0
    for i in range(1,len(points)-1):
        x0,y0=points[i]
        dd=abs((y2-y1)*x0-(x2-x1)*y0+x2*y1-y2*x1)/L if L>0 else math.hypot(x0-x1,y0-y1)
        if dd>dmax: dmax,idx=dd,i
    if dmax>eps: return dp(points[:idx+1],eps)[:-1]+dp(points[idx:],eps)
    return [points[0],points[-1]]
def path(f, eps=1.2):
    parts=[]; area=[]
    for poly in polys_of(f):
        r=dp([proj(p) for p in poly[0]],eps)
        if len(r)<4: continue
        xs=[x for x,_ in r]; ys=[y for _,y in r]
        if max(xs)<-50 or min(xs)>W+50 or max(ys)<-50 or min(ys)>H+50: continue
        area+=r; parts.append('M'+'L'.join(f'{x:.0f},{y:.0f}' for x,y in r[:-1])+'Z')
    return ''.join(parts), area
ctx=[]; seoul=[]; out=[]
for f in d['features']:
    c=f['properties']['code']
    if not (c.startswith('11') or c.startswith('31') or c.startswith('23') or c in TARGET): continue
    p,area=path(f, 1.5)
    if not p: continue
    if c in TARGET:
        name,lawd=TARGET[c]
        p,area=path(f,1.2)
        cx=sum(a[0] for a in area)/len(area); cy=sum(a[1] for a in area)/len(area)
        out.append({'code':lawd,'name':name,'d':p,'cx':round(cx),'cy':round(cy)})
    elif c.startswith('11'): seoul.append(p)
    else: ctx.append(p)
out.sort(key=lambda x:x['code'])
ts=f"""/**
 * 수도권 규제지역(경기 15곳) 지도 (SVG 경로, 1000 × {H}). 서울과 주변 시·군은 배경으로만 그린다.
 * 출처: 통계청 2013 시군구 경계, southkorea/southkorea-maps 가공본. 화성시 동탄구(2026.2.1 신설)는 읍면동 경계(동탄1·2·3동, 동탄면)를 합쳤다.
 * 등장방형 투영(위도 37.4° 보정) 후 Douglas-Peucker로 단순화했다.
 * code는 실거래가 API의 LAWD_CD.
 */
import type {{ MapDistrict }} from './seoulMap';

export const CAPITAL_MAP = {{ width: 1000, height: {H} }} as const;

/** 배경: 서울 전체 */
export const CAPITAL_SEOUL = {json.dumps(''.join(seoul))};
/** 배경: 그 밖의 경기·인천 */
export const CAPITAL_CONTEXT = {json.dumps(''.join(ctx))};

export const GYEONGGI_DISTRICTS: MapDistrict[] = {json.dumps(out, ensure_ascii=False, indent=2)};
"""
open(sys.argv[3],'w').write(ts)
print(H, len(ts), [(o['name'],o['cx'],o['cy']) for o in out])
