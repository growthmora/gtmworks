"""An Agent's images when OpenAI is out (#3697): the image backend ``codex-gemini``, registered by gtmworks's plugin on
every profile (ADR 0039), so a profile whose ``image_gen.provider`` names it keeps resolving after the Engine's container
is recreated: nothing is copied into the Engine's own plugin folder.

Each ``image_generate`` call goes to Hermes's own ChatGPT backend (``openai-codex``) first, unchanged. Only when OpenAI is
out (HTTP 429, a usage or rate limit, no or a refused sign-in, a timeout, a 5xx) is the same request sent to Google's
image model at 2K, and never after a content refusal: a prompt OpenAI refused is not tried elsewhere. Any other OpenAI
failure is answered as OpenAI gave it.

Gemini spends money, so it runs only under the Company's cap for the calendar month in US dollars, written for the whole
Engine in the root profile's ``config.yaml`` as a map of month to dollars, ``image_gen.codex-gemini.monthly_caps_usd:
{"2026-12": 10}``. A month with no entry has a cap of zero: Gemini is never called, and a cap never renews by itself, so
each month's spending is a yes of its own (money stays with Omar). Each fallback image is written, with its price, to a ledger beside the Engine's root plugin data
(``plugin-data/gtmworks/image-fallback/ledger.jsonl``), which every profile of the Engine shares; the month's sum of that
ledger is what the cap is measured against, and a call that would pass it is refused with an error that names the cap.
Each image is counted before Google is asked for it, and released only when Google's answer says nothing was made, so a
call that dies or a ledger write that fails after Google answered never leaves a paid image uncounted; a ledger line that
cannot be read is unknown spending, and stops the fallback until a person mends it (#3713 review). Only the current
month's lines are read strictly: a broken line whose month can be read (its ``month``, or the month of its ``at``) and is
an earlier one stops nothing, and each record starts on a line of its own even after an append was cut short (#3716).
A person mends the ledger by replacing each unreadable line with a reservation at the price of one image, under the
Engine-wide lock beside it (``ledger.lock``) or with the Engine stopped, for example
``{"id": "mended-1", "month": "2026-12", "price_usd": 0.06, "mended": true}``: an image that may have been paid is
counted, never dropped.
The ledger is about Agents' spending, not people, and lives in the Engine (ADR 0033). One fallback runs at a time across
the Engine, its Gemini call included, so two cannot both pass the cap: the fallback is the rare path, and a wait there is
cheaper than a month past its cap.

The row reads ``ready`` in the Engine's picker only with a Gemini key (``GEMINI_API_KEY``, the Engine's own name for
it), so gtmworks's image setting offers it only to a Company that has one (lib/image-provider.mjs).

What it leans on, in the pinned Engine: ``ctx.register_image_gen_provider`` and ``agent.image_gen_provider`` (the
provider base, ``save_b64_image``, ``success_response`` and ``error_response``), ``agent.image_gen_registry.get_provider``
for the ChatGPT backend, ``hermes_cli.config.get_env_value`` for the key, ``hermes_constants.get_default_hermes_root``
for the root, and the error text the ChatGPT backend writes (``Codex images API returned HTTP <status>: …``,
plugins/image_gen/openai-codex)."""
from __future__ import annotations

import base64
import json
import os
import re
import time
import uuid
import urllib.error
import urllib.request
from pathlib import Path

PROVIDER_ID = "codex-gemini"
LABEL = "OpenAI, then Gemini when OpenAI is out"
OPENAI_ID = "openai-codex"
KEY = "GEMINI_API_KEY"
ALIAS = "GOOGLE_API_KEY"
BASE = "https://generativelanguage.googleapis.com"
# Google's Nano Banana image model and its price for one image at 2K, each one setting of the root config's
# ``image_gen.codex-gemini`` (``model``, ``price_usd``) when Google changes them.
MODEL = "gemini-nano-banana-3"
# Google's price at 2K is $0.050 an image (ai.google.dev/gemini-api/docs/pricing, 2026-12-18); $0.06 is counted so the
# prompt's input tokens stay inside the cap, as the hand-made bridge on rs-learning counted it.
PRICE_USD = 0.06
SIZE = "2K"
TIMEOUT = 180
# Hermes's three aspects, as the ratios Gemini takes, the same shapes as OpenAI's 1536x1024, 1024x1024 and 1024x1536.
RATIOS = {"landscape": "3:2", "square": "1:1", "portrait": "2:3"}

