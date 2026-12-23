"""The control of #4198's probe: the same handler ``ctx.call_mcp`` uses, called in the management process."""
from fastapi import APIRouter
from starlette.concurrency import run_in_threadpool

router = APIRouter()


@router.post("/call")
async def call(body: dict):
    from hermes_cli.web_routers._common import scoped_to_thread
    from tools.mcp_tool_handlers import _make_tool_handler
    return {"raw": await scoped_to_thread(body["profile"], lambda: _make_tool_handler(body["server"], body["tool"], 10)({}))}
