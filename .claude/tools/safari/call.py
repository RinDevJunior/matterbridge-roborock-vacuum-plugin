"""Sends one tool call to daemon.py and prints the reply. Screenshots are saved as <state-dir>/shot.png.

Usage: python3 -I call.py <state-dir> <tool> '<json arguments>' [max-chars]
"""

import base64
import json
import pathlib
import sys
import time

state = pathlib.Path(sys.argv[1])
reply = state / 'res.json'
reply.unlink(missing_ok=True)
(state / 'cmd.tmp').write_text(json.dumps([sys.argv[2], json.loads(sys.argv[3])]))
(state / 'cmd.tmp').rename(state / 'cmd.json')

for _ in range(300):
    if reply.exists():
        break
    time.sleep(0.2)
else:
    sys.exit('no reply: is daemon.py running for this state folder?')

message = json.loads(reply.read_text())
limit = int(sys.argv[4]) if len(sys.argv) > 4 else 2500
for item in message.get('result', {}).get('content', []):
    if item.get('type') == 'image':
        shot = state / 'shot.png'
        shot.write_bytes(base64.b64decode(item['data']))
        print('image', shot)
    else:
        print(item.get('text', '')[:limit])
if 'error' in message:
    print(message['error'])
