import json,sys
d=json.load(open(sys.argv[1])); loop=d['loop']
print('edges',len(d['edges']),'loop locks',len(loop),'waits',len(d['waits']))
adj={}
for a,b,sa,sb,th,ismain,to,st in d['edges']: adj.setdefault(a,{})[b]=(sa,sb,th,ismain,to,st)
# waits holding a lock the loop also takes
for hs,th,to,st in d['waits']:
    hit=[h for h in hs if str(h[0]) in loop]
    if hit and th!='MainThread': print('WAIT holding loop lock',hit,th,'timeout',to,'\n   ',' < '.join(st[:9]),'\n   LOOP:',' < '.join(loop[str(hit[0][0])][2][:10]))
seen=set()
for a in adj:
    for b,e in adj[a].items():
        r=adj.get(b,{}).get(a)
        if r and (b,a) not in seen and (e[3] or r[3]):
            seen.add((a,b)); print('ABBA',e[0],'<->',e[1]); 
            for x in (e,r): print('   ',x[2],'timeout',x[4],' < '.join(x[5][:9]))
print('SLOW'); 
for s in sorted(d['slow'],key=lambda x:-x[0])[:12]: print(s[0],s[1],'held by',s[2],' < '.join(s[3][:8]))
