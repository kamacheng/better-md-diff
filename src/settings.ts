import { PluginSettingTab, Setting, ToggleComponent, setIcon, setTooltip, type App, type SettingDefinitionItem } from 'obsidian';
import type BetterMdDiff from './main';
import { DEFAULT_SETTINGS, SETTING_LIMITS } from './options';
import { t, type MessageKey } from './i18n';

type SettingsTabId = 'display' | 'sync' | 'git';
type ToggleKey = 'showMarkers' | 'inlineHighlights' | 'showWhitespace' | 'ignoreTablePadding' | 'followEditor' | 'followNavigation';
type NumericKey = keyof typeof SETTING_LIMITS;

const SETTINGS_TABS: ReadonlyArray<{ id: SettingsTabId; label: MessageKey }> = [
  { id: 'display', label: '显示' },
  { id: 'sync', label: '联动与刷新' },
  { id: 'git', label: 'Git 与限制' },
];

const SEARCH_ALIAS_KEYS: readonly MessageKey[] = [
  '显示', '联动与刷新', 'Git 与限制', '定位联动', '刷新节奏',
  '在编辑正文显示差异标记', '差异面板字号', '上下文行数',
  '突出变化字词', '显示变化空白符', '忽略表格对齐填充',
  '左侧选行定位右侧', '主动导航定位原文',
  '编辑后刷新延迟', 'Git 变化检测间隔',
  '文档大小上限', '文档行数上限', 'Git 可执行文件', '还原安全说明',
];

const CONTEXT_PRESETS = [0, 1, 3, 5, 10] as const;
const EDIT_DELAY_PRESETS = [150, 350, 800] as const;
const GIT_POLL_PRESETS = [3, 5, 15, 30] as const;

export class DiffSettingTab extends PluginSettingTab {
  private activeTab: SettingsTabId = 'display';
  private hostEl: HTMLElement | null = null;
  private focusVisibilityCleanup: (() => void) | null = null;
  private refreshPreview?: (overrideContextLines?: number) => void;

  constructor(app: App, private plugin: BetterMdDiff) { super(app, plugin); }

  hide(): void {
    this.hostEl?.removeClass('bmd-settings-host');
    this.hostEl = null;
    this.focusVisibilityCleanup?.();
    this.focusVisibilityCleanup = null;
    this.refreshPreview = undefined;
  }

  // Obsidian 1.13+ declarative discovery while preserving the tabbed paper layout. No I/O during indexing.
  getSettingDefinitions(): SettingDefinitionItem[] {
    return [{
      name: t('Better MD Diff 设置'),
      desc: t('差异显示与排版、定位联动、刷新节奏与 Git 限制。'),
      aliases: SEARCH_ALIAS_KEYS.map((key) => t(key)),
      render: (setting) => {
        setting.settingEl.addClass('bmd-settings-mount');
        setting.settingEl.replaceChildren();
        this.renderCenter(setting.settingEl);
        return () => this.hide();
      },
    }];
  }

  // Obsidian 1.8–1.12 fallback, rendered from the same layout.
  display(): void { this.renderLegacy(); }

  renderLegacy(): void { this.renderCenter(this.containerEl); }

