import type { ComponentType } from 'react';
import type { Permission } from '@simplecrm/shared';
import { TodayScreen } from '../features/home/TodayScreen';
import { LeadsScreen } from '../features/leads/LeadsScreen';
import { TasksScreen } from '../features/tasks/TasksScreen';
import { SettingsScreen } from '../features/settings/SettingsScreen';
import { PipelineScreen } from '../features/pipeline/PipelineScreen';
import { MarketingScreen } from '../features/marketing/MarketingScreen';
import type { Sync } from '../sync/engine';

export interface ScreenProps { sync: Sync; onSignOut: () => void; openLead: (id: string | null) => void; openLeadId: string | null }

export interface TabDef {
  key: string;
  label: string;
  /** Hidden from the bar when the role lacks this. */
  perm: Permission;
  /** The module that owns the screen — the same split as the web app's routes.tsx. */
  module: 'home' | 'leads' | 'pipeline' | 'tasks' | 'marketing' | 'settings';
  Screen: ComponentType<ScreenProps>;
}

/**
 * C1 · The mobile counterpart of apps/web/src/app/routes.tsx, and the only file that knows
 * about more than one feature. A feature folder is reachable from here and from nowhere else.
 */
export const TABS: TabDef[] = [
  { key: 'today', label: 'Today', perm: 'lead:read', module: 'home', Screen: TodayScreen },
  { key: 'leads', label: 'Leads', perm: 'lead:read', module: 'leads', Screen: LeadsScreen },
  { key: 'pipeline', label: 'Pipeline', perm: 'lead:read', module: 'pipeline', Screen: PipelineScreen },
  { key: 'tasks', label: 'Tasks', perm: 'task:read', module: 'tasks', Screen: TasksScreen },
  { key: 'marketing', label: 'Marketing', perm: 'ai:use', module: 'marketing', Screen: MarketingScreen },
  { key: 'you', label: 'You', perm: 'report:read', module: 'settings', Screen: SettingsScreen },
];
