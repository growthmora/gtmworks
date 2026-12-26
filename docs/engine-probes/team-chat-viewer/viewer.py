"""A viewer of a Bot Chat, as the Engine's own Desktop and CLI are one: attach to the Engine's gateway socket through
its own gateway client (hermes_cli.gateway_client.connect_gateway), `session.resume` the chat, and print every frame the
gateway sends while a turn runs. This is a probe helper, not part of the product; run.sh's probe starts it inside the
Engine's container, where that socket lives.

Arguments: <profile> <session id> <seconds to listen> [stop after seconds]
With a fourth argument the viewer sends `session.interrupt` that long after the turn's `message.start`, with the turn's own
execution generation, and prints the answer.
Prints ``ATTACHED {json}``, then ``FRAME <seconds> {json}`` for each frame, ``STOP {json}`` for the interrupt's answer,
and ``DONE`` at the end.
"""
import asyncio
import json
import sys
import time
from pathlib import Path

profile, session = sys.argv[1:3]
listen = float(sys.argv[3]) if len(sys.argv) > 3 else 30.0
stop_after = float(sys.argv[4]) if len(sys.argv) > 4 else None
home = Path('/opt/data') if profile == 'default' else Path('/opt/data/profiles') / profile


def short(value, limit=160):
    """A frame's payload, with long text cut: the probe records the shape of a frame, not a transcript."""
    if isinstance(value, str):
        return value if len(value) <= limit else value[:limit] + '…'
    if isinstance(value, list):
        return [short(item, limit) for item in value[:8]]
    if isinstance(value, dict):
        return {key: short(item, limit) for key, item in list(value.items())[:24]}
    return value


async def main():
    from hermes_cli.gateway_client import GatewayClientError, connect_gateway
    from hermes_cli.gateway_runtime import attachable, discover_gateway_endpoint

    deadline = time.monotonic() + 60
    endpoint = None
    while time.monotonic() < deadline:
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
        print('ATTACHED ' + json.dumps({key: snap.get(key) for key in (
            'running', 'execution_generation', 'last_sequence', 'prompts', 'pending')}), flush=True)
        started = time.monotonic()
        first = None
        stopped = False
        while time.monotonic() - started < listen:
            try:
                frame = await asyncio.wait_for(client.events.get(), timeout=0.5)
            except asyncio.TimeoutError:
                frame = None
            if isinstance(frame, GatewayClientError):
                print('DISCONNECTED', flush=True)
                return 1
            if frame is not None:
                if first is None and (frame.get('params') or {}).get('type') == 'message.start':
                    first = time.monotonic()
                print('FRAME %.1f %s' % (time.monotonic() - started, json.dumps(short(frame))), flush=True)
            if stop_after is not None and not stopped and first is not None and time.monotonic() - first >= stop_after:
                stopped = True
                now = await client.rpc('session.resume', session_id=session, omit_messages=True)
                try:
                    answer = await client.rpc('session.interrupt', session_id=session,
                                              execution_generation=now.get('execution_generation'))
                except Exception as exc:  # the probe prints the Engine's refusal as it is
                    answer = {'error': str(exc), 'code': getattr(exc, 'code', None), 'data': getattr(exc, 'data', None)}
                print('STOP ' + json.dumps({'running': now.get('running'),
                                            'execution_generation': now.get('execution_generation'),
                                            'answer': short(answer)}), flush=True)
    print('DONE', flush=True)
    return 0


raise SystemExit(asyncio.run(main()))
