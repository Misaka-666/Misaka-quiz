export class ThemeMode {
  static readonly Light: string = 'light';
  static readonly Dark: string = 'dark';
  static readonly EyeCare: string = 'eye_care';
}

export function readThemeMode(value: string, legacyDark: boolean): string {
  if (value === ThemeMode.Light || value === ThemeMode.Dark || value === ThemeMode.EyeCare) {
    return value;
  }
  return legacyDark ? ThemeMode.Dark : ThemeMode.Light;
}

export class EyeCareColors {
  static readonly PRIMARY: string = '#265759';
  static readonly PRIMARY_SOFT: string = '#DCEAE4';
  static readonly ON_BRAND: string = '#FFFCF6';
  static readonly ON_BRAND_SUB: string = '#E0EAE4';
  static readonly BG: string = '#EDE5DA';
  static readonly CARD: string = '#FAF7F0';
  static readonly TEXT: string = '#2D281F';
  static readonly TEXT_SUB: string = '#62574B';
  static readonly TEXT_TERTIARY: string = '#6C6053';
  static readonly TEXT_DISABLED: string = '#8B7D70';
  static readonly MUTED: string = '#F3EBE0';
  static readonly BORDER: string = '#D4C6B6';
  static readonly GREEN: string = '#296446';
  static readonly GREEN_SOFT: string = '#DDEBDB';
  static readonly RED: string = '#A33135';
  static readonly RED_SOFT: string = '#F5DFDA';
  static readonly AMBER: string = '#87511B';
  static readonly AMBER_SOFT: string = '#F7E8CE';
  static readonly WARN: string = '#87511B';
  static readonly ACCENT_PURPLE: string = '#674185';
  static readonly ACTION: string = '#B7520C';
}
