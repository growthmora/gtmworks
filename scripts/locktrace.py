import sys, os
if 'gateway' in ' '.join(getattr(sys,'orig_argv',[])) :
    import threading, _thread, traceback, json, time, atexit
    RealLock, RealRLock = _thread.allocate_lock, threading.RLock
    held = threading.local(); guard = RealLock()
    edges = {}; loopset = {}; waits = {}; slow = []
    MAIN = threading.main_thread().ident
    def stack(skip=2, n=14):
        f = sys._getframe(skip); out=[]
        while f and len(out)<n:
            c=f.f_code; out.append(f"{c.co_filename.replace('/opt/hermes/','').replace('.venv/lib/python3.14/site-packages/','')}:{f.f_lineno}:{c.co_name}"); f=f.f_back
        return out
    def site():
        f=sys._getframe(2)
        while f and ('threading.py' in f.f_code.co_filename or 'queue.py' in f.f_code.co_filename or 'locktrace' in f.f_code.co_filename): f=f.f_back
        return f"{f.f_code.co_filename.replace('/opt/hermes/','')}:{f.f_lineno}" if f else '?'
    def tname():
        t=threading._active.get(_thread.get_ident()); return t.name if t else '?'
    def mine():
        try: return held.v
        except AttributeError: held.v=[]; return held.v
    class L:
        def __init__(s, real): s._r=real; s.site=site(); s.owner=None
        def acquire(s, blocking=True, timeout=-1):
            h=mine(); me=_thread.get_ident()
            if blocking and s not in h:
                ismain = me==MAIN
                for o in h:
                    k=(id(o),id(s))
                    if k not in edges: edges[k]=(o.site,s.site,tname(),ismain,timeout,stack(),[id(x) for x in h])
                if ismain and id(s) not in loopset: loopset[id(s)]=(s.site,timeout,stack())
            t=time.monotonic(); ok=s._r.acquire(blocking,timeout); d=time.monotonic()-t
            if d>0.05 and me==MAIN and len(slow)<200: slow.append((round(d,3),s.site,s.owner,stack()))
            if ok: h.append(s); s.owner=tname() if me!=MAIN else 'main'
            return ok
        def release(s):
            h=mine()
            for i in range(len(h)-1,-1,-1):
                if h[i] is s: del h[i]; break
            s._r.release()
        __enter__=acquire
        def __exit__(s,*a): s.release()
        def __getattr__(s,n): return getattr(s._r,n)
        def _at_fork_reinit(s): s._r._at_fork_reinit()
    class R(L):
        def _is_owned(s): return s._r._is_owned()
        def _release_save(s):
            h=mine(); n=sum(1 for x in h if x is s); held.v=[x for x in h if x is not s]; return (s._r._release_save(), n)
        def _acquire_restore(s, st): s._r._acquire_restore(st[0]); mine().extend([s]*st[1])
    threading.Lock=lambda: L(RealLock()); threading.RLock=lambda: R(RealRLock())
    import concurrent.futures._base as fb
    orig=fb.Future.result
    def result(self, timeout=None):
        h=list({id(x):x for x in mine()}.values())
        if h and not self.done():
            st=stack(); k=(tuple(sorted(id(x) for x in h)),st[0],st[1])
            if k not in waits: waits[k]=([(id(x),x.site) for x in h],tname(),timeout,st)
        return orig(self,timeout)
    fb.Future.result=result
    oj=threading.Thread.join
    def join(self, timeout=None):
        h=list({id(x):x for x in mine()}.values())
        if h and self.is_alive():
            st=stack(); k=('join',tuple(sorted(id(x) for x in h)),st[0])
            if k not in waits: waits[k]=([(id(x),x.site) for x in h],tname()+' JOIN '+self.name,timeout,st)
        return oj(self,timeout)
    threading.Thread.join=join
    ostart=threading.Thread.start
    def start(self):
        if self.name.startswith('plugin-load') or self.name.startswith('plugin'):
            inh=list({id(x):x for x in mine()}.values()); orun=self.run
            def run():
                held.v=list(inh); orun()
            self.run=run
        return ostart(self)
    threading.Thread.start=start
    def dump():
        while True:
            time.sleep(8)
            try:
                data={'edges':[[a,b,*v] for (a,b),v in list(edges.items())],'loop':{str(k):v for k,v in list(loopset.items())},'waits':list(waits.values()),'slow':list(slow)}
                p='/opt/data/locktrace.json'; open(p+'.t','w').write(json.dumps(data)); os.replace(p+'.t',p)
            except Exception as e: sys.stderr.write('locktrace '+repr(e)+'\n')
    _thread.start_new_thread(dump,())
