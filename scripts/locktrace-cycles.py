import json,sys
d=json.load(open(sys.argv[1])); adj={}
for e in d['edges']:
    a,b,sa,sb,th,m,to,st,h=e
    if to not in (-1,) and to<1: continue
    adj.setdefault(a,{})[b]=e
sites=set(); n=0
skip=('asyncio','concurrent/futures','logging')
def ok(path):
    es=[adj[path[i]][path[(i+1)%len(path)]] for i in range(len(path))]
    if len({x[4] for x in es})<2: return
    # a gate lock common to all makes it safe
    g=set.intersection(*[set(x[8])-set(path) for x in es])
    if g: return
    if any(any(k in x[2] for k in skip) for x in es): return
    key=tuple(sorted(x[2]+x[3] for x in es))
    if key in sites: return
    sites.add(key); print('CYCLE',len(path),'loop' if any(x[5] for x in es) else '')
    for x in es: print('  ',x[4],':',x[2],'->',x[3],'| ',' < '.join(y.split('/')[-1] for y in x[7][:11]))
for a in list(adj):
    for b in adj[a]:
        if b in adj and a in adj[b] and a<b: ok([a,b])
        for c in adj.get(b,{}):
            if c!=a and c in adj and a in adj[c] and a<b and a<c: ok([a,b,c])
print('edges',len(d['edges']),'cycles',len(sites))
