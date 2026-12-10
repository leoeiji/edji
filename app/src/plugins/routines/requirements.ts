import type { PermissionId } from '@/core/permissions';
import type { Action, Graph, RoutineDraft, Trigger } from './types';

const TRIGGER_PERMISSIONS: Record<Trigger['kind'], PermissionId[]> = {
  bluetooth: ['nearby_devices'],
  wifi: ['fine_location', 'background_location'],
  place: ['fine_location', 'background_location'],
  time: ['exact_alarms'],
  notification: ['notification_access'],
  calendar: ['calendar', 'exact_alarms'],
};

/** Permissions a trigger needs. */
export function triggerPermissions(trigger: Trigger): PermissionId[] {
  return TRIGGER_PERMISSIONS[trigger.kind];
}

/** Permissions an action needs; they can depend on its options (silent mode, notify reply). */
export function actionPermissions(action: Action): PermissionId[] {
  switch (action.kind) {
    case 'open_app':
    case 'open_url':
      return ['background_launch'];
    case 'notify':
      return ['notifications'];
    case 'speak':
      // The system voice needs no permission.
      return [];
    case 'sound_mode':
      // Normal and vibrate need nothing; leaving silent or DND touches the DND policy.
      return action.mode === 'silent' || action.mode === 'dnd' ? ['dnd_access'] : [];
    case 'ask_agent':
      return action.reply === 'silent' ? [] : ['notifications'];
    case 'run_tool':
      // Runs in JS with no network; a failure notifies, but that is optional.
      return [];
  }
}

/** Every permission a routine needs to run, without repeats, trigger first. */
export function requiredPermissions(draft: Pick<RoutineDraft, 'trigger' | 'actions'>): PermissionId[] {
  const ids = [...triggerPermissions(draft.trigger), ...draft.actions.flatMap(actionPermissions)];
  return [...new Set(ids)];
}

/**
 * Whether the routine sends text off the device (to the agent, the light model or a web address), which needs the
 * routines opt-in besides permissions (ADR 0044: the `http` and `classify` nodes count too).
 */
export function usesNetwork(draft: Pick<RoutineDraft, 'actions'> & { graph?: Graph | null }): boolean {
  return draft.actions.some((a) => a.kind === 'ask_agent') || (draft.graph?.nodes.some((n) => n.kind === 'http' || n.kind === 'classify') ?? false);
}
