# The work sandbox every Company's Agents run in (ADR 0018): the Engine's own sandbox image, unmodified, with the work
# tools, Arabic fonts, an ordinary user and an sshd that accepts a key and no password.
#
# The base is the image the pinned Engine uses for its sandboxed terminal and screen (v0.23.0). The pin is here and
# nowhere else: the tag names the reviewed release and the digest the reviewed bytes, so a re-pushed tag cannot change
# what an install runs. `lib/work-sandbox-image.mjs` reads this line and fails when it is not tag@sha256.
#
# The browser stage comes first and alone, so CI builds just it for every platform the release builds (#572): that
# needs no package download under emulation, and a platform whose browser is not where this step looks fails there,
# before a release does.
FROM nousresearch/hermes-sandbox:desktop@sha256:df6768a595eaa09a9549237533421bf0557221ec0c13a825c9c202a13ddd37bb AS browser

USER root

# Chromium is the browser the base image already ships for Playwright, which is the one the Engine's screen drives. One
# browser, not two, so a page an Agent renders is the page the screen shows. How an Agent's own command starts it is in the
# file `chromium`. Hermes gives the Screen's own Browser button the first Chromium it finds under /opt/playwright
# (bots/desktop/sandbox_host.py `_CHROMIUM_PROBE`), with its own flags and no window size, so a folder that sorts first there
# leads the button to `chromium` too (#5401); its icon is the logo beside it.
# Playwright names Chromium's folder for the platform: chrome-linux64 on amd64, chrome-linux-arm64 on arm64 (#572). The
# release builds both; any other platform stops here with its name, and so does a platform whose folder is missing.
RUN set -eux; \
    arch=$(dpkg --print-architecture); \
    case "$arch" in \
      amd64) folder=chrome-linux64 ;; \
      arm64) folder=chrome-linux-arm64 ;; \
      *) echo "no Chromium folder is known for $arch" >&2; exit 1 ;; \
    esac; \
    chrome=$(find /opt/playwright -maxdepth 3 -type f -path "*/$folder/chrome" | head -n 1); \
    test -n "$chrome" || { echo "no Chromium at /opt/playwright/*/$folder/chrome on $arch" >&2; exit 1; }; \
    mkdir -p /usr/local/lib/gtmworks; \
    ln -s "$chrome" /usr/local/lib/gtmworks/chrome; \
    button="/opt/playwright/chromium-0-gtmworks/$folder"; mkdir -p "$button"; \
    ln -s "$(dirname "$chrome")/product_logo_48.png" "$button/product_logo_48.png"; \
    printf '#!/bin/sh\nexec /usr/local/bin/chromium "$@"\n' > "$button/chrome"; chmod 0755 "$button/chrome"
COPY --chmod=0755 chromium /usr/local/bin/chromium
# The browser's bar "Chrome for Testing ... is only for automated testing", which --test-type no longer hides, is hidden by
# this managed policy, which leaves every other message of the browser as it is (--disable-infobars would hide them all;
# both measured on 159.0.8154.6, #5401).
RUN install -d /etc/opt/chrome_for_testing/policies/managed \
 && echo '{"CommandLineFlagSecurityWarningsEnabled": false}' > /etc/opt/chrome_for_testing/policies/managed/gtmworks.json

FROM browser

