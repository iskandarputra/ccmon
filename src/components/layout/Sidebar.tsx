/**
 * @file Sidebar.tsx
 * @brief View navigation: the tab row inside the title bar. The file keeps its
 *        old name because scripts/promo/views.ts parses VIEWS and the render
 *        below out of it.
 * @author Iskandar Putra <www.iskandarputra.com>
 */

import { useUsageStore, type ViewId } from '../../store/useUsageStore';
import { Glyph, VIEW_GLYPHS } from './Icons';

export interface ViewDef {
  id: ViewId;
  label: string;
  badge?: string;
}

export const CORE_VIEWS: ViewDef[] = [
  { id: 'overview', label: 'pulse' },
  { id: 'insights', label: 'analytics' },
  { id: 'projects', label: 'projects' },
  { id: 'accounts', label: 'accounts' },
];

export const VIEWS: ViewDef[] = [
  ...CORE_VIEWS,
  { id: 'spatial', label: '3d canvas' },
  { id: 'advisor', label: 'ai advisor' },
  { id: 'sessions', label: 'sessions' },
  { id: 'blocks', label: 'blocks' },
  { id: 'models', label: 'models' },
  { id: 'links', label: 'resources' },
  { id: 'settings', label: 'settings' },
];

export interface NavGroup {
  name: string;
  items: ViewDef[];
}

/**
 * The key that selects VIEWS[i], and the badge NavItem prints for it. ONE
 * alphabet, exported, because the badge and `App.tsx#useViewHotkeys` used to
 * derive their own: the badge printed '0'/'-' for the last two views while the
 * handler did `Number(e.key) - 1`, which is -1 for '0' and NaN for '-'. Both
 * badges promised a key that did nothing. Anything reading a view hotkey must
 * come through here.
 */
export const VIEW_KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0', '-', '='] as const;

/** The key for a position in VIEWS, or '' past the end of the alphabet. */
export const hotkeyFor = (index: number): string => VIEW_KEYS[index] ?? '';

/** VIEWS index for a pressed key, or -1 when the key is not a view hotkey. */
export const viewIndexForKey = (key: string): number =>
  (VIEW_KEYS as readonly string[]).indexOf(key);

interface NavItemProps {
  view: ViewDef;
  index: number;
  active: boolean;
  onSelect: (id: ViewId) => void;
}

function NavItem({ view, index, active, onSelect }: NavItemProps) {
  const key = hotkeyFor(index);
  return (
    <button
      className={`nav-item ${active ? 'is-active' : ''}`}
      onClick={() => onSelect(view.id)}
      title={key ? `${view.label} (${key})` : view.label}
      aria-current={active ? 'page' : undefined}
    >
      <Glyph className="nav-icon" size={13}>
        {VIEW_GLYPHS[view.id]}
      </Glyph>
      <span className="nav-label">{view.label}</span>
      {key && <span className="nav-key">{key}</span>}
    </button>
  );
}

/**
 * Position of a view in VIEWS — which is exactly the hotkey `useViewHotkeys`
 * binds it to. The secondary groups below render views out of VIEWS order, so
 * they MUST look their index up rather than count their own children: the
 * hardcoded 5/6/11 this replaces printed 6/7/= on keys that were really 5/6/-.
 */
const viewIndex = (id: ViewId): number => VIEWS.findIndex((v) => v.id === id);

export function Sidebar() {
  const view = useUsageStore((s) => s.view);
  const setView = useUsageStore((s) => s.setView);

  const groups: NavGroup[] = [{ name: 'Workspace', items: CORE_VIEWS }];

  return (
    <nav className="topnav" aria-label="views" onDoubleClick={(e) => e.stopPropagation()}>
      {groups.map((group) => (
        <div key={group.name} className="nav-group" role="group" aria-label={group.name}>
          {group.items.map((v, i) => (
            <NavItem key={v.id} view={v} index={i} active={view === v.id} onSelect={setView} />
          ))}
        </div>
      ))}
      <span className="nav-sep" aria-hidden="true" />
      <div className="nav-group nav-group-secondary" role="group" aria-label="Tools">
        <NavItem
          view={{ id: 'spatial', label: '3d canvas' }}
          index={viewIndex('spatial')}
          active={view === 'spatial'}
          onSelect={setView}
        />
        <NavItem
          view={{ id: 'advisor', label: 'ai advisor' }}
          index={viewIndex('advisor')}
          active={view === 'advisor'}
          onSelect={setView}
        />
        <NavItem
          view={{ id: 'settings', label: 'settings' }}
          index={viewIndex('settings')}
          active={view === 'settings'}
          onSelect={setView}
        />
      </div>
    </nav>
  );
}