  private renderCenter(mount: HTMLElement): void {
    this.hide();
    const scroller = mount.closest<HTMLElement>('.vertical-tab-content') ?? this.containerEl ?? mount;
    if (scroller.classList.contains('vertical-tab-content')) {
      scroller.addClass('bmd-settings-host');
      this.hostEl = scroller;
    }
    mount.replaceChildren();

    const root = mount.createDiv({ cls: 'bmd-settings' });
    const nav = root.createDiv({ cls: 'bmd-settings-nav' });
    const tabsWrap = nav.createDiv({
      cls: 'bmd-settings-tabs',
      attr: { role: 'tablist', 'aria-label': t('设置分类') },
    });

    const version = this.plugin.manifest?.version?.trim();
    if (version) {
      nav.createSpan({ cls: 'bmd-settings-version bmd-mono', text: `v${version}` });
    }

    const tabButtons = new Map<SettingsTabId, HTMLButtonElement>();
    const panels = new Map<SettingsTabId, HTMLElement>();

    const selectTab = (id: SettingsTabId, focusButton = false) => {
      this.activeTab = id;
      for (const [key, btn] of tabButtons) {
        const active = key === id;
        btn.toggleClass('is-active', active);
        btn.setAttribute('aria-selected', String(active));
        btn.tabIndex = active ? 0 : -1;
        if (active && focusButton) btn.focus();
      }
      for (const [key, panel] of panels) {
        panel.hidden = key !== id;
      }
      if (id === 'display') this.refreshPreview?.();
    };

    for (const tab of SETTINGS_TABS) {
      const panelId = `bmd-settings-panel-${tab.id}`;
      const tabId = `bmd-settings-tab-${tab.id}`;
      const btn = tabsWrap.createEl('button', {
        cls: 'bmd-settings-tab',
        text: t(tab.label),
        attr: {
          id: tabId,
          type: 'button',
          role: 'tab',
          'aria-controls': panelId,
          'data-tab': tab.id,
        },
      });
      btn.addEventListener('click', () => selectTab(tab.id));
      btn.addEventListener('keydown', (event) => {
        const index = SETTINGS_TABS.findIndex((entry) => entry.id === tab.id);
        let nextIndex = -1;
        if (event.key === 'ArrowRight') nextIndex = (index + 1) % SETTINGS_TABS.length;
        else if (event.key === 'ArrowLeft') nextIndex = (index - 1 + SETTINGS_TABS.length) % SETTINGS_TABS.length;
        else if (event.key === 'Home') nextIndex = 0;
        else if (event.key === 'End') nextIndex = SETTINGS_TABS.length - 1;
        if (nextIndex >= 0) {
          event.preventDefault();
          const nextTab = SETTINGS_TABS[nextIndex];
          if (nextTab) selectTab(nextTab.id, true);
        }
      });
      tabButtons.set(tab.id, btn);

      const panel = root.createEl('section', {
        cls: 'bmd-settings-panel',
        attr: {
          id: panelId,
          role: 'tabpanel',
          'aria-labelledby': tabId,
          'data-panel': tab.id,
        },
      });
      panels.set(tab.id, panel);
    }

    const displayPanel = panels.get('display');
    const syncPanel = panels.get('sync');
    const gitPanel = panels.get('git');
    if (displayPanel) this.renderDisplayTab(displayPanel);
    if (syncPanel) this.renderSyncTab(syncPanel);
    if (gitPanel) this.renderGitTab(gitPanel);

    const keepFocusVisible = (event: FocusEvent) => {
      const target = event.target;
      if (!(target instanceof HTMLElement) || !root.isConnected || nav.contains(target)) return;
      if (!target.matches('input, select, textarea, button, [tabindex]') || target.closest('[hidden]')) return;
      const overlap = nav.getBoundingClientRect().bottom - target.getBoundingClientRect().top;
      if (overlap > 0) scroller.scrollTop = Math.max(0, scroller.scrollTop - overlap - 8);
    };
    root.addEventListener('focusin', keepFocusVisible);
    this.focusVisibilityCleanup = () => root.removeEventListener('focusin', keepFocusVisible);

    selectTab(this.activeTab);
  }

