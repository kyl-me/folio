import type { AnnotationColor, ReaderSettings, ReaderThemeId, FontFamilyId } from '@/types';

export interface ReaderTheme {
  id: ReaderThemeId;
  label: string;
  bg: string;
  fg: string;
  accent: string;
  surface: string;
  border: string;
  isDark: boolean;
}

export const READER_THEMES: ReaderTheme[] = [
  { id: 'light', label: '纸白', bg: '#ffffff', fg: '#25272b', accent: '#2864c5', surface: '#f4f6f8', border: '#dfe3e8', isDark: false },
  { id: 'sepia', label: '羊皮纸', bg: '#f4ecd9', fg: '#43382b', accent: '#8f5f30', surface: '#ece1ca', border: '#d7c8ad', isDark: false },
  { id: 'grass', label: '豆绿', bg: '#e7efe4', fg: '#303d34', accent: '#39734b', surface: '#dce8d9', border: '#c1d2c0', isDark: false },
  { id: 'gray', label: '浅灰', bg: '#e9eaec', fg: '#34363a', accent: '#556b83', surface: '#dedfe2', border: '#c9cbd0', isDark: false },
  { id: 'dark', label: '夜读', bg: '#252729', fg: '#d8d9da', accent: '#8bb4f0', surface: '#303337', border: '#484b50', isDark: true },
  { id: 'midnight', label: '午夜', bg: '#111820', fg: '#d3dce5', accent: '#79b8df', surface: '#1b2631', border: '#354351', isDark: true },
];

export const FONT_FAMILIES: Record<FontFamilyId, { label: string; stack: string }> = {
  system: { label: '系统默认', stack: 'system-ui, -apple-system, "Segoe UI", sans-serif' },
  serif: { label: '宋体 / 衬线', stack: '"Noto Serif SC", "Source Han Serif SC", Georgia, serif' },
  sans: { label: '黑体 / 无衬线', stack: '"Noto Sans SC", "Source Han Sans SC", system-ui, sans-serif' },
  kai: { label: '楷体', stack: '"LXGW WenKai", "Kaiti SC", KaiTi, STKaiti, serif' },
  mono: { label: '等宽', stack: 'ui-monospace, "SFMono-Regular", Consolas, monospace' },
};

export const ANNOTATION_COLORS: Record<AnnotationColor, { label: string; light: { fill: string; stroke: string }; dark: { fill: string; stroke: string } }> = {
  yellow: { label: '黄色', light: { fill: '#f4d35e', stroke: '#c79c19' }, dark: { fill: '#d5ad35', stroke: '#f0cf64' } },
  green: { label: '绿色', light: { fill: '#77c893', stroke: '#398558' }, dark: { fill: '#398558', stroke: '#81d49b' } },
  blue: { label: '蓝色', light: { fill: '#78b7ea', stroke: '#367bac' }, dark: { fill: '#3b79a8', stroke: '#81c2f0' } },
  pink: { label: '粉色', light: { fill: '#eea0b5', stroke: '#b75270' }, dark: { fill: '#a94e69', stroke: '#f0a0b7' } },
  purple: { label: '紫色', light: { fill: '#b7a1e8', stroke: '#7657ad' }, dark: { fill: '#70589f', stroke: '#c1a9f1' } },
};

export function getReaderTheme(id: ReaderThemeId): ReaderTheme {
  return READER_THEMES.find((theme) => theme.id === id) ?? READER_THEMES[1];
}

export function buildReaderStyles(settings: ReaderSettings): string {
  const theme = getReaderTheme(settings.theme);
  const font = FONT_FAMILIES[settings.fontFamily].stack;
  const align = settings.justify ? 'justify' : 'start';
  return `:root { color-scheme: ${theme.isDark ? 'dark' : 'light'}; --reader-bg: ${theme.bg}; --reader-fg: ${theme.fg}; --reader-accent: ${theme.accent}; }
html, body { background: ${theme.bg} !important; color: ${theme.fg} !important; font-family: ${font} !important; font-size: ${settings.fontSize}px !important; line-height: ${settings.lineHeight} !important; color-scheme: ${theme.isDark ? 'dark' : 'light'}; }
body, p, li, blockquote, dd, dt, td, th { color: ${theme.fg} !important; font-family: ${font} !important; line-height: ${settings.lineHeight} !important; text-align: ${align} !important; }
p, li, blockquote { margin-bottom: ${settings.paragraphSpacing}em !important; }
h1, h2, h3, h4, h5, h6 { color: ${theme.fg} !important; font-family: ${font} !important; line-height: 1.3 !important; }
a { color: ${theme.accent} !important; }
table { max-width: 100% !important; border-collapse: collapse !important; }
th, td { border: 1px solid ${theme.border} !important; padding: .35em .55em !important; }
pre, code, kbd, samp { font-family: ${FONT_FAMILIES.mono.stack} !important; }
pre { max-width: 100% !important; overflow-x: auto !important; white-space: pre-wrap !important; background: ${theme.isDark ? '#0003' : '#0000000a'} !important; padding: .75em !important; }
img, svg, video, canvas { max-width: 100% !important; max-height: 90vh !important; object-fit: contain; }
::selection { background: ${theme.accent}55; }
`;
}
