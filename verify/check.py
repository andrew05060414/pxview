"""Reads what the reader saved. The old version has to fail where the fix passes."""
import re
import sys

failed = False


def check(version, name, is_right, detail=''):
    """main has no fence, and old is the reviewed fbb82458: neither has to pass."""
    global failed
    print(f"{version:5} {'PASS' if is_right else 'FAIL'} {name} {detail}")
    if version == 'fix' and not is_right:
        failed = True


def saves(lines):
    return [line.split('SAVE ')[1] for line in lines if 'SAVE ' in line]


def after(lines, marker, end=r'^#(?! release)'):
    start = next((i for i, line in enumerate(lines) if line == marker), None)
    if start is None:
        return None
    rest = lines[start + 1:]
    stop = next((i for i, line in enumerate(rest) if re.match(end, line)), None)
    return rest[:stop]


for path in sys.argv[1:]:
    platform, version = re.search(r'(android|ios)-(?:ipad-)?(\w+)\.log', path).groups()
    text = open(path, encoding='utf-8', errors='replace').read()
    if platform == 'android':
        text = '\n'.join(l.split('PROBE ')[1] for l in text.splitlines() if 'PROBE ' in l)
    lines = [re.sub(r'^\s*\d+ +', '', line).strip() for line in text.splitlines()]
    print(f'--- {path}')

    results = [line[7:] for line in lines if line.startswith('RESULT ')]
    early = [r for r in results if 'EARLY' in r]
    if 'ipad' not in path:  # It only runs the landscape test.
        check(version, 'answers come after the old commands',
              'end' in results and not early, f'{len(early)} early of {len(results)}')

    # Every start of the app is a test of its own on iOS.
    runs, run = [], []
    for line in lines:
        if line.startswith('started'):
            run = []
            runs.append(run)
        run.append(line)

    wide = next((i for i, line in enumerate(lines) if line == 'window wide'), None)
    if platform == 'android' or 'ipad' in path:
        kept = saves(lines[wide:]) if wide is not None else []
        check(version, 'dragging in landscape is saved', bool(kept), kept)
    if 'ipad' in path:
        check(version, 'a tap on the status bar in landscape saves the top',
              any('ScrollToTop y=0' in line for line in lines[wide or 0:])
              and bool(kept) and kept[-1].endswith('offset=0'))
        continue

    if platform == 'android':
        drag = after(lines, '# swipe 3')
        untouched = after(lines, '# readerShort, untouched')
        real = after(lines, '# swipe 4')
        check(version, 'a real drag afterwards is saved', bool(real and saves(real)),
              saves(real or []))
        for name in ('drag', 'fling'):
            first = after(lines, f'# readerLong, answer during the {name}', r'^#(?! (release|swipe))') or []
            count = sum('reader command' in line for line in first)
            check(version, f'a short {name} right after a normal restore is saved',
                  any('BeginDrag' in line for line in first) and len(saves(first)) == 1,
                  f'{saves(first)} after {count} commands')
    else:
        drag = next((r for r in runs if '# inDrag' in r), None)
        untouched = next((r for r in runs if '# release0' in r
                          and not any('BeginDrag' in line for line in r)), None)
        pages = next((r for r in runs if '# readerPages' in r), None)
        check(version, 'a page is saved by dragging', bool(pages and saves(pages)),
              saves(pages or []))
    moved = drag and any('release400' in line for line in drag)
    check(version, 'a command during a short drag is not saved',
          bool(moved and not saves(drag)), saves(drag or []) if moved else 'NOT RUN')
    ys = [float(re.search(r'y=([\d.]+)', line)[1])
          for line in untouched or [] if 'reader.onScroll y=' in line]
    check(version, 'an untouched list gets to the place after all',
          bool(ys and ys[-1] > 50 and not saves(untouched)), ys)

sys.exit(failed)