  private renderDisplayTab(parent: HTMLElement): void {
    this.renderLivePreview(parent);

    // Font size slider with crisp mono value readout.
    const fontSetting = this.createRow(parent, '差异面板字号', '调整差异正文及行号，不影响原文或其他插件。');
    const [fontMin, fontMax, fontStep] = SETTING_LIMITS.fontSize;
    const sliderWrap = fontSetting.controlEl.createDiv({ cls: 'bmd-slider-wrap' });
    const slider = sliderWrap.createEl('input', {
      cls: 'bmd-slider',
      attr: {
        type: 'range',
        min: String(fontMin),
        max: String(fontMax),
        step: String(fontStep),
        'aria-label': t('差异面板字号'),
        'data-setting': 'fontSize',
      },
    });
    slider.value = String(this.plugin.settings.fontSize);
    const fontValue = sliderWrap.createSpan({
      cls: 'bmd-slider-value bmd-mono',
      text: `${this.plugin.settings.fontSize} px`,
    });
    slider.addEventListener('input', () => {
      const next = Number(slider.value);
      if (!Number.isFinite(next)) return;
      this.plugin.settings.fontSize = next;
      fontValue.setText(`${next} px`);
      this.refreshPreview?.();
      void this.plugin.applySettings();
    });

    // Context lines: quick presets + compact numeric input.
    this.addNumericRow(parent, {
      key: 'contextLines',
      name: '上下文行数',
      desc: '每处改动周围展示的未修改行数；仅影响阅读，不改变逐项还原范围。0 表示只显示改动。',
      unit: t('行'),
      presets: CONTEXT_PRESETS,
      onLiveUpdate: (value) => this.refreshPreview?.(value),
    });

    // 2x2 hairline toggle grid for the 4 visual flags.
    const grid = parent.createDiv({ cls: 'bmd-toggle-grid' });
    const displayToggles: ReadonlyArray<{ key: ToggleKey; name: MessageKey; desc: MessageKey }> = [
      { key: 'showMarkers', name: '在编辑正文显示差异标记', desc: '源码编辑与实时预览中显示；阅读模式正文始终不显示。关闭后仍可使用差异面板。' },
      { key: 'inlineHighlights', name: '突出变化字词', desc: '使用更深的红绿底色标出变化字词；关闭不影响整行增删底色和旧新行配对。' },
      { key: 'showWhitespace', name: '显示变化空白符', desc: '变化空格显示 ·，Tab 显示 →，空行显示提示；复制仍得到原始 Markdown。' },
      { key: 'ignoreTablePadding', name: '忽略表格对齐填充', desc: '比较 Markdown 表格时忽略补齐列宽的空格与拉长的分隔线；不修改编辑器或源文件，仅降噪差异显示。' },
    ];
    for (const item of displayToggles) {
      const row = this.createRow(grid, item.name, item.desc);
      row.settingEl.setAttribute('data-setting-row', item.key);
      row.addToggle((control) => {
        control.setValue(this.plugin.settings[item.key]).onChange(async (value) => {
          this.plugin.settings[item.key] = value;
          this.refreshPreview?.();
          await this.plugin.applySettings();
        });
      });
    }
  }

