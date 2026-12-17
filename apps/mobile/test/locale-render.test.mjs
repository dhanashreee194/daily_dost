import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';

const state = vi.hoisted(() => ({ locale: 'en' }));

vi.mock('react-native', async () => {
  const ReactRuntime = await import('react');
  const element = ReactRuntime.createElement;
  const block = ({ children, keyboardVerticalOffset, contentContainerStyle, keyboardShouldPersistTaps, keyboardDismissMode,
    horizontal, showsHorizontalScrollIndicator, accessibilityRole, accessibilityLabel, accessibilityState, selected, expanded,
    onPress, ...props }) => element('div', { 'aria-label': accessibilityLabel, role: accessibilityRole === 'button' ? 'button' : undefined, ...props }, children);
  const text = ({ children, accessibilityRole, accessibilityLiveRegion, numberOfLines, adjustsFontSizeToFit, minimumFontScale, ...props }) => element('span', props, children);
  const input = ({ accessibilityLabel, placeholderTextColor, secureTextEntry, autoCapitalize, keyboardType, autoFocus, onChangeText, ...props }) =>
    element('input', { 'aria-label': accessibilityLabel, type: secureTextEntry ? 'password' : 'text', onChange: (event) => onChangeText?.(event.target.value), ...props });
  const button = ({ title, color, ...props }) => element('button', props, title);
  const flatList = ({ data, renderItem, ListEmptyComponent }) => data.length
    ? element('div', null, ...data.map((item, index) => renderItem({ item, index })))
    : element('div', null, ListEmptyComponent);
  return {
    Button: button,
    FlatList: flatList,
    KeyboardAvoidingView: block,
    Platform: { OS: 'ios' },
    ScrollView: block,
    Text: text,
    TextInput: input,
    View: block,
    Pressable: block,
  };
});

vi.mock('../src/app/locale-context.tsx', async () => {
  const { createTranslator } = await import('../../../packages/shared/src/index.ts');
  return { useLocale: () => createTranslator(state.locale) };
});
vi.mock('../src/app/session.ts', () => ({ login: vi.fn() }));
vi.mock('../src/app/settings-context.tsx', () => ({ useStages: () => ({ stages: ['New', 'Won'] }) }));
vi.mock('expo-secure-store', () => ({ getItemAsync: vi.fn(), setItemAsync: vi.fn() }));

const { LoginScreen } = await import('../src/features/auth/LoginScreen.tsx');
const { PipelineScreen } = await import('../src/features/pipeline/PipelineScreen.tsx');

describe('localized mobile sign-in rendering', () => {
  beforeEach(() => { state.locale = 'en'; });
  it.each([
    ['en', 'Sign in', 'Workspace'],
    ['hi', 'साइन इन करें', 'कार्यक्षेत्र'],
    ['mr', 'साइन इन करा', 'कार्यक्षेत्र'],
  ])('renders translated sign-in controls for %s', (locale, buttonText, workspaceLabel) => {
    state.locale = locale;
    const markup = renderToStaticMarkup(React.createElement(LoginScreen, { onDone: () => undefined }));
    expect(markup).toContain(buttonText);
    expect(markup).toContain(`aria-label="${workspaceLabel}"`);
  });

  it.each([
    ['en', 'Pipeline', 'No leads in this stage yet.'],
    ['hi', 'पाइपलाइन', 'इस चरण में अभी कोई लीड नहीं है।'],
    ['mr', 'पाइपलाइन', 'या टप्प्यात अजून लीड्स नाहीत.'],
  ])('renders localized Pipeline heading and empty state for %s', (locale, heading, empty) => {
    state.locale = locale;
    const markup = renderToStaticMarkup(React.createElement(PipelineScreen, {
      sync: { rowsOf: () => [] }, openLead: () => undefined,
    }));
    expect(markup).toContain(heading);
    expect(markup).toContain(empty);
  });
});
