"""A Python command server reaches a public HTTPS host through the Company's exit (#2252).

Node command servers follow the exit because the sandbox sets NODE_USE_ENV_PROXY=1; Python has no such switch, so
http.client opens its socket to the host itself and, in a sandbox with no DNS, the name lookup fails. The image puts this
module in the standard library's own folder, which `site` imports at every start and keeps on the path in a virtual
environment made from that Python, so uvx's server imports it too. It opens the socket to HTTPS_PROXY instead and sends
the CONNECT the exit expects; the library's own TLS handshake and host name check then run over that tunnel as they would
run directly.

What is left alone: a host (or host:port) NO_PROXY names, the exit's own address, a connection whose tunnel the caller
already set (urllib's own proxy handler calls set_tunnel), and a plain http:// connection, which http.client sends in
origin form where the exit forwards only the absolute form a proxy client sends.
"""

import http.client
import urllib.parse
import urllib.request

_original_init = http.client.HTTPConnection.__init__


def _bypasses(host, port):
    """True when NO_PROXY names this connection, as host:port, host alone, or an IPv6 address in either form."""
    return urllib.request.proxy_bypass(f'{host}:{port}') or (':' in host and urllib.request.proxy_bypass(f'[{host}]:{port}'))


def _exit_address(host, port):
    """The exit's (host, port) for a connection to host:port, or None to connect directly."""
    proxy = urllib.request.getproxies().get('https', '')
    if not proxy or _bypasses(host, port):
        return None
    parsed = urllib.parse.urlsplit(proxy if '://' in proxy else 'http://' + proxy)
    # An https:// proxy is a TLS connection of its own before the tunnel, which this leaves to a library that can make it.
    if parsed.scheme != 'http' or not parsed.hostname:
        return None
    return parsed.hostname, parsed.port or 8080


def _init_through_exit(self, *args, **kwargs):
    _original_init(self, *args, **kwargs)
    if not isinstance(self, http.client.HTTPSConnection):
        return
    direct = self._create_connection

    def create_connection(address, timeout=None, source_address=None):
        target = address[0], address[1]
        # The tunnel this module set, while it is still the connection's: a caller's set_tunnel replaces it, and that
        # tunnel is the caller's to open. The one this sets stays the tunnel of a reconnect.
        ours = self.__dict__.get('_gtmworks_tunnel')
        if ours is not None and (self._tunnel_host, self._tunnel_port) != ours:
            del self._gtmworks_tunnel
            ours = None
        if self._tunnel_host and ours is None:
            return direct(address, timeout, source_address)
        exit_address = _exit_address(*target)
        if exit_address is None or exit_address == target:
            if ours is not None:
                self._tunnel_host = self._tunnel_port = None
                del self._gtmworks_tunnel
            return direct(address, timeout, source_address)
        sock = direct(exit_address, timeout, source_address)
        self._tunnel_host, self._tunnel_port = target
        self._gtmworks_tunnel = target
        return sock

    self._create_connection = create_connection


http.client.HTTPConnection.__init__ = _init_through_exit

# An Agent's own code starts in the Agent's folder and ends when nobody waits for it (agent_code.py). Nothing of it may keep
# a Python from starting.
try:
    import os
    if os.getcwd().startswith('/tmp/hermes_'):
        import agent_code
        agent_code.begin()
except Exception:
    pass