  private renderLivePreview(parent: HTMLElement): void {
    const wrap = parent.createDiv({ cls: 'bmd-preview' });
    const bar = wrap.createDiv({ cls: 'bmd-preview-bar' });
    bar.createSpan({ cls: 'bmd-preview-title', text: t('实时预览') });
    const metaEl = bar.createSpan({ cls: 'bmd-preview-meta bmd-mono' });

    const card = wrap.createDiv({ cls: 'bmd-preview-card', attr: { 'aria-hidden': 'true' } });

    const makeRow = (
      kind: 'context' | 'deleted' | 'added',
      oldLine: string,
      newLine: string,
      sign: string,
      marker?: string,
    ): { row: HTMLElement; textEl: HTMLElement } => {
      const row = card.createDiv({ cls: `bmd-preview-row bmd-preview-row--${kind}` });
      const gutter = row.createSpan({ cls: 'bmd-preview-gutter' });
      if (marker) gutter.createSpan({ cls: 'bmd-preview-flag', text: marker });
      row.createSpan({ cls: 'bmd-preview-ln', text: oldLine });
      row.createSpan({ cls: 'bmd-preview-ln', text: newLine });
      row.createSpan({ cls: 'bmd-preview-sign', text: sign });
      const textEl = row.createSpan({ cls: 'bmd-preview-text' });
      return { row, textEl };
    };

    const topContext = makeRow('context', '11', '11', ' ');
    topContext.textEl.setText(t('## 写作记录'));

    const deletedLine = makeRow('deleted', '12', '', '−');
    deletedLine.textEl.createSpan({ text: t('保留旧') });
    deletedLine.textEl.createEl('mark', { cls: 'bmd-inline-change bmd-inline-deleted', text: t('说明') });
    deletedLine.textEl.createSpan({ cls: 'bmd-inline-whitespace', text: '  ' });

    const addedLine = makeRow('added', '', '12', '+', '~1');
    addedLine.textEl.createSpan({ text: t('保留新') });
    addedLine.textEl.createEl('mark', { cls: 'bmd-inline-change bmd-inline-added', text: t('草案') });
    addedLine.textEl.createSpan({ cls: 'bmd-inline-whitespace', text: '\t', attr: { 'data-symbol': '→' } });

    const tableContext = makeRow('context', '13', '13', ' ');
    tableContext.textEl.setText(t('| 字段 | 说明 |'));

    const tableDeleted = makeRow('deleted', '13', '', '−');
    tableDeleted.textEl.setText(t('| 字段 | 说明 |'));

    const tableAdded = makeRow('added', '', '13', '+', '~1');
    tableAdded.textEl.createSpan({ text: t('| 字段') });
    tableAdded.textEl.createSpan({ cls: 'bmd-inline-whitespace', text: '   ' });
    tableAdded.textEl.createSpan({ text: t('| 说明 |') });

    const refresh = (overrideContextLines?: number) => {
      const { fontSize, showMarkers, inlineHighlights, showWhitespace, ignoreTablePadding } = this.plugin.settings;
      const contextLines = overrideContextLines ?? this.plugin.settings.contextLines;
      card.style.setProperty('--bmd-preview-font-size', `${fontSize}px`);
      card.toggleClass('bmd-preview-no-markers', !showMarkers);
      card.toggleClass('bmd-no-inline-highlights', !inlineHighlights);
      card.toggleClass('bmd-hide-whitespace', !showWhitespace);

      topContext.row.hidden = contextLines === 0;
      tableContext.row.hidden = !ignoreTablePadding || contextLines === 0;
      tableDeleted.row.hidden = ignoreTablePadding;
      tableAdded.row.hidden = ignoreTablePadding;

      metaEl.setText(
        contextLines === 0
          ? t('{size} px · 仅显示改动', { size: fontSize })
          : t('{size} px · {count} 行上下文', { size: fontSize, count: contextLines }),
      );
    };

    this.refreshPreview = refresh;
    refresh();
  }

