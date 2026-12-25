import os,sys,json,tempfile,pathlib
os.environ['HERMES_HOME']=tempfile.mkdtemp()
from hermes_cli import kanban_db as k, kanban_db_workspace as kw
from hermes_cli import kanban_db_connect as kc; kc.init_db()
with kc.connect_closing() as c:
    a=k.create_task(c,title='Plan',assignee='lead'); b=k.create_task(c,title='Landing page',assignee='seo',parents=[a])
    print('b waits:',k.get_task(c,b).status)
    k.complete_task(c,a,result='done',summary='plan'); print('b after a:',k.get_task(c,b).status)
    work=pathlib.Path(tempfile.mkdtemp())
    for n in (1,2):
        t=k.claim_task(c,b); import importlib; W=next(m for m in map(importlib.import_module,['hermes_cli.kanban_db','hermes_cli.kanban_db_workspace','hermes_cli.kanban_db_boards']) if hasattr(m,'resolve_workspace')) if 0 else k; w=kw.resolve_workspace(k.get_task(c,b)); kw.set_workspace_path(c,b,str(w)); f=pathlib.Path(w)/'page.html'; 
        ws=getattr(k,'workspaces_root',None)
        f.write_text(f'version {n}')
        run=k.get_task(c,b).current_run_id
        try: print('handed in',n,k.request_review(c,b,summary=f'summary {n}',metadata={'artifacts':[str(f)]},expected_run_id=run,with_reason=True))
        except Exception as e: print('ERR',type(e).__name__,e)
        r=k.claim_review_task(c,b) if hasattr(k,'claim_review_task') else None
        rid=k.get_task(c,b).current_run_id
        if n==1: print('changes',k.request_changes(c,b,reason='[1] “the best coffee”: we never say the best',expected_run_id=rid))
    print('attachments',[(x.filename if hasattr(x,'filename') else x, pathlib.Path(getattr(x,'stored_path','') or '/x').exists() and pathlib.Path(x.stored_path).read_text()) for x in k.list_attachments(c,b)])
    for e in k.list_events(c,b): print(e.kind, json.dumps(e.payload)[:230] if e.payload else '')
    print('parents',k.parent_ids(c,b)); print([ (r.outcome,r.summary) for r in k.list_runs(c,b)])
    print(k.build_worker_context(c,b)[:1500])
