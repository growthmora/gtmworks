"""A person's side of a Bot Chat turn, as the Engine's own Desktop and CLI take it: attach to the
Engine's gateway socket through its own gateway client (hermes_cli.gateway_client.connect_gateway), wait
for one pending prompt of a kind on a session, and answer it. This is a probe helper, not part of the
product; run.sh's probe starts it inside the Engine's container, where that socket lives.

Arguments: <profile> <session id> <clarify|approval> <answer-or-choice> [timeout seconds] [signal path] [delay seconds]
The answer waits for the signal file when one is given, so the probe can read the Run and try its own route first;
without a signal it waits the delay (or not at all).
Prints ``ATTACHED``, then ``PROMPT {json}`` for the prompt, then ``ANSWERED {json}`` after the answer.
"""
import asyncio
import json
import sys
import time
from pathlib import Path

profile, session, kind, value = sys.argv[1:5]
timeout = float(sys.argv[5]) if len(sys.argv) > 5 else 120.0
signal = sys.argv[6] if len(sys.argv) > 6 else ''
answer_delay = float(sys.argv[7]) if len(sys.argv) > 7 else 0.0
home = Path('/opt/data') if profile == 'default' else Path('/opt/data/profiles') / profile


async def main():
    from hermes_cli.gateway_client import connect_gateway
    from hermes_cli.gateway_runtime import attachable, discover_gateway_endpoint

    deadline = time.monotonic() + timeout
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
        print('ATTACHED running=%r prompts=%r' % (snap.get('running'), snap.get('prompts')), flush=True)
        while time.monotonic() < deadline:
            snap = await client.rpc('session.resume', session_id=session, omit_messages=True)
            prompt = next((p for p in snap.get('prompts') or [] if p.get('kind') == kind), None)
            if prompt is not None:
                print('PROMPT ' + json.dumps(prompt), flush=True)
                if signal:
                    while not Path(signal).exists() and time.monotonic() < deadline:
                        await asyncio.sleep(0.5)
                elif answer_delay:
                    await asyncio.sleep(answer_delay)
                if kind == 'clarify':
                    answer = await client.rpc('clarify.respond', session_id=session,
                                              execution_generation=prompt['execution_generation'],
                                              prompt_id=prompt['prompt_id'], answer=value)
                else:
                    answer = await client.rpc('approval.respond', session_id=session,
                                              execution_generation=prompt['execution_generation'],
                                              prompt_id=prompt['prompt_id'], choice=value)
                print('ANSWERED ' + json.dumps(answer), flush=True)
                return 0
            await asyncio.sleep(1)
    print('NO PROMPT', flush=True)
    return 1


raise SystemExit(asyncio.run(main()))
