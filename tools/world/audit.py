# Map-wide audit over the built chunk files: counts per defect class and the worst places.
import json,glob,os,math,collections,sys
ROOT=sys.argv[1] if len(sys.argv)>1 else '../world-data'
def pts(flat): return [(flat[k]/10,flat[k+1]/10) for k in range(0,len(flat)-1,2)]
def length(q): return sum(math.hypot(q[k+1][0]-q[k][0],q[k+1][1]-q[k][1]) for k in range(len(q)-1))
def near(q,x,z):
    best=(1e9,0,0)
    for k in range(len(q)-1):
        ax,az=q[k];bx,bz=q[k+1];dx,dz=bx-ax,bz-az;L=dx*dx+dz*dz
        if L<1e-9: continue
        t=max(0,min(1,((x-ax)*dx+(z-az)*dz)/L)); d=math.hypot(ax+dx*t-x,az+dz*t-z)
        if d<best[0]: best=(d,dx/math.sqrt(L),dz/math.sqrt(L))
    return best
def poly_area(q): return abs(sum(q[k][0]*q[(k+1)%len(q)][1]-q[(k+1)%len(q)][0]*q[k][1] for k in range(len(q))))/2
for w,dx in (('pittsburgh',0),('sanjose',16384)):
    man=json.load(open(f'{ROOT}/{w}/manifest.json'))
    files=glob.glob(f'{ROOT}/{w}/chunks/*.json')
    C=collections.Counter(); worst=collections.defaultdict(list)
    def hit(cls,score,x,z): C[cls]+=1; worst[cls].append((score,round(x+dx),round(z)))
    tiles=set()
    for f in files:
        i,j=map(int,os.path.basename(f)[:-5].split('_')); x0,z0=i*256,j*256
        tiles.add((i//2,j//2))
        c=json.load(open(f)); P=c.get('p',[])
        roads=[(p,pts(p['p'])) for p in P if p['k']=='road']
        C['chunks']+=1; C['roads']+=len(roads); C['walks']+=len(P)-len(roads)
        # bridges
        ends=collections.defaultdict(list)
        for p in P:
            if 'y' not in p: continue
            q=pts(p['p']); L=length(q)
            C['bridge pieces']+=1
            if p['k']=='road': C['road decks (paved as footpath today)']+=1
            if L>1:
                s=abs(p['y'][1]-p['y'][0])/L
                if s>0.10: hit('deck steeper than 10%',s,x0+q[0][0],z0+q[0][1])
            ends[(p['p'][0],p['p'][1])].append(p['y'][0]); ends[(p['p'][-2],p['p'][-1])].append(p['y'][1])
            if p['k']=='walk' and L>30:
                mx,mz=q[len(q)//2]
                for r,rq in roads:
                    if 'y' in r:
                        d,_,_=near(rq,mx,mz)
                        if d<r['w']/2+p['w']/2+9 and abs(p['y'][0]-r['y'][0])>1.0: hit('footway deck beside a road deck at another height',abs(p['y'][0]-r['y'][0]),x0+mx,z0+mz); break
        for k,v in ends.items():
            if len(v)>1 and max(v)-min(v)>0.3: hit('step where two decks meet',max(v)-min(v),x0+k[0]/10,z0+k[1]/10)
        # roads: twin carriageways drawn into each other, ends, junctions
        node=collections.Counter()
        for r,q in roads:
            for pt in set(zip(r['p'][0::2],r['p'][1::2])): node[pt]+=1
        for a,(r,q) in enumerate(roads):
            L=length(q)
            for e in ((r['p'][0],r['p'][1]),(r['p'][-2],r['p'][-1])):
                edge=min(e[0],e[1])<=1 or max(e[0],e[1])>=2559
                if edge: C['road ends at a chunk edge (must not be capped)']+=1
                elif node[e]>1: C['road ends at a junction (square today)']+=1
                else: C['road dead ends (square today)']+=1
            for pt in set(zip(r['p'][2:-2:2],r['p'][3:-2:2])):
                if node[pt]>1: C['junctions inside a road (centre line runs through today)']+=1
            if L<40: continue
            over=0;n=0
            for k in range(len(q)-1):
                mx,mz=(q[k][0]+q[k+1][0])/2,(q[k][1]+q[k+1][1])/2; seg=math.hypot(q[k+1][0]-q[k][0],q[k+1][1]-q[k][1])
                if seg<1e-6: continue
                ux,uz=(q[k+1][0]-q[k][0])/seg,(q[k+1][1]-q[k][1])/seg
                for b,(r2,q2) in enumerate(roads):
                    if b==a: continue
                    d,tx,tz=near(q2,mx,mz)
                    if 1.5<d<(r['w']+r2['w'])/2-0.5 and abs(ux*tx+uz*tz)>0.94: over+=seg; break
            if over>30: hit('road drawn into the one beside it (twin carriageways)',over,x0+q[len(q)//2][0],z0+q[len(q)//2][1])
        # trees standing in a carriageway
        T=c.get('t',[])
        for k in range(0,len(T)-1,2):
            x,z=T[k]/10,T[k+1]/10
            for r,q in roads:
                xs=[p[0] for p in q]; zs=[p[1] for p in q]
                if x<min(xs)-9 or x>max(xs)+9 or z<min(zs)-9 or z>max(zs)+9: continue
                if near(q,x,z)[0]<r['w']/2-0.3: hit('tree in a carriageway',r['w'],x0+x,z0+z); break
        C['trees']+=len(T)//2 if T and not isinstance(T[0],list) else 0
        # roofs and features
        for b in c.get('b',[]):
            h=b.get('h',0); q=pts(b['p']); ar=poly_area(q)
            if ar>1500: C['roofs over 1500 m2']+=1
        for ft in c.get('f',[]): C['feature:'+ft['k']]+=1
    # aerial tiles
    have={os.path.basename(f)[:-4]:os.path.getsize(f) for f in glob.glob(f'{ROOT}/{w}/aerial/*.jpg')}
    missing=[t for t in tiles if f'{t[0]}_{t[1]}' not in have]
    tiny=[(s,k) for k,s in have.items() if s<9000]
    print(f'\n== {w}: {C["chunks"]} chunks, {C["roads"]} roads, {C["walks"]} walks, {C["bridge pieces"]} bridge pieces')
    print(f'aerial tiles: {len(have)} present, {len(missing)} missing for chunks that exist, {len(tiny)} under 9 KB (likely blank): {sorted(tiny)[:8]}')
    for k,v in sorted(C.items()):
        if k in('chunks','roads','walks','bridge pieces','trees'): continue
        line=f'{v:7d}  {k}'
        if worst.get(k): line+='   worst: '+', '.join(f'({x},{z})' for s,x,z in sorted(worst[k],reverse=True)[:4])
        print(line)