  private renderSyncTab(parent: HTMLElement): void {
    const navSection = parent.createDiv({ cls: 'bmd-section-block' });
    const navHead = navSection.createDiv({ cls: 'bmd-block-head' });
    navHead.createSpan({ cls: 'bmd-block-title', text: t('定位联动') });

    const cardGrid = navSection.createDiv({ cls: 'bmd-card-grid' });
    const cards: ReadonlyArray<{
      key: ToggleKey;
      icon: string;
      name: MessageKey;
      meta: MessageKey;
      desc: MessageKey;
    }> = [
      {
        key: 'followEditor',
        icon: 'panel-right',
        name: '左侧选行定位右侧',
        meta: '编辑器光标 → 已开面板',
        desc: '只联动已打开的面板，必要时滚动但不强制居中；不抢编辑焦点，也不会自动打开面板。',
      },
      {
        key: 'followNavigation',
        icon: 'crosshair',
        name: '主动导航定位原文',
        meta: '旗标 · 翻页 · 行号 → 居中原文',
        desc: '点击编辑区旗标、上一处/下一处、区块标题或改动行号时，居中定位原文；已显示的文档保持原模式和按钮焦点。',
      },
    ];

    for (const spec of cards) {
      const enabled = this.plugin.settings[spec.key];
      const card = cardGrid.createDiv({
        cls: `bmd-feature-card${enabled ? ' is-on' : ''}`,
        attr: { 'data-setting-card': spec.key },
      });

      const head = card.createDiv({ cls: 'bmd-card-head' });
      const lead = head.createDiv({ cls: 'bmd-card-lead' });
      const iconBox = lead.createSpan({ cls: 'bmd-card-icon', attr: { 'aria-hidden': 'true' } });
      setIcon(iconBox, spec.icon);
      lead.createSpan({ cls: 'bmd-card-title', text: t(spec.name) });

      const toggleSlot = head.createDiv({ cls: 'bmd-card-toggle' });
      const toggle = new ToggleComponent(toggleSlot);
      toggle.setValue(enabled);
      toggle.toggleEl.setAttribute('aria-label', t(spec.name));

      const applyToggle = async (value: boolean) => {
        this.plugin.settings[spec.key] = value;
        card.toggleClass('is-on', value);
        await this.plugin.applySettings();
      };
      toggle.onChange((value) => { void applyToggle(value); });

      card.addEventListener('click', (event) => {
        const target = event.target;
        if (target instanceof Element && target.closest('input, button, .checkbox-container, .bmd-tip')) return;
        const next = !this.plugin.settings[spec.key];
        toggle.setValue(next);
        void applyToggle(next);
      });

      const foot = card.createDiv({ cls: 'bmd-card-foot' });
      foot.createSpan({ cls: 'bmd-card-meta', text: t(spec.meta) });
      this.appendTip(foot, spec.desc);
    }

    const refreshHead = parent.createDiv({ cls: 'bmd-section-divider' });
    refreshHead.createSpan({ cls: 'bmd-block-title', text: t('刷新节奏') });

    this.addNumericRow(parent, {
      key: 'editDelayMs',
      name: '编辑后刷新延迟',
      desc: '最后一次编辑后等待多久更新差异；数值越小，刷新越及时。',
      unit: 'ms',
      presets: EDIT_DELAY_PRESETS,
    });

    this.addNumericRow(parent, {
      key: 'gitPollSeconds',
      name: 'Git 变化检测间隔',
      desc: '定时检查打开文档的 HEAD/跟踪状态；切回应用或手动刷新也会检查。',
      unit: t('秒'),
      presets: GIT_POLL_PRESETS,
    });
  }

  private renderGitTab(parent: HTMLElement): void {
    this.addNumericRow(parent, {
      key: 'maxFileMiB',
      name: '文档大小上限',
      desc: '按每个版本的 UTF-8 字节数计算。提高上限可能增加内存占用和界面停顿；计算超时保护仍保留。',
      unit: 'MiB',
    });

    this.addNumericRow(parent, {
      key: 'maxLines',
      name: '文档行数上限',
      desc: '分别限制 HEAD 与当前内容，末尾换行后的空行也计入。提高上限不保证大型差异一定能完成计算。',
      unit: t('行'),
      wideInput: true,
    });

    const gitSetting = this.createRow(parent, 'Git 可执行文件', '默认使用 PATH 中的 git，也可填写完整路径；不要附加参数或引号。');
    gitSetting.addText((text) => {
      text.inputEl.addClass('bmd-git-input', 'bmd-mono');
      text.inputEl.setAttribute('data-setting', 'gitPath');
      text.setPlaceholder(DEFAULT_SETTINGS.gitPath).setValue(this.plugin.settings.gitPath);
      text.inputEl.addEventListener('change', () => {
        const next = text.getValue().trim() || DEFAULT_SETTINGS.gitPath;
        this.plugin.settings.gitPath = next;
        text.setValue(next);
        void this.plugin.applySettings();
      });
    });

    // Quiet left-rail safety footnote instead of a non-interactive fake setting row.
    const safety = parent.createDiv({ cls: 'bmd-safety-note' });
    const safetyHead = safety.createDiv({ cls: 'bmd-safety-head' });
    const safetyIcon = safetyHead.createSpan({ cls: 'bmd-safety-icon', attr: { 'aria-hidden': 'true' } });
    setIcon(safetyIcon, 'shield-check');
    safetyHead.createSpan({ cls: 'bmd-safety-title', text: t('还原安全说明') });
    safety.createEl('p', {
      cls: 'bmd-safety-body',
      text: t('比较基准固定为 HEAD。Git 操作只读，不执行暂存或提交。只有确认“还原此项”后才修改编辑器；确认与过期检查不可关闭。'),
    });
  }

