#!/usr/bin/env python3
"""A slow, breakable line for one app on Windows, where the system can't
slow down one program's internet: a local HTTPS proxy (CONNECT tunnels) that
passes at most RATE bytes per second coming down. While the file CUT exists
the line is dead: nothing moves on open connections and new ones get no
answer, the way a dropped Wi-Fi or a dead modem looks to an app (no error,
just silence), so the app's own timeouts have to notice. The app reaches it through the usual HTTPS_PROXY variable.
usage: slowproxy.py PORT RATE_BYTES_PER_S CUT_FILE"""
import os, socket, sys, threading, time

port, rate, cutfile = int(sys.argv[1]), int(sys.argv[2]), sys.argv[3]
lock = threading.Lock()
budget = {"t": time.monotonic(), "left": rate}

def take(n):
    # One shared budget for everything going down, so the whole line is RATE.
    while True:
        with lock:
            now = time.monotonic()
            if now - budget["t"] >= 0.1:
                budget["left"] = min(rate, budget["left"] + rate * (now - budget["t"]))
                budget["t"] = now
            if budget["left"] >= 1:
                k = int(min(n, budget["left"]))
                budget["left"] -= k
                return k
        time.sleep(0.02)

def pipe(src, dst, limit):
    try:
        while True:
            while os.path.exists(cutfile):
                time.sleep(0.2)
            want = 16384
            if limit:
                want = take(want)
            data = src.recv(want)
            if not data:
                break
            dst.sendall(data)
    except OSError:
        pass
    for s in (src, dst):
        try:
            s.close()
        except OSError:
            pass

def handle(c):
    try:
        head = b""
        while b"\r\n\r\n" not in head:
            d = c.recv(4096)
            if not d:
                return c.close()
            head += d
        line = head.split(b"\r\n")[0].decode()
        method, target = line.split()[:2]
        if method != "CONNECT":
            c.sendall(b"HTTP/1.1 405 Method Not Allowed\r\n\r\n")
            return c.close()
        while os.path.exists(cutfile):
            time.sleep(0.2)
        host, p = target.rsplit(":", 1)
        u = socket.create_connection((host, int(p)), timeout=30)
        u.settimeout(None)
        c.sendall(b"HTTP/1.1 200 Connection established\r\n\r\n")
        threading.Thread(target=pipe, args=(c, u, False), daemon=True).start()
        pipe(u, c, True)
    except OSError:
        try:
            c.close()
        except OSError:
            pass

srv = socket.socket()
srv.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
srv.bind(("127.0.0.1", port))
srv.listen(64)
print(f"slow line on 127.0.0.1:{port}, {rate * 8 / 1e6:.1f} Mbit/s", flush=True)
while True:
    c, _ = srv.accept()
    threading.Thread(target=handle, args=(c,), daemon=True).start()
