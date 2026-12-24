"""Heading flag and active/passive navigation regression in a newly owned Obsidian vault.
Requires Python Playwright and an explicit executable. Never attaches to a user profile.
"""
import argparse
import json
import os
from pathlib import Path
import re
import shutil
import socket
import subprocess
import tempfile
import time
from playwright.sync_api import sync_playwright

parser = argparse.ArgumentParser()
parser.add_argument('--executable', required=True)
parser.add_argument('--build-dir', type=Path, help='Optional archived build for a negative control.')
args = parser.parse_args()
repo = Path(__file__).resolve().parents[1]
case = Path(tempfile.mkdtemp(prefix='heading-navigation-', dir=repo / '.test-vault'))
vault = case / 'vault'; vault.mkdir()
profile = case / 'profile'; profile.mkdir()
config = vault / '.obsidian'
plugin_dir = config / 'plugins' / 'better-md-diff'; plugin_dir.mkdir(parents=True)
for name in ['main.js', 'manifest.json', 'styles.css']:
    shutil.copyfile((args.build_dir or repo / 'dist' / 'better-md-diff') / name, plugin_dir / name)
(config / 'community-plugins.json').write_text('["better-md-diff"]', encoding='utf-8')
(config / 'app.json').write_text(json.dumps({'livePreview': True, 'readableLineLength': False}), encoding='utf-8')
(profile / 'obsidian.json').write_text(json.dumps({'vaults': {'heading-navigation': {'path': str(vault), 'ts': int(time.time() * 1000), 'open': True}}, 'autoUpdate': False}), encoding='utf-8')
paragraphs = [f'Generated paragraph {i}.' for i in range(120)]
paragraphs[60] = '# 4. Generated heading'
before = '\n\n'.join(paragraphs) + '\n'
current = before.replace('# 4. Generated heading', '# 4. Generated heading asd')
for i in [0, 20, 40, 80, 100, 119]:
    current = current.replace(f'Generated paragraph {i}.', f'Updated paragraph {i}.')
(vault / 'sample.md').write_text(before, encoding='utf-8', newline='\n')
ranges_before = 'Keep before.\nOld paragraph.\nOld blank.\n- Old read.\n- Old clear.\n- Old keep.\nKeep between ranges.\nOld one.\nOld two.\nOld three.\nKeep after.\n'
ranges_current = 'Keep before.\n' + 'Generated wrapped description. ' * 10 + '\n\n- New read.\n- New clear.\n- New keep.\nKeep between ranges.\nNew one.\nNew two.\nNew three.\nKeep after.\n'
(vault / 'ranges.md').write_text(ranges_before, encoding='utf-8', newline='\n')
spanning_lines = ['Generated paragraph.', '', '- Read generated state.', '- Clear generated state.', '- Keep generated state.', '', '## 4.2 Values', '', '| Parameter | Value |', '| --- | --- |', '| First | One |', '| Second | Two |', '', 'Generated explanation.', '', '- One changed item.', '- Another changed item.', '- Last changed item.']
spanning_before = 'Keep before.\n' + ''.join(f'Previous item {i}.\n' for i in range(len(spanning_lines))) + 'Keep after.\n'
spanning_current = 'Keep before.\n' + '\n'.join(spanning_lines) + '\nKeep after.\n'
(vault / 'spanning.md').write_text(spanning_before, encoding='utf-8', newline='\n')
for command in [['init', '-q'], ['config', 'user.name', 'Heading Test'], ['config', 'user.email', 'heading@example.invalid'], ['config', 'commit.gpgsign', 'false'], ['config', 'core.autocrlf', 'false'], ['add', 'sample.md', 'ranges.md', 'spanning.md'], ['commit', '-qm', 'generated baseline']]:
    subprocess.run(['git', *command], cwd=vault, check=True, capture_output=True)
(vault / 'sample.md').write_text(current, encoding='utf-8', newline='\n')
(vault / 'ranges.md').write_text(ranges_current, encoding='utf-8', newline='\n')
(vault / 'spanning.md').write_text(spanning_current, encoding='utf-8', newline='\n')
with socket.socket() as sock:
    sock.bind(('127.0.0.1', 0)); port = sock.getsockname()[1]
