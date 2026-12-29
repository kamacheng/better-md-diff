// Test-only host boundary for Obsidian's imperative settings controls.
export class PluginSettingTab {
  containerEl = document.createElement('div');
  hide(): void {}
}

class InputControl {
  inputEl: HTMLInputElement;
  constructor(parent: HTMLElement, type: string) {
    this.inputEl = parent.ownerDocument.createElement('input');
    this.inputEl.type = type;
    parent.append(this.inputEl);
  }
  setValue(value: string | number | boolean): this {
    if (typeof value === 'boolean') this.inputEl.checked = value;
    else this.inputEl.value = String(value);
    return this;
  }
  getValue(): string { return this.inputEl.value; }
  setPlaceholder(value: string): this { this.inputEl.placeholder = value; return this; }
  setLimits(min: number, max: number, step: number): this {
    this.inputEl.min = String(min); this.inputEl.max = String(max); this.inputEl.step = String(step);
    return this;
  }
}
class ToggleControl extends InputControl {
  toggleEl: HTMLElement;
  constructor(parent: HTMLElement) {
    super(parent, 'checkbox');
    this.toggleEl = this.inputEl;
  }
  onChange(callback: (value: boolean) => unknown): this {
    this.inputEl.addEventListener('change', () => { callback(this.inputEl.checked); }); return this;
  }
}
export class ToggleComponent extends ToggleControl {}

class SliderControl extends InputControl {
  onChange(callback: (value: number) => unknown): this {
    this.inputEl.addEventListener('input', () => { callback(Number(this.inputEl.value)); }); return this;
  }
}

export class ButtonControl {
  buttonEl: HTMLButtonElement;
  constructor(parent: HTMLElement) { this.buttonEl = parent.ownerDocument.createElement('button'); parent.append(this.buttonEl); }
  setButtonText(text: string): this { this.buttonEl.textContent = text; return this; }
  setDisabled(value: boolean): this { this.buttonEl.disabled = value; return this; }
  setDestructive(): this { this.buttonEl.classList.add('mod-destructive'); return this; }
  setCta(): this { this.buttonEl.classList.add('mod-cta'); return this; }
  onClick(callback: () => unknown): this { this.buttonEl.addEventListener('click', () => { callback(); }); return this; }
}

export function setIcon(parent: HTMLElement, iconId: string): void {
  parent.setAttribute('data-icon', iconId);
}

export function setTooltip(el: HTMLElement, tooltip: string, options?: { placement?: string }): void {
  el.setAttribute('aria-label', tooltip);
  if (options?.placement) el.setAttribute('data-tooltip-position', options.placement);
}

export class Setting {
  settingEl: HTMLElement;
  nameEl: HTMLElement;
  descEl: HTMLElement;
  controlEl: HTMLElement;
  constructor(parent: HTMLElement) {
    this.settingEl = parent.ownerDocument.createElement('section');
    this.nameEl = parent.ownerDocument.createElement('label');
    this.descEl = parent.ownerDocument.createElement('p');
    this.controlEl = parent.ownerDocument.createElement('div');
    this.settingEl.append(this.nameEl, this.descEl, this.controlEl);
    parent.append(this.settingEl);
  }
  setName(name: string): this { this.nameEl.textContent = name; return this; }
  setDesc(desc: string): this { this.descEl.textContent = desc; return this; }
  setHeading(): this { this.settingEl.classList.add('setting-heading'); return this; }
  addToggle(callback: (control: ToggleControl) => unknown): this { callback(new ToggleControl(this.controlEl)); return this; }
  addSlider(callback: (control: SliderControl) => unknown): this { callback(new SliderControl(this.controlEl, 'range')); return this; }
  addText(callback: (control: InputControl) => unknown): this { callback(new InputControl(this.controlEl, 'text')); return this; }
  addButton(callback: (control: ButtonControl) => unknown): this { callback(new ButtonControl(this.controlEl)); return this; }
}
