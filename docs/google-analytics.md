# Connect Google Analytics

[Google Analytics](https://analytics.google.com) reads how visitors find and use a company's site and app. gtmworks does
not ship its server: you put Google's official [analytics-mcp](https://github.com/googleanalytics/google-analytics-mcp) in
your Company's work sandbox and connect it from the apps sheet. Its card is the "A command in the work sandbox" card,
already filled in, with the read-only scope `analytics.readonly`.

This guide is written for **analytics-mcp 1.1.0**, and the card runs exactly that version (`analytics-mcp==1.1.0`). The
by-hand check named on the pull request, on the install after the release, is what confirms it against a live GA4
property; it has not been run against one here.

## 1. Open a shell in the Company's work sandbox

On the server, as the user who runs gtmworks, find the Company's sandbox and open a shell in it as its work user:

```sh
docker ps --filter name=gtmworks-sandbox- --format '{{.Names}}'
docker exec -it --user pn gtmworks-sandbox-<name> sh
```

Every command after this runs in that shell.

## 2. Put uv in the sandbox's home

The card runs `/home/pn/.local/bin/uvx`. If the sandbox image does not have it, put **uv 0.13.10**, which carries `uvx`, in
the work user's home. The home is on the Company work disk and kept across a sandbox restart and an update, out of the
Library; it is not in a backup, so after restoring one run this step again.

The sandbox has no curl guarantee, so fetch the release with Node and extract the two programs. The sandbox runs on amd64
or arm64; the commands pick the release with `uname -m`:

```sh
mkdir -p /home/pn/.local/bin
case "$(uname -m)" in
  x86_64) uv_name=uv-x86_64-unknown-linux-gnu ;;
  aarch64) uv_name=uv-aarch64-unknown-linux-gnu ;;
  *) echo "unsupported machine $(uname -m): the sandbox runs on amd64 or arm64" >&2; exit 1 ;;
esac
node -e 'fetch(process.argv[1]).then(r=>{if(!r.ok)throw new Error(r.status);return r.arrayBuffer()}).then(b=>require("fs").writeFileSync("/tmp/uv.tar.gz",Buffer.from(b)))' "https://github.com/astral-sh/uv/releases/download/0.13.10/$uv_name.tar.gz"
tar -xzf /tmp/uv.tar.gz -C /tmp
cp "/tmp/$uv_name/uv" "/tmp/$uv_name/uvx" /home/pn/.local/bin/
rm -rf /tmp/uv.tar.gz "/tmp/$uv_name"
/home/pn/.local/bin/uvx --version
```

It prints `uvx 0.13.10`. The first Test downloads `analytics-mcp 1.1.0` into the same home, so it needs the Company's
work disk and answers more slowly once.

## 3. Make the read-only key

The server reads with a Google Cloud service account that is only a Viewer on the GA4 property:

1. In the [Google Cloud console](https://console.cloud.google.com), choose or make a project and enable the **Google
   Analytics Admin API** and the **Google Analytics Data API**.
2. In **IAM & Admin › Service Accounts**, make a service account for gtmworks and create a **JSON** key for it; download
   the file once.
3. In GA4, open **Admin › Property access management**, add the service account's email address (`…@….iam.gserviceaccount.com`)
   with the **Viewer** role only. Viewer is read-only; add no Editor or Marketer.

The service account's project id is read from the JSON file, so the card needs no other argument for it.

## 4. Connect it

In gtmworks, open Apps, pick **Google Analytics**. The card is filled in:

| Field | Value |
| --- | --- |
| Name | `google-analytics` |
| How it connects | A command in the work sandbox |
| Command | `/home/pn/.local/bin/uvx` |
| Arguments | `analytics-mcp==1.1.0` |
| Keys | `GOOGLE_APPLICATION_CREDENTIALS`, as a file |

Paste the whole JSON file's content beside `GOOGLE_APPLICATION_CREDENTIALS`; "Pass as a file path" is already on, so the server gets
the path of a file that holds it. Pick the Agents who get it and press **Test**: it lists the server's tools. Press **Add**.
Keys stay in the Engine (ADR 0061, spec #1019). If Test lists nothing, `uvx` is not where the card says (step 2), or the
service account is not a Viewer on the property.