# A content refusal is checked first: a prompt OpenAI's safety system refused is never sent on.
REFUSED = re.compile(r"moderation|safety|content[ _-]?policy|policy[ _-]?violation|rejected as a result", re.I)
# OpenAI out: its status, its limits, or a request that never got an answer. The ChatGPT backend flattens the request's
# exception into its text (``… via Codex auth failed: <exception>``), and an httpx timeout's text is often empty, so an
# empty exception text is a request with no answer too.
OPENAI_OUT = re.compile(r"HTTP (?:429|401|403|5\d\d)\b|usage[ _-]?limit|rate[ _-]?limit|too many requests|quota|timed? ?out|timeout|"
                        r"connection attempts failed|connect(?:ion)? ?(?:error|refused|reset)|temporarily unavailable|"
                        r"name or service not known|via Codex auth failed:\s*$", re.I)
# The month a broken ledger line names, from its ``month`` or the start of its ``at`` (#3716).
LEDGER_MONTH = re.compile(rb'"(?:month|at)"\s*:\s*"(\d{4}-\d{2})')
# What OpenAI said, kept short in the ledger and in an error.
SAID_LIMIT = 300


def openai_is_out(result) -> bool:
    """True when the ChatGPT backend's answer says OpenAI cannot serve now; False for an image, a content refusal, or a
    failure of the request itself (a bad input image, an empty answer), which Gemini would not fix."""
    if not isinstance(result, dict) or result.get("success"):
        return False
    said = str(result.get("error") or "")
    if REFUSED.search(said) or result.get("error_type") in ("content_refused", "content_policy_violation"):
        return False
    return result.get("error_type") == "auth_required" or bool(OPENAI_OUT.search(said))


def _root() -> Path:
    from hermes_constants import get_default_hermes_root
    return Path(get_default_hermes_root())


def settings() -> dict:
    """The Engine-wide ``image_gen.codex-gemini`` block of the root profile's config, ``{}`` when none."""
    try:
        from hermes_cli.config import read_user_config_raw
        config = read_user_config_raw(_root() / "config.yaml")
    except Exception:  # noqa: BLE001 - a config that cannot be read holds no cap, which is a cap of zero
        return {}
    block = (config.get("image_gen") or {}).get(PROVIDER_ID) if isinstance(config.get("image_gen"), dict) else None
    return block if isinstance(block, dict) else {}


def _number(value):
    if isinstance(value, bool):
        return None
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    return number if number >= 0 and number == number and number != float("inf") else None


def cap(this_month: str) -> float:
    """This month's cap in US dollars; none, or one that is not a number, is zero."""
    caps = settings().get("monthly_caps_usd")
    return (_number(caps.get(this_month)) if isinstance(caps, dict) else None) or 0.0


def price() -> float:
    """The price counted for one image: a price of zero or less would let Gemini run uncounted, so it is never taken."""
    value = _number(settings().get("price_usd"))
    return value if value else PRICE_USD


def model() -> str:
    value = settings().get("model")
    return value.strip() if isinstance(value, str) and re.fullmatch(r"[\w.-]{1,100}", value.strip()) else MODEL


def configured():
    try:
        from hermes_cli.config import load_config_readonly
        value = ((load_config_readonly() or {}).get("image_gen") or {}).get("provider")
    except Exception:  # noqa: BLE001 - a config that cannot be read names no backend
        return None
    return value.strip() if isinstance(value, str) else None


def gemini_key():
    from hermes_cli.config import get_env_value
    return get_env_value(KEY) or get_env_value(ALIAS) or None


