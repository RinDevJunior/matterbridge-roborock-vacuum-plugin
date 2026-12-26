"""Keeps `safaridriver --mcp` alive and runs the calls that call.py writes into a state folder.

Usage: python3 -I daemon.py <state-dir>   (stops after 30 idle minutes)
"""

import json
import pathlib
import select
import subprocess
import sys
import time

state = pathlib.Path(sys.argv[1])
driver = subprocess.Popen(
    ['/System/Cryptexes/App/usr/bin/safaridriver', '--mcp'],
    stdin=subprocess.PIPE,
    stdout=subprocess.PIPE,
    stderr=subprocess.DEVNULL,
    text=True,
    bufsize=1,
)


def send(message):
    driver.stdin.write(json.dumps(message) + '\n')
    driver.stdin.flush()


def receive(request_id, timeout=45):
    end = time.time() + timeout
    while time.time() < end:
        if select.select([driver.stdout], [], [], 1)[0]:
            line = driver.stdout.readline()
            if not line:
                break
            try:
                message = json.loads(line)
            except ValueError:
                continue
            if message.get('id') == request_id:
                return message
    return {'error': 'no reply'}


send({
    'jsonrpc': '2.0',
    'id': 1,
    'method': 'initialize',
    'params': {'protocolVersion': '2025-06-18', 'capabilities': {}, 'clientInfo': {'name': 'ui-check', 'version': '1'}},
})
receive(1)
send({'jsonrpc': '2.0', 'method': 'notifications/initialized'})

request_id, last_used = 1, time.time()
while time.time() - last_used < 1800 and driver.poll() is None:
    command = state / 'cmd.json'
    if command.exists():
        name, arguments = json.loads(command.read_text())
        command.unlink()
        request_id += 1
        send({'jsonrpc': '2.0', 'id': request_id, 'method': 'tools/call', 'params': {'name': name, 'arguments': arguments}})
        (state / 'res.tmp').write_text(json.dumps(receive(request_id), ensure_ascii=False))
        (state / 'res.tmp').rename(state / 'res.json')
        last_used = time.time()
    time.sleep(0.2)
driver.terminate()
