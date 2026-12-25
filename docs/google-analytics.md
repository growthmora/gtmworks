# Connect Google Analytics

[Google Analytics](https://analytics.google.com) reads how visitors find and use a company's site and app. gtmworks does
not ship its server: you make a key at Google and connect Google's official
[analytics-mcp](https://github.com/googleanalytics/google-analytics-mcp) from the apps sheet, and it runs in your Company's
work sandbox, where there is nothing to set up. Its card is the "A command in the work sandbox" card, already filled in,
with the read-only scope `analytics.readonly`.

This guide is written for **analytics-mcp 1.1.0**, and the card runs exactly that version (`analytics-mcp==1.1.0`). The
by-hand check named on the pull request, on the install after the release, is what confirms it against a live GA4
property; it has not been run against one here.

## 1. Make the read-only key

The server reads with a Google Cloud service account that is only a Viewer on the GA4 property:

1. In the [Google Cloud console](https://console.cloud.google.com), choose or make a project and enable the **Google
   Analytics Admin API** and the **Google Analytics Data API**.
2. In **IAM & Admin › Service Accounts**, make a service account for gtmworks and create a **JSON** key for it; download
   the file once.
3. In GA4, open **Admin › Property access management**, add the service account's email address (`…@….iam.gserviceaccount.com`)
   with the **Viewer** role only. Viewer is read-only; add no Editor or Marketer.

The service account's project id is read from the JSON file, so the card needs no other argument for it.

## 2. Connect it

In gtmworks, open Apps, pick **Google Analytics**. The card is filled in:

| Field | Value |
| --- | --- |
| Name | `google-analytics` |
| How it connects | A command in the work sandbox |
| Command | `env` |
| Arguments | `UV_PYTHON_PREFERENCE=only-system`, `/usr/local/bin/uvx`, `analytics-mcp==1.1.0`, one per line |
| Keys | `GOOGLE_APPLICATION_CREDENTIALS`, as a file |

Paste the whole JSON file's content beside `GOOGLE_APPLICATION_CREDENTIALS`; "Pass as a file path" is already on, so the
server gets the path of a file that holds it. Pick the Agents who get it and press **Test**: it lists the server's
tools. Press **Add**. Keys stay in the Engine (ADR 0061, spec #1019). The first Test downloads `analytics-mcp 1.1.0`
with the sandbox's own `uvx`, so it answers more slowly once. If Test lists nothing, the service account is not a Viewer
on the property.

A Google Analytics added before this card started the sandbox's own `uvx` starts `/home/pn/.local/bin/uvx`, and goes on
working while that file is there. A backup does not hold it: if the App stops answering after a restore, remove it and
add it again. Do the same with one added before the card had `UV_PYTHON_PREFERENCE=only-system`: it runs on whatever Python an
Agent's work downloads in the sandbox, not on the sandbox's own.
