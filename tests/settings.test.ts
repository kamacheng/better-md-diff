// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { setLanguage } from '../src/i18n';
import type { App, Setting as HostSetting, SettingDefinitionRender, SettingGroup } from 'obsidian';
import type BetterMdDiff from '../src/main';
import { DEFAULT_SETTINGS, normalizeSettings } from '../src/options';
import manifest from '../manifest.json';

import { Setting } from './helpers/obsidian-setting';
import { installObsidianDom } from './helpers/obsidian-dom';

installObsidianDom(document);
vi.mock('obsidian', () => import('./helpers/obsidian-setting'));
const { DiffSettingTab } = await import('../src/settings');

function setup() {
  const host = {
    manifest: { version: manifest.version },
    settings: { ...DEFAULT_SETTINGS },
    applySettings: vi.fn(async () => { host.settings = normalizeSettings(host.settings); }),
  };
  const tab = new DiffSettingTab({} as App, host as unknown as BetterMdDiff);
  tab.containerEl.classList.add('vertical-tab-content');
  return { tab, host };
}

function mountDeclarative(tab: InstanceType<typeof DiffSettingTab>) {
  const def = tab.getSettingDefinitions()[0] as SettingDefinitionRender;
  const setting = new Setting(tab.containerEl).setName(def.name).setDesc(typeof def.desc === 'string' ? def.desc : '');
  return def.render(setting as unknown as HostSetting, {} as SettingGroup);
}

afterEach(() => setLanguage('zh-CN'));

