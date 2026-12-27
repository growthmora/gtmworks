"""A viewer of a Bot Chat for the probe of #5412 (subagents.mjs starts it inside the Engine's container): attach to the
gateway's socket as hermes_cli does, and obey one command a line from stdin, printing every `subagent.*` frame, and each
Turn's start and end, as they come.

Arguments: <profile> <session id>. A command is `{"method": ..., "params": {...}}`; `session_id` is added. A method
`plugin:<name>` runs that method of gtmworks's plugin route (team_watch.py) over the same client. Prints
``ATTACHED {json}``, ``FRAME {json}``, ``ANSWER {json}``.
"""
import asyncio
import importlib.util
import json
import sys
from pathlib import Path

profile, session = sys.argv[1:3]
home = Path('/opt/data') if profile == 'default' else Path('/opt/data/profiles') / profile


def plugin():
    spec = importlib.util.spec_from_file_location('team_watch', next(Path('/opt/hermes/plugins/gtmworks').rglob('team_watch.py')))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


async def main():
    from hermes_cli.gateway_client import connect_gateway
    from hermes_cli.gateway_runtime import attachable, discover_gateway_endpoint

    endpoint = None
    for _ in range(60):
        discovery = discover_gateway_endpoint(home, timeout=5)
        if attachable(discovery):
            endpoint = discovery.endpoint
            break
        await asyncio.sleep(1)
    if endpoint is None:
        print('NO ENDPOINT', flush=True)
        return 1
    async with connect_gateway(endpoint) as client:
        snap = await client.rpc('session.resume', session_id=session, omit_messages=True)
        print('ATTACHED ' + json.dumps({key: snap.get(key) for key in ('running', 'execution_generation', 'last_sequence', 'replay_epoch')}), flush=True)

        async def frames():
            while True:
                frame = await client.events.get()
                if isinstance(frame, Exception):
                    raise frame
                params = frame.get('params') or {}
                kind = str(params.get('type'))
                if params.get('session_id') == session and (kind.startswith('subagent.') or kind in ('message.start', 'message.complete')):
                    print('FRAME ' + json.dumps(params), flush=True)

        async def commands():
            loop = asyncio.get_running_loop()
            while True:
                line = await loop.run_in_executor(None, sys.stdin.readline)
                if not line.strip():
                    return
                asked = json.loads(line)
                try:
                    if asked['method'].startswith('plugin:'):
                        result = await plugin().METHODS[asked['method'][7:]](client, session, asked.get('params', {}))
                    else:
                        result = await client.rpc(asked['method'], session_id=session, **asked.get('params', {}))
                    answer = {'result': result}
                except Exception as exc:  # the probe prints the Engine's refusal as it is
                    answer = {'error': str(exc), 'code': getattr(exc, 'code', None)}
                print('ANSWER ' + json.dumps(answer), flush=True)

        reading = asyncio.create_task(frames())
        await commands()
        reading.cancel()
    return 0


raise SystemExit(asyncio.run(main()))
