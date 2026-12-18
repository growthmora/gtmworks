file: `plugin-image-fallback.test.mjs`
promise: #3697: gtmworks's plugin registers the image backend `codex-gemini` (image_fallback.py), ready only with a Gemini key and available only to a profile that names it; each request goes to Hermes's own ChatGPT backend first, over the plugin's own Python with stand-ins for the Engine's modules and a local server standing in for Gemini.
promise: OpenAI out (HTTP 429 or 5xx, no sign-in, a timeout or a request with no answer) sends the request to Gemini at 2K and returns its image, written to the Engine's ledger with its price and the profile; a content refusal, an image, a bad input and an edit of a given image stay OpenAI's and Gemini is not called.
promise: No cap, and a month with no cap of its own, is a cap of zero (a cap never renews by itself), the month's ledger at the cap is refused with an error that names the cap, last month's images do not count, and with no Gemini key the error says so.
promise: Since the review of #3713, each image is counted before Google is asked and released when Google refused it, a ledger that cannot be written never asks Google, an unreadable ledger line stops the fallback and names the line, and a price of zero is never taken (#3697).
promise: Each ledger record starts on a line of its own after an append cut short of its newline, a broken line of an earlier month does not stop this month (one of this month or of no readable month still does), and a ledger that is not UTF-8 answers `ledger_unreadable` (#3716).
runtime: 0.8 s
also guarded by: image-provider.test.mjs (the row offered to a Company with a Gemini key, applied to every Agent and given to a new Agent)
decision: new (#3697)