describe('tabbed paper settings with legacy and declarative support', () => {
  it('uses the current host locale without exposing a plugin language override', () => {
    const { tab } = setup();
    setLanguage('en');
    const [definition] = tab.getSettingDefinitions();
    expect(definition && 'aliases' in definition ? definition.aliases : []).toContain('Appearance');
    expect(definition && 'aliases' in definition ? definition.aliases : []).toContain('Show diff markers in the editor');
    expect(definition && 'aliases' in definition ? definition.aliases?.some((alias) => /language/i.test(alias)) : false).toBe(false);

    tab.display();
    const tabs = Array.from(tab.containerEl.querySelectorAll<HTMLButtonElement>('.bmd-settings-tab')).map((el) => el.textContent);
    expect(tabs).toEqual(['Appearance', 'Sync and refresh', 'Git and limits']);
  });

  it('exposes searchable aliases covering every setting without I/O', () => {
    const { tab, host } = setup();
    const definitions = tab.getSettingDefinitions();
    expect(definitions).toHaveLength(1);
    const entry = definitions[0] as SettingDefinitionRender;
    expect(entry.aliases).toEqual(expect.arrayContaining([
      '显示', '联动与刷新', 'Git 与限制',
      '在编辑正文显示差异标记', '差异面板字号', '上下文行数', '突出变化字词', '显示变化空白符', '忽略表格对齐填充',
      '左侧选行定位右侧', '主动导航定位原文', '编辑后刷新延迟', 'Git 变化检测间隔',
      '文档大小上限', '文档行数上限', 'Git 可执行文件', '还原安全说明',
    ]));
    expect(host.applySettings).not.toHaveBeenCalled();
  });

  it.each(['legacy', 'declarative'] as const)('renders tabs, version badge, and persists all 13 controls through %s path', async (mode) => {
    const { tab, host } = setup();
    let cleanup: void | (() => void) = undefined;
    if (mode === 'legacy') tab.display();
    else cleanup = mountDeclarative(tab);

    // Top sticky nav: 3 tabs + version badge matching manifest.json
    expect(tab.containerEl.classList.contains('bmd-settings-host')).toBe(true);
    expect(tab.containerEl.querySelector('.bmd-settings-version')?.textContent).toBe(`v${manifest.version}`);
    const tabs = Array.from(tab.containerEl.querySelectorAll<HTMLButtonElement>('.bmd-settings-tab'));
    expect(tabs.map((el) => el.textContent)).toEqual(['显示', '联动与刷新', 'Git 与限制']);
    expect(tab.containerEl.querySelectorAll('input')).toHaveLength(13);

    // Tab 1: live preview updates with font size, context lines, and toggles
    const previewCard = tab.containerEl.querySelector<HTMLElement>('.bmd-preview-card')!;
    const fontSlider = tab.containerEl.querySelector<HTMLInputElement>('input[data-setting="fontSize"]')!;
    expect([fontSlider.min, fontSlider.max, fontSlider.step]).toEqual(['10', '22', '1']);
    fontSlider.value = '18';
    fontSlider.dispatchEvent(new Event('input'));
    await vi.waitFor(() => expect(host.settings.fontSize).toBe(18));
    expect(previewCard.style.getPropertyValue('--bmd-preview-font-size')).toBe('18px');
    expect(tab.containerEl.querySelector('.bmd-slider-value')?.textContent).toBe('18 px');

    // Context lines preset '0' hides context lines in live preview
    const displayPanel = tab.containerEl.querySelector<HTMLElement>('[data-panel="display"]')!;
    const zeroPreset = Array.from(displayPanel.querySelectorAll<HTMLButtonElement>('.bmd-preset-btn')).find((btn) => btn.textContent === '0')!;
    zeroPreset.click();
    await vi.waitFor(() => expect(host.settings.contextLines).toBe(0));
    expect(tab.containerEl.querySelector('.bmd-preview-meta')?.textContent).toBe('18 px · 仅显示改动');

    const markersToggle = tab.containerEl.querySelector<HTMLInputElement>('[data-setting-row="showMarkers"] input[type="checkbox"]')!;
    expect(markersToggle.checked).toBe(true);
    markersToggle.checked = false;
    markersToggle.dispatchEvent(new Event('change'));
    await vi.waitFor(() => expect(host.settings.showMarkers).toBe(false));
    expect(previewCard.classList.contains('bmd-preview-no-markers')).toBe(true);

    const inlineToggle = tab.containerEl.querySelector<HTMLInputElement>('[data-setting-row="inlineHighlights"] input[type="checkbox"]')!;
    inlineToggle.checked = false;
    inlineToggle.dispatchEvent(new Event('change'));
    await vi.waitFor(() => expect(host.settings.inlineHighlights).toBe(false));
    expect(previewCard.classList.contains('bmd-no-inline-highlights')).toBe(true);

    // Tab 2: switch tab, toggle navigation card, adjust refresh cadence
    tabs[1]!.click();
    const syncPanel = tab.containerEl.querySelector<HTMLElement>('[data-panel="sync"]')!;
    expect(displayPanel.hidden).toBe(true);
    expect(syncPanel.hidden).toBe(false);

    const followCard = syncPanel.querySelector<HTMLElement>('[data-setting-card="followEditor"]')!;
    followCard.click();
    await vi.waitFor(() => expect(host.settings.followEditor).toBe(false));
    expect(followCard.classList.contains('is-on')).toBe(false);

    const delayInput = syncPanel.querySelector<HTMLInputElement>('input[data-setting="editDelayMs"]')!;
    delayInput.value = '800';
    delayInput.dispatchEvent(new Event('change'));
    await vi.waitFor(() => expect(host.settings.editDelayMs).toBe(800));

    // Tab 3: limits, Git path, and quiet safety note
    tabs[2]!.click();
    const gitPanel = tab.containerEl.querySelector<HTMLElement>('[data-panel="git"]')!;
    expect(gitPanel.hidden).toBe(false);

    const bytes = gitPanel.querySelector<HTMLInputElement>('input[data-setting="maxFileMiB"]')!;
    bytes.value = '10';
    bytes.dispatchEvent(new Event('change'));
    await vi.waitFor(() => expect(host.settings.maxFileMiB).toBe(10));

    const lines = gitPanel.querySelector<HTMLInputElement>('input[data-setting="maxLines"]')!;
    lines.value = '100000';
    lines.dispatchEvent(new Event('change'));
    await vi.waitFor(() => expect(host.settings.maxLines).toBe(100000));

    const git = gitPanel.querySelector<HTMLInputElement>('input[data-setting="gitPath"]')!;
    git.value = '  /usr/bin/git  ';
    git.dispatchEvent(new Event('change'));
    await vi.waitFor(() => expect(host.settings.gitPath).toBe('/usr/bin/git'));
    git.value = ' ';
    git.dispatchEvent(new Event('change'));
    await vi.waitFor(() => expect(host.settings.gitPath).toBe('git'));

    expect(gitPanel.querySelector('.bmd-safety-note')?.textContent).toContain('还原安全说明');
    expect(host.applySettings).toHaveBeenCalledTimes(10);

    if (typeof cleanup === 'function') cleanup();
    else tab.hide();
    expect(tab.containerEl.classList.contains('bmd-settings-host')).toBe(false);
  });

  it('supports keyboard tab navigation and restores invalid numeric input without mutating state', () => {
    const { tab, host } = setup();
    tab.display();
    const tabs = Array.from(tab.containerEl.querySelectorAll<HTMLButtonElement>('.bmd-settings-tab'));
    tabs[0]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    expect(tabs[1]!.getAttribute('aria-selected')).toBe('true');

    const pollInput = tab.containerEl.querySelector<HTMLInputElement>('input[data-setting="gitPollSeconds"]')!;
    pollInput.value = '';
    pollInput.dispatchEvent(new Event('input'));
    pollInput.dispatchEvent(new Event('change'));
    expect(pollInput.value).toBe(String(DEFAULT_SETTINGS.gitPollSeconds));
    expect(host.settings.gitPollSeconds).toBe(DEFAULT_SETTINGS.gitPollSeconds);
    expect(host.applySettings).not.toHaveBeenCalled();
  });
});
