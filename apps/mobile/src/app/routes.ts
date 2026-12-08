import type { ComponentType } from 'react';
import type { Permission } from '@simplecrm/shared';
import { TodayScreen } from '../features/home/TodayScreen';
import { LeadsScreen } from '../features/leads/LeadsScreen';
import { TasksScreen } from '../features/tasks/TasksScreen';
import { SettingsScreen } from '../features/settings/SettingsScreen';
import type { Sync } from '../sync/engine';

export interface ScreenProps { sync: Sync; onSignOut: () => void; openLead: (id: string | null) => void; openLeadId: string | null }

export interface TabDef {
  key: string;
  label: string;
  icon: string;
  /** Hidden from the bar when the role lacks this. */
  perm: Permission;
  /** The module that owns the screen — the same split as the web app's routes.tsx. */
  module: 'home' | 'leads' | 'tasks' | 'settings';
  Screen: ComponentType<ScreenProps>;
}

/**
 * C1 · The mobile counterpart of apps/web/src/app/routes.tsx, and the only file that knows
 * about more than one feature. A feature folder is reachable from here and from nowhere else.
 */
export const TABS: TabDef[] = [
  { key: 'today', label: 'Today', icon: '☀', perm: 'lead:read', module: 'home', Screen: TodayScreen },
  { key: 'leads', label: 'Leads', icon: '◎', perm: 'lead:read', module: 'leads', Screen: LeadsScreen },
  { key: 'tasks', label: 'Tasks', icon: '✓', perm: 'task:read', module: 'tasks', Screen: TasksScreen },
  { key: 'you', label: 'You', icon: '☰', perm: 'report:read', module: 'settings', Screen: SettingsScreen },
];