def ledger_path() -> Path:
    return _root() / "plugin-data" / "gtmworks" / "image-fallback" / "ledger.jsonl"


def _now() -> str:
    return time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())


def month(now=None) -> str:
    return time.strftime("%Y-%m", time.gmtime(time.time() if now is None else now))


class Unreadable(Exception):
    """A ledger line that cannot be read: its spending is unknown, so no more is spent until a person mends it."""


def spent(path: Path, this_month: str) -> float:
    """The month's spending from the ledger: each reservation's price, less the reservations released as never paid
    (#3713 review). A line of this month, or of no readable month, that cannot be read raises ``Unreadable``, never
    counts as nothing; a broken line of an earlier month is skipped (#3716)."""
    reserved, released = {}, set()
    try:
        lines = path.read_bytes().split(b"\n")
    except FileNotFoundError:
        return 0.0
    for number, raw in enumerate(lines, 1):
        if not raw.strip():
            continue
        try:
            entry = json.loads(raw.decode("utf-8", errors="strict"))
        except (UnicodeDecodeError, ValueError):
            entry = None
        if not isinstance(entry, dict):
            # A broken line of an earlier month stops nothing now (#3716); one whose month cannot be read may be this
            # month's spending, so it stops the fallback.
            if _month_of(raw) not in (None, this_month):
                continue
            raise Unreadable(f"line {number} of {path}")
        if entry.get("released"):
            released.add(str(entry["released"]))
        elif entry.get("month") == this_month and "price_usd" in entry:
            value = _number(entry.get("price_usd"))
            if value is None:
                raise Unreadable(f"line {number} of {path}")
            reserved[str(entry.get("id") or f"line-{number}")] = value
    return round(sum(value for key, value in reserved.items() if key not in released), 6)


def _month_of(raw: bytes):
    """The month a broken ledger line names, from its ``month`` or the start of its ``at``; None when it names none."""
    found = LEDGER_MONTH.search(raw)
    return found.group(1).decode("ascii") if found else None


def _append(path: Path, entry: dict) -> None:
    """One record on a line of its own: a last line cut short of its newline is ended first (#3716)."""
    with open(path, "a+b") as ledger:
        ledger.seek(0, os.SEEK_END)
        start = b""
        if ledger.tell():
            ledger.seek(-1, os.SEEK_END)
            start = b"" if ledger.read(1) == b"\n" else b"\n"
        ledger.write(start + (json.dumps(entry, ensure_ascii=False) + "\n").encode("utf-8"))
        ledger.flush()
        os.fsync(ledger.fileno())


class _Locked:
    """The ledger held by one call at a time across every profile's process, so two fallbacks cannot both pass the cap."""

    def __init__(self, path: Path):
        self.path = path.with_suffix(".lock")

    def __enter__(self):
        import fcntl
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self.handle = open(self.path, "a+")
        fcntl.flock(self.handle, fcntl.LOCK_EX)
        return self

    def __exit__(self, *exc):
        import fcntl
        fcntl.flock(self.handle, fcntl.LOCK_UN)
        self.handle.close()


def _gemini_request(key: str, name: str, prompt: str, aspect: str) -> dict:
    base = (os.environ.get("GEMINI_BASE_URL") or BASE).rstrip("/")
    body = {"contents": [{"role": "user", "parts": [{"text": prompt}]}],
            "generationConfig": {"responseModalities": ["IMAGE"],
                                 "imageConfig": {"aspectRatio": RATIOS.get(aspect, "1:1"), "imageSize": SIZE}}}
    request = urllib.request.Request(f"{base}/v1beta/models/{name}:generateContent", data=json.dumps(body).encode("utf-8"),
                                     headers={"Content-Type": "application/json", "x-goog-api-key": key}, method="POST")
    with urllib.request.urlopen(request, timeout=TIMEOUT) as response:
        return json.loads(response.read().decode("utf-8"))


