import json
import re
import subprocess
import sys
import time

serial, *actions = sys.argv[1:]
remote = '/data/local/tmp/misaka-pen-smoke.json'
def hdc(*args):
    result = subprocess.run(['hdc', '-t', serial, 'shell', *map(str, args)],
                            check=True, capture_output=True)
    return result.stdout.decode('utf-8', errors='replace')
def nodes():
    hdc('uitest', 'dumpLayout', '-p', remote)
    root = json.loads(hdc('cat', remote))
    def walk(node):
        attrs = node.get('attributes', {})
        if attrs.get('text'):
            yield attrs['text'], attrs.get('bounds', ''), attrs.get('clickable', '')
        for child in node.get('children', []):
            yield from walk(child)
    return list(walk(root))
def click(label):
    values = [(text, bbox, clickable) for text, bbox, clickable in nodes() if text == label]
    assert values, f'Missing {label}'
    text, bbox, _ = next((value for value in values if value[2] == 'true'), values[0])
    x1, y1, x2, y2 = map(int, re.findall(r'\d+', bbox))
    print(f'Click {text} at {(x1+x2)//2}, {(y1+y2)//2}')
    hdc('uitest', 'uiInput', 'click', (x1+x2)//2, (y1+y2)//2)
def check(question):
    texts = [label for label, _, _ in nodes()]
    positions = [label for label in texts if re.search(r'第\s*\d+\s*/\s*\d+\s*题', label)]
    assert any(re.search(rf'第\s*{question}\s*/', label) for label in positions), (question, positions, texts[:20])
    print(f'PASS position {positions}')
for action in actions:
    name, _, value = action.partition(':')
    if name == 'show':
        print(*nodes()[:65], sep='\n')
    elif name == 'click':
        click(value)
    elif name == 'key':
        hdc('uitest', 'uiInput', 'keyEvent', value)
    elif name == 'assert':
        check(int(value))
    elif name == 'present':
        assert any(value in text for text, _, _ in nodes()), f'Missing {value}'
        print(f'PASS present {value}')
    elif name == 'wait':
        time.sleep(float(value))
    else:
        raise ValueError(action)