# The work tools a marketer's job needs, the Arabic fonts a rendered image or video is drawn in, and what the `ssh`
# backend needs to reach this container: sshd, and `ss` so an install owner can see what listens. e2fsprogs is for the
# Company's work disk, which the installer makes and resizes with this image (work-disk, #507); the sandbox never runs it.
#
# And what a person's files need that an Agent cannot install for itself, as it is an ordinary user (a Python or Node
# package it can, below): LibreOffice, with no screen of its own, makes a PDF or a picture of a Word, Excel or PowerPoint
# file, opens the old formats and works out a sheet's formulas (342 MB of the image, the one large thing here); poppler
# reads a PDF's text and draws its pages, which Hermes tells an Agent to do with a scanned one (tools/read_extract.py); and
# bsdtar opens a RAR or a 7z (1 MB). Carlito has Calibri's widths, so a Word file breaks its lines where its writer saw them.
RUN apt-get update \
 && apt-get install --yes --no-install-recommends \
      e2fsprogs \
      ffmpeg \
      fonts-crosextra-carlito \
      fonts-noto-core \
      iproute2 \
      libarchive-tools \
      libreoffice-calc-nogui \
      libreoffice-impress-nogui \
      libreoffice-writer-nogui \
      openssh-server \
      poppler-utils \
 && rm -rf /var/lib/apt/lists/*

# The Python libraries Hermes tells an Agent it has, in the image's own Python, which is what an Agent's terminal and code
# both run: the versions and the reasons are in the file. They sit in the system's site-packages, which Python reads after
# the Agent's own (~/.local), so a version an Agent installs for itself is the one it gets. A virtual environment does not
# see them, as before, so a command server uvx starts keeps to its own.
# pip trusts the build machine's extra CA, when scripts/docker-build.sh hands one over as the secret build-ca (a cloud
# session's network, #562, #5623), for this step only: no layer keeps it, and a build without it sets nothing.
COPY requirements.txt /usr/local/lib/gtmworks/requirements.txt
RUN --mount=type=secret,id=build-ca if [ -f /run/secrets/build-ca ]; then export PIP_CERT=/run/secrets/build-ca; fi; \
    pip install --no-cache-dir --disable-pip-version-check --root-user-action=ignore \
      --no-deps --only-binary=:all: --require-hashes --requirement /usr/local/lib/gtmworks/requirements.txt \
 && pip check

# What an Agent installs for itself is found by its name, in the chat it installed it in and in the next. pip puts a program
# in ~/.local/bin, which no login had on its path until a chat began after the first; and `npm install -g` wrote in /usr/local,
# which nothing here can (the container's root is read-only, scripts/engine-template.yml). The home is on the Company's work
# disk, so it is there after a restart and an update. sshd_config says the same to a session that is no login.
RUN printf '%s\n' 'PATH="$HOME/.local/bin:$PATH"' 'export NPM_CONFIG_PREFIX="$HOME/.local"' > /etc/profile.d/gtmworks.sh

# The package makes host keys when it installs; no key is baked into an image every install runs, so the entrypoint makes
# them when a container starts. No authorized key is here either: the public key arrives at run time.
RUN rm -f /etc/ssh/ssh_host_*

# The work user is the base image's own ordinary user: uid 1000, no password, no groups, no sudo. The Engine's ssh
# backend syncs into this home, and the Company's work folder is mounted at /work.
RUN set -eux; \
    install -d -o pn -g pn -m 700 /home/pn/.ssh /home/pn/.ssh-host; \
    install -d -o pn -g pn -m 755 /work

# The Engine's own disk is not here, but Hermes names files on it to an Agent: a Skill's scripts, the whole of a long answer.
# gtmworks's plugin copies the one a tool call names (lib/engine/gtmworks-plugin/told_files.py), and this leads the Engine's
# path to the folder of the work disk it writes them in.
RUN install -d /opt/data && ln -s /home/pn/.hermes/profiles /opt/data/profiles

COPY sshd_config /etc/ssh/sshd_config
COPY entrypoint.sh /usr/local/bin/work-sandbox-entrypoint
COPY work-shell /usr/local/bin/work-shell
# The Company's exit (#394): the HTTP proxy the template runs from this same image as a container of its own, so an install
# carries no second image for it and the exit is pinned with the release as the sandbox is. The sandbox never runs it.
COPY exit.py /usr/local/lib/gtmworks/exit.py
# A Python command server reaches a public HTTPS host through the exit, as a Node one already does by NODE_USE_ENV_PROXY
# (#2252): Python has no such switch, so the image ships a sitecustomize that tunnels http.client's HTTPS connections
# through HTTPS_PROXY. It sits in the standard library's folder, which a virtual environment uv or venv makes from this
# Python keeps on its path, so uvx's server imports it; a base image already shipping one stops the build here.
# agent_code.py beside it is what it does for an Agent's own Python code: it works in the Agent's folder.
COPY sitecustomize.py agent_code.py /usr/local/lib/gtmworks/
RUN set -eux; \
    stdlib=$(python3 -c 'import sysconfig; print(sysconfig.get_path("stdlib"))'); \
    test ! -e "$stdlib/sitecustomize.py"; \
    cp /usr/local/lib/gtmworks/sitecustomize.py /usr/local/lib/gtmworks/agent_code.py "$stdlib/"
# The Company's work disk (#507, ADR 0032): the installer's one-off helper runs this fixed command from this image, as root
# with a loop device and the Docker daemon's mount namespace; the sandbox itself, its user and its Agents never run it.
COPY work-disk /usr/local/bin/work-disk
RUN chmod 0755 /usr/local/bin/work-sandbox-entrypoint /usr/local/bin/work-shell /usr/local/bin/work-disk \
 && chmod 0644 /usr/local/lib/gtmworks/*.py
# sshd starts every session through the user's login shell, which is where an Agent's own start folder is made before the
# Engine's command runs (work-shell, #393).
RUN set -eux; \
    if command -v usermod > /dev/null 2>&1; then usermod --shell /usr/local/bin/work-shell pn; \
    else sed -i 's#^\(pn:[^:]*:[^:]*:[^:]*:[^:]*:[^:]*:\).*$#\1/usr/local/bin/work-shell#' /etc/passwd; fi; \
    test "$(getent passwd pn | cut -d: -f7)" = /usr/local/bin/work-shell

# No host key and no authorized key are in the image: the entrypoint makes a host key when the container starts and takes
# the public key that arrives at run time, in SSH_AUTHORIZED_KEY or in the file SSH_AUTHORIZED_KEYS_FILE names.
ENV LANG=C.UTF-8 \
    LC_ALL=C.UTF-8 \
    HOME=/home/pn \
    SSH_AUTHORIZED_KEYS_FILE=/run/authorized_keys
# The sandbox's one way out is its Company's exit, at the alias and port the Company's template gives it (#394): the
# sandbox's own network routes nowhere, so a tool that ignores these reaches nothing. sshd sets the same for every session
# the Engine opens (sshd_config); Node's own fetch reads them where its release can. Loopback stays direct.
ENV HTTP_PROXY=http://exit:3128 \
    HTTPS_PROXY=http://exit:3128 \
    http_proxy=http://exit:3128 \
    https_proxy=http://exit:3128 \
    NO_PROXY=localhost,127.0.0.1,::1 \
    no_proxy=localhost,127.0.0.1,::1 \
    NODE_USE_ENV_PROXY=1
ENV NPM_CONFIG_PREFIX=/home/pn/.local \
    PATH=/usr/local/bin:/usr/local/sbin:/usr/sbin:/usr/bin:/sbin:/bin:/home/pn/.local/bin
WORKDIR /work
USER pn
EXPOSE 2222
ENTRYPOINT ["/usr/local/bin/work-sandbox-entrypoint"]