log = (case / 'host.log').open('w', encoding='utf-8')
process = subprocess.Popen([args.executable, f'--user-data-dir={profile}', f'--remote-debugging-port={port}', '--disable-background-networking'], stdout=log, stderr=log)
report = {'vault': str(vault), 'checks': [], 'failures': [], 'cases': []}
try:
    with sync_playwright() as pw:
        browser = None
        for _ in range(60):
            if process.poll() is not None:
                raise RuntimeError('Owned host exited; refusing to attach elsewhere.')
            try:
                browser = pw.chromium.connect_over_cdp(f'http://127.0.0.1:{port}', timeout=1000)
                break
            except Exception:
                time.sleep(0.5)
        if browser is None:
            raise RuntimeError('Owned host did not expose CDP.')
        context = browser.contexts[0]; page = context.pages[0]
        page.wait_for_function('typeof app !== "undefined" && app.workspace?.layoutReady', timeout=60000)
        assert Path(page.evaluate('app.vault.adapter.getBasePath()')).resolve() == vault.resolve(), 'Vault identity mismatch'
        report['checks'].append('isolated vault identity')
        context.route(re.compile(r'^https?://'), lambda route: route.abort())
        page.wait_for_function("app.plugins.plugins['better-md-diff']?.store || [...document.querySelectorAll('button')].some(b => /信任仓库作者并启用插件|Trust author and enable plugins/i.test(b.textContent))")
        trust = page.get_by_role('button', name=re.compile('信任仓库作者并启用插件|Trust author and enable plugins', re.I))
        if trust.is_visible():
            trust.click(); trust.wait_for(state='hidden')
            page.locator('.modal-container').wait_for(state='visible')
        page.wait_for_function("app.plugins.plugins['better-md-diff']?.store")
        page.evaluate('app.setting.close()'); page.keyboard.press('Escape')
        page.locator('.modal-container').wait_for(state='hidden')
        page.set_viewport_size({'width': 1160, 'height': 850})
        page.on('pageerror', lambda error: report.setdefault('page_errors', []).append(str(error)))
        page.evaluate("""async () => {
          const leaf = app.workspace.getLeaf(false);
          await leaf.openFile(app.vault.getAbstractFileByPath('sample.md'));
          app.workspace.leftSplit.collapse();
          await app.plugins.plugins['better-md-diff'].openDiff('sample.md');
        }""")
        page.wait_for_function("document.querySelectorAll('.bmd-change').length === 7")
        page.evaluate("""() => {
          window.headingMetrics = () => {
            const view = app.workspace.getLeavesOfType('markdown')[0].view, cm = view.editor.cm;
            const body = document.querySelector('.bmd-diff-body'), item = body.querySelector('.bmd-change--selected');
            const line = cm.state.doc.line(121), block = cm.lineBlockAt(line.from);
            const flags = [...view.containerEl.querySelectorAll('.bmd-gutter-marker')];
            const flag = flags.reduce((best, next) => !best || Math.abs(next.parentElement.getBoundingClientRect().top - cm.documentTop - block.top) < Math.abs(best.parentElement.getBoundingClientRect().top - cm.documentTop - block.top) ? next : best, null);
            const range = flag.parentElement, rect = range.getBoundingClientRect();
            const error = (scroller, target) => {
              if (!target) return 99999;
              const offset = (target.top + target.bottom) / 2 - scroller.getBoundingClientRect().top - scroller.clientTop - scroller.clientHeight / 2;
              if (scroller.scrollTop <= 1 && offset < 0) return 0;
              if (scroller.scrollTop >= scroller.scrollHeight - scroller.clientHeight - 1 && offset > 0) return 0;
              return Math.abs(offset);
            };
            return {flagIndex: flags.indexOf(flag), flag:flag.textContent, rowHeight:rect.height,
              rail:getComputedStyle(range,'::before').content, cap:getComputedStyle(range,'::after').content,
              rowTopError:Math.abs(rect.top - cm.documentTop - block.top),
              sourceError:error(cm.scrollDOM, cm.coordsAtPos(line.from + 2)), syntaxError:error(cm.scrollDOM, cm.coordsAtPos(line.from)), sourceTop:cm.scrollDOM.scrollTop,
              diffError:error(body, item.getBoundingClientRect()), diffTop:body.scrollTop,
              selected:[...body.querySelectorAll('.bmd-change')].indexOf(item), mode:view.getMode()};
          };
        }""")
        for source in [True, False]:
            for follow in [True, False]:
                page.evaluate("""async ([source, follow]) => {
                  const leaf = app.workspace.getLeavesOfType('markdown')[0];
                  await leaf.setViewState({type:'markdown',state:{file:'sample.md',mode:'source',source}});
                  const plugin = app.plugins.plugins['better-md-diff'];
                  plugin.settings.followNavigation = follow;
                  leaf.view.editor.setCursor({line:0,ch:0});
                  await plugin.openDiff('sample.md', 0);
                  leaf.view.editor.scrollIntoView({from:{line:120,ch:0},to:{line:120,ch:0}}, true);
                }""", [source, follow])
                page.wait_for_function("() => { const m=window.headingMetrics(); return m.rowTopError < m.rowHeight && m.flag === '~1'; }")
                page.evaluate('() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))')
                native_center = page.evaluate('window.headingMetrics()')
                # The host centers the heading's layout box, not necessarily its glyph midpoint.
                assert native_center['sourceError'] <= native_center['rowHeight'] / 2, native_center
                page.evaluate("""() => {
                  const cm = app.workspace.getLeavesOfType('markdown')[0].view.editor.cm;
                  cm.scrollDOM.scrollTop -= cm.scrollDOM.clientHeight / 4;
                  document.querySelector('.bmd-diff-body').scrollTop = 0;
                }""")
                page.evaluate('() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))')
                start = page.evaluate('window.headingMetrics()')
                assert start['rowTopError'] < start['rowHeight'] and start['flag'] == '~1', start
                if start['rail'] != 'none' or start['cap'] != 'none':
                    report['failures'].append(f'source={source}: single-line heading has a range rail/cap')
                page.screenshot(path=str(case / f'before-{source}-{follow}.png'))
                flag = page.locator('.markdown-source-view .bmd-gutter-marker').nth(start['flagIndex'])
                if follow:
                    flag.click()
                else:
                    flag.focus(); page.keyboard.press('Enter')
                page.wait_for_function('window.headingMetrics().selected === 3')
                page.evaluate('() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))')
                end = page.evaluate('window.headingMetrics()')
                if end['diffError'] > 2:
                    report['failures'].append(f'source={source}, follow={follow}: flag did not center diff ({end["diffError"]:.1f}px)')
                if follow and abs(end['sourceTop'] - native_center['sourceTop']) > 1:
                    report['failures'].append(f'source={source}: flag did not restore native centered position ({end["sourceTop"] - native_center["sourceTop"]:.1f}px)')
                if not follow and abs(end['sourceTop'] - start['sourceTop']) > 1:
                    report['failures'].append(f'source={source}: disabled linkage moved source')
                assert page.evaluate("app.workspace.getLeavesOfType('markdown')[0].view.editor.getValue()") == current
                report['cases'].append({'source': source, 'follow': follow, 'nativeCenter': native_center, 'before': start, 'after': end})
                page.screenshot(path=str(case / f'after-{source}-{follow}.png'))
                if follow:
                    # Move within a visible heading, then type: neither operation is active navigation.
                    page.evaluate("""() => {
                      const editor = app.workspace.getLeavesOfType('markdown')[0].view.editor;
                      editor.setCursor({line:120,ch:4}); editor.focus();
                    }""")
                    page.evaluate('() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))')
                    page.evaluate("""() => {
                      const cm = app.workspace.getLeavesOfType('markdown')[0].view.editor.cm;
                      cm.scrollDOM.scrollTop -= 60;
                      document.querySelector('.bmd-diff-body').scrollTop += 40;
                    }""")
                    passive_start = page.evaluate('window.headingMetrics()')
                    page.evaluate("app.workspace.getLeavesOfType('markdown')[0].view.editor.setCursor({line:120,ch:5})")
                    page.evaluate('() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))')
                    cursor = page.evaluate('window.headingMetrics()')
                    page.keyboard.type('x')
                    page.wait_for_function("() => { const s=app.plugins.plugins['better-md-diff'].store.get('sample.md'); return s.status==='ready' && s.current===app.workspace.getLeavesOfType('markdown')[0].view.editor.getValue() && s.current.includes('xGenerated'); }")
                    typed = page.evaluate('window.headingMetrics()')
                    for label, metrics in [('cursor', cursor), ('typing', typed)]:
                        assert abs(metrics['sourceTop']-passive_start['sourceTop']) <= 1, (label, source, metrics)
                        assert abs(metrics['diffTop']-passive_start['diffTop']) <= 1, (label, source, metrics)
                    page.keyboard.press('Meta+z' if os.sys.platform == 'darwin' else 'Control+z')
                    page.wait_for_function("text => app.plugins.plugins['better-md-diff'].store.get('sample.md')?.current === text", arg=current)
                    report['checks'].append(f'source={source}: passive cursor/typing do not recenter, and native undo restores the text')
        page.evaluate("""async () => {
          const leaf = app.workspace.getLeavesOfType('markdown')[0];
          await leaf.openFile(app.vault.getAbstractFileByPath('ranges.md'));
          await leaf.setViewState({type:'markdown',state:{file:'ranges.md',mode:'source',source:false}});
          await app.plugins.plugins['better-md-diff'].openDiff('ranges.md');
        }""")
        page.wait_for_function("document.querySelectorAll('.bmd-change').length === 2 && document.querySelectorAll('.bmd-gutter-range--modified').length === 8")
        report['rails'] = []
        for line_height, list_spacing in [('1.5', '0px'), ('1.5', '0.075em'), ('1.5', '0.25em'), ('1.65', '0.075em')]:
            page.evaluate("([height, spacing]) => { document.body.style.setProperty('--line-height-normal', height); document.body.style.setProperty('--list-spacing', spacing); }", [line_height, list_spacing])
            page.evaluate('() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))')
            rails = page.locator('.bmd-gutter-range--modified').evaluate_all("""els => els.map((el, i) => {
              const rect = el.getBoundingClientRect(), rail = getComputedStyle(el,'::before');
              const next = els[i+1], nextRect = next?.getBoundingClientRect();
              const cm = app.workspace.getLeavesOfType('markdown')[0].view.editor.cm;
              const pos = cm.state.doc.line([2,3,4,5,6,8,9,10][i]).from;
              const block = cm.lineBlockAt(pos), previous = cm.lineBlockAt(pos-1);
              return {start:el.classList.contains('bmd-gutter-range--start'), end:el.classList.contains('bmd-gutter-range--end'),
                gutterMargin:getComputedStyle(el.parentElement).marginTop, gutterPadding:getComputedStyle(el.parentElement).paddingTop,
                blockTop:block.top, previousBottom:previous.bottom,
                textBlocks:typeof block.type === 'number' ? [{top:block.top,bottom:block.bottom,type:block.type}] : block.type.map(b=>({top:b.top,bottom:b.bottom,type:b.type})),

                top:rect.top, bottom:rect.bottom, nextTop:nextRect?.top,
                railTop:parseFloat(rail.top), railBottom:parseFloat(rail.bottom),
                gap:nextRect ? nextRect.top - rect.bottom : null};
            })""")
            report['rails'].append({'lineHeight': line_height, 'listSpacing': list_spacing, 'rows': rails})
            assert page.locator('.bmd-gutter-marker').all_text_contents() == ['~5', '~3']
            assert rails[4]['end'] and rails[5]['start'] and rails[4]['gap'] >= 20, 'Separate changes must not be connected through unchanged text'
            for index, rail in enumerate(rails[:-1]):
                if not rail['end'] and not rails[index+1]['start']:
                    gap = rail['gap'] + rail['railBottom'] + rails[index+1]['railTop']
                    if gap > 0.01:
                        report['failures'].append(f'line-height={line_height}: rail gap at row {index}: {gap:.4f}px')
            page.screenshot(path=str(case / f'rails-{line_height}-{list_spacing}.png'))
        report['spanning'] = []
        for source in [True, False]:
            page.evaluate("""async source => {
              const leaf = app.workspace.getLeavesOfType('markdown')[0];
              await leaf.openFile(app.vault.getAbstractFileByPath('spanning.md'));
              await leaf.setViewState({type:'markdown',state:{file:'spanning.md',mode:'source',source}});
              await app.plugins.plugins['better-md-diff'].openDiff('spanning.md');
            }""", source)
            page.wait_for_function("app.plugins.plugins['better-md-diff'].store.get('spanning.md')?.status==='ready' && document.querySelectorAll('.bmd-change').length===1")
            if not source:
                page.wait_for_function("document.querySelector('.markdown-source-view.is-live-preview table')")
            page.evaluate('() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))')
            metrics = page.locator('.bmd-gutter').evaluate("""gutter => {
              const rows = [...gutter.querySelectorAll('.bmd-gutter-range')];
              return {flags:[...gutter.querySelectorAll('.bmd-gutter-marker')].map(el=>el.textContent),
                blocks:gutter.querySelectorAll('.bmd-gutter-range--block').length,
                gaps:rows.slice(1).map((el,i)=>el.getBoundingClientRect().top - rows[i].getBoundingClientRect().bottom),
                width:gutter.getBoundingClientRect().width};
            }""")
            if metrics['flags'] != ['~18']:
                report['failures'].append(f'source={source}: repeated spanning flags: {metrics["flags"]}')
            if metrics['blocks'] or any(abs(gap) > 0.01 for gap in metrics['gaps']):
                report['failures'].append(f'source={source}: fully covered spanning range has block gaps: {metrics}')
            assert metrics['width'] == 32, metrics
            assert page.evaluate("app.workspace.getLeavesOfType('markdown')[0].view.editor.getValue()") == spanning_current
            report['spanning'].append({'source':source, **metrics})
            page.screenshot(path=str(case / f'spanning-{source}.png'))
        report['checks'].append('one fully covered change crosses headings, lists and a table with one flag and no rail gaps')
        assert not report.get('page_errors'), report.get('page_errors')
        report['checks'].append('source content unchanged by all flag clicks')
        assert not report['failures'], report['failures']
        report['status'] = 'passed'
except Exception as error:
    report.update({'status': 'failed', 'error': str(error)})
    raise
finally:
    (case / 'report.json').write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf-8')
    if process.poll() is None:
        if os.name == 'nt': subprocess.run(['taskkill', '/PID', str(process.pid), '/T', '/F'], capture_output=True)
        else: process.terminate(); process.wait(timeout=10)
    log.close()
    print(json.dumps(report, ensure_ascii=False, indent=2))
    print(f'Evidence: {case}')