  private createRow(parent: HTMLElement, name: MessageKey, desc: MessageKey): Setting {
    const setting = new Setting(parent).setName(t(name));
    setting.nameEl.addClass('bmd-setting-name');
    this.appendTip(setting.nameEl, desc);
    return setting;
  }

  private appendTip(parent: HTMLElement, desc: MessageKey): HTMLElement {
    const text = t(desc);
    const tip = parent.createSpan({
      cls: 'bmd-tip',
      attr: { tabindex: '0', role: 'note', 'aria-label': text },
    });
    setIcon(tip, 'info');
    setTooltip(tip, text, { placement: 'top' });
    tip.addEventListener('click', (event) => event.stopPropagation());
    return tip;
  }

  private addNumericRow(parent: HTMLElement, options: {
    key: NumericKey;
    name: MessageKey;
    desc: MessageKey;
    unit: string;
    presets?: readonly number[];
    wideInput?: boolean;
    onLiveUpdate?: (value: number) => void;
  }): void {
    const [min, max, step] = SETTING_LIMITS[options.key];
    const setting = this.createRow(parent, options.name, options.desc);
    const controls = setting.controlEl.createDiv({ cls: 'bmd-num-controls' });
    const presetButtons = new Map<number, HTMLButtonElement>();

    const syncPresets = (current: number) => {
      for (const [preset, btn] of presetButtons) {
        const selected = preset === current;
        btn.toggleClass('is-selected', selected);
        btn.setAttribute('aria-pressed', String(selected));
      }
    };

    const commit = (raw: number) => {
      const clamped = Math.min(max, Math.max(min, Math.round(raw)));
      this.plugin.settings[options.key] = clamped;
      input.value = String(clamped);
      syncPresets(clamped);
      options.onLiveUpdate?.(clamped);
      void this.plugin.applySettings();
    };

    if (options.presets?.length) {
      const seg = controls.createDiv({ cls: 'bmd-presets' });
      for (const preset of options.presets) {
        const btn = seg.createEl('button', {
          cls: 'bmd-preset-btn',
          text: String(preset),
          attr: { type: 'button', 'aria-pressed': 'false' },
        });
        btn.addEventListener('click', () => commit(preset));
        presetButtons.set(preset, btn);
      }
    }

    const wrap = controls.createDiv({ cls: 'bmd-num-wrap' });
    const input = wrap.createEl('input', {
      cls: `bmd-num-input bmd-mono${options.wideInput ? ' is-wide' : ''}`,
      attr: {
        type: 'number',
        min: String(min),
        max: String(max),
        step: String(step),
        'aria-label': t(options.name),
        'data-setting': options.key,
      },
    });
    input.value = String(this.plugin.settings[options.key]);
    wrap.createSpan({ cls: 'bmd-num-unit', text: options.unit });
    syncPresets(this.plugin.settings[options.key]);

    input.addEventListener('input', () => {
      const parsed = input.value.trim() ? Number(input.value) : NaN;
      if (Number.isFinite(parsed) && parsed >= min && parsed <= max) {
        const rounded = Math.round(parsed);
        syncPresets(rounded);
        options.onLiveUpdate?.(rounded);
      } else {
        syncPresets(-1);
      }
    });

    input.addEventListener('change', () => {
      const parsed = input.value.trim() ? Number(input.value) : NaN;
      if (!Number.isFinite(parsed)) {
        const saved = this.plugin.settings[options.key];
        input.value = String(saved);
        syncPresets(saved);
        options.onLiveUpdate?.(saved);
        return;
      }
      commit(parsed);
    });
  }
}