def _image_of(answer: dict):
    """``(base64, mime, None)`` of the first image Gemini answered, or ``(None, why, error_type)`` when it answered none."""
    blocked = (answer.get("promptFeedback") or {}).get("blockReason") if isinstance(answer, dict) else None
    if blocked:
        return None, f"Gemini refused the prompt ({blocked})", "content_refused"
    for candidate in (answer.get("candidates") or []) if isinstance(answer, dict) else []:
        for part in ((candidate or {}).get("content") or {}).get("parts") or []:
            data = (part or {}).get("inlineData") or (part or {}).get("inline_data") or {}
            if isinstance(data.get("data"), str) and data["data"]:
                return data["data"], data.get("mimeType") or data.get("mime_type") or "image/png", None
        reason = (candidate or {}).get("finishReason")
        if reason and reason != "STOP":
            return None, f"Gemini made no image ({reason})", "content_refused" if "SAFETY" in reason or "PROHIBITED" in reason else "empty_response"
    return None, "Gemini's answer held no image", "empty_response"


def make_provider():
    """The provider, built only when the Engine registers it, so the plugin loads where the Engine's modules are not."""
    from agent.image_gen_provider import (DEFAULT_ASPECT_RATIO, ImageGenProvider, error_response, resolve_aspect_ratio,
                                          save_b64_image, success_response)

    class CodexGemini(ImageGenProvider):
        @property
        def name(self) -> str:
            return PROVIDER_ID

        @property
        def display_name(self) -> str:
            return LABEL

        def is_available(self) -> bool:
            # Only a profile whose ``image_gen.provider`` names this backend, with a Gemini key: a profile that names no
            # backend is given the one available backend by the Engine (agent/image_gen_registry.py), and this one must
            # never make a second, nor be chosen for a person who did not pick it.
            return configured() == PROVIDER_ID and bool(gemini_key())

        def get_setup_schema(self) -> dict:
            return {"name": LABEL, "badge": "paid fallback",
                    "tag": ("OpenAI through the ChatGPT sign-in first; Google's Nano Banana at 2K only when OpenAI is out, "
                            "under the Company's monthly cap"),
                    "env_vars": [{"key": KEY, "prompt": "Gemini API key", "url": "https://aistudio.google.com/app/apikey"}]}

        def list_models(self) -> list:
            return [{"id": "openai-then-gemini", "display": "OpenAI, then Nano Banana at 2K", "price": f"${price():.3f}/fallback image"}]

        def capabilities(self) -> dict:
            openai = self._openai()
            return openai.capabilities() if openai else {"modalities": ["text"], "max_reference_images": 0}

        @staticmethod
        def _openai():
            from agent.image_gen_registry import get_provider
            return get_provider(OPENAI_ID)

        def generate(self, prompt: str, aspect_ratio: str = DEFAULT_ASPECT_RATIO, *, image_url=None,
                     reference_image_urls=None, **kwargs) -> dict:
            aspect = resolve_aspect_ratio(aspect_ratio)
            openai = self._openai()
            if openai is None:
                first = error_response(error="The ChatGPT image backend is not registered", error_type="auth_required",
                                       provider=OPENAI_ID, prompt=prompt or "", aspect_ratio=aspect)
            else:
                first = openai.generate(prompt, aspect_ratio, image_url=image_url, reference_image_urls=reference_image_urls,
                                        **kwargs)
            if not openai_is_out(first):
                return first
            # Gemini makes a new image from the words only: an edit of a given image stays OpenAI's.
            if image_url or reference_image_urls:
                return first
            said = str(first.get("error") or "")[:SAID_LIMIT]
            return fallback(prompt, aspect, said, save_b64_image, success_response, error_response)

    return CodexGemini()


def fallback(prompt, aspect, said, save_b64_image, success_response, error_response) -> dict:
    """Gemini's image for a request OpenAI could not serve, under the month's cap, written to the ledger with its price."""
    name, cost = model(), price()

    def fail(error, error_type):
        return error_response(error=f"{error} (OpenAI was out: {said})", error_type=error_type, provider=PROVIDER_ID,
                              model=name, prompt=prompt or "", aspect_ratio=aspect)

    prompt = (prompt or "").strip()
    if not prompt:
        return fail("Prompt is required and must be a non-empty string", "invalid_prompt")
    key = gemini_key()
    if not key:
        return fail(f"No Gemini key ({KEY}) is set, so no fallback image was made", "auth_required")
    path = ledger_path()
    with _Locked(path):
        this_month = month()
        limit = cap(this_month)
        try:
            used = spent(path, this_month)
        except Unreadable as unread:
            return fail(f"The Gemini fallback's ledger cannot be read at {unread}, so its spending is unknown and no "
                        "fallback image was made", "ledger_unreadable")
        # A month with no cap of its own spends nothing, whatever an image is counted at.
        if limit <= 0 or used + cost > limit + 1e-9:
            return fail(f"The Gemini fallback's monthly cap of ${limit:.2f} is reached for {this_month} "
                        f"(${used:.2f} spent, an image costs ${cost:.3f}), so no fallback image was made",
                        "monthly_cap_reached")
        # The image is counted before Google is asked for it (#3713 review): a call that dies, or a ledger that cannot be
        # written after Google answered, can never leave a paid image uncounted. The reservation is released only when
        # Google's answer says nothing was made; a call with no answer keeps it, as it may have been paid.
        reservation = uuid.uuid4().hex
        try:
            _append(path, {"id": reservation, "at": _now(),
                           "month": this_month, "model": name, "size": SIZE, "price_usd": cost, "profile": _profile(),
                           "openai": said})
        except OSError as error:
            return fail(f"The Gemini fallback's ledger cannot be written: {error}, so no fallback image was made",
                        "io_error")

        def release(error, error_type):
            try:
                _append(path, {"released": reservation, "at": _now()})
            except OSError:
                pass  # a release not written keeps the image counted, which only spends less
            return fail(error, error_type)

        try:
            answer = _gemini_request(key, name, prompt, aspect)
        except urllib.error.HTTPError as error:
            body = error.read().decode("utf-8", "replace")[:SAID_LIMIT] if error.fp else ""
            return release(f"Gemini returned HTTP {error.code}: {body}", "api_error")
        except Exception as error:  # noqa: BLE001 - the network's fault is the call's answer, not the Engine's
            return fail(f"Gemini could not be reached: {error}", "api_error")
        data, mime, kind = _image_of(answer)
        if data is None:
            return release(mime, kind)
        extension = {"image/jpeg": "jpg", "image/webp": "webp"}.get(mime, "png")
        try:
            # Its ``at`` gives the line a readable month, so a broken one of an earlier month stops nothing (#3716).
            _append(path, {"made": reservation, "at": _now(),
                           "usage": answer.get("usageMetadata") if isinstance(answer, dict) else None})
        except OSError:
            pass  # the image is counted by its reservation already
        try:
            base64.b64decode(data, validate=True)  # bytes that are not base64 are no image to save
            saved = save_b64_image(data, prefix=f"gemini_{name}", extension=extension)
        except Exception as error:  # noqa: BLE001
            return fail(f"Could not save Gemini's image: {error}", "io_error")
    return success_response(image=str(saved), model=name, prompt=prompt, aspect_ratio=aspect, provider=PROVIDER_ID,
                            extra={"fallback": "gemini", "size": SIZE, "price_usd": cost, "openai_error": said,
                                   "month_spent_usd": round(used + cost, 6), "monthly_cap_usd": limit})


def _profile() -> str:
    try:
        from hermes_constants import get_hermes_home
        return Path(get_hermes_home()).name
    except Exception:  # noqa: BLE001
        return ""


def register(ctx) -> None:
    """Registered on every profile; an Engine without image backends for plugins is left as it is."""
    add = getattr(ctx, "register_image_gen_provider", None)
    if add is None:
        return
    try:
        add(make_provider())
    except ImportError:
        return
