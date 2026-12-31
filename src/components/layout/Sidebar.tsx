/**
 * @file Sidebar.tsx
 * @brief Collapsible left navigation rail. Keeps VIEWS/CORE_VIEWS/VIEW_KEYS
 *        exports intact so scripts/promo/views.ts and hotkeys stay in lockstep.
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
  { id: 'overview', label: 'Pulse' },
  { id: 'insights', label: 'Analytics' },
  { id: 'projects', label: 'Projects' },
  { id: 'accounts', label: 'Accounts' },
];

export const VIEWS: ViewDef[] = [
  ...CORE_VIEWS,
  { id: 'spatial', label: '3D Studio' },
  { id: 'advisor', label: 'AI Advisor' },
  { id: 'sessions', label: 'Sessions' },
  { id: 'blocks', label: 'Blocks' },
  { id: 'models', label: 'Models' },
  { id: 'links', label: 'Resources' },
  { id: 'settings', label: 'Settings' },
];

export interface NavGroup {
  name: string;
  items: ViewDef[];
}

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
      type="button"
      className={`nav-item ${active ? 'is-active' : ''}`}
      onClick={() => onSelect(view.id)}
      title={key ? `${view.label} (${key})` : view.label}
      aria-current={active ? 'page' : undefined}
    >
      <Glyph className="nav-icon" size={15}>
        {VIEW_GLYPHS[view.id]}
      </Glyph>
      <span className="nav-label">{view.label}</span>
      {key && <span className="nav-key">{key}</span>}
    </button>
  );
}

const viewIndex = (id: ViewId): number => VIEWS.findIndex((v) => v.id === id);

export function Sidebar() {
  const view = useUsageStore((s) => s.view);
  const setView = useUsageStore((s) => s.setView);

  // Map legacy orphaned hotkey views to their parent sidebar highlight so users
  // never feel lost without an active nav indicator.
  const activeFor = (id: ViewId) => {
    if (view === id) return true;
    if (id === 'insights' && (view === 'models' || view === 'blocks' || view === 'activity'))
      return true;
    if (id === 'projects' && view === 'sessions') return true;
    if (id === 'settings' && view === 'links') return true;
    return false;
  };

  const groups: NavGroup[] = [{ name: 'Workspace', items: CORE_VIEWS }];

  return (
    <aside className="sidebar" aria-label="Navigation">
      <nav className="nav-stack" aria-label="views">
        {groups.map((group) => (
          <div key={group.name} className="nav-group" role="group" aria-label={group.name}>
            <span className="nav-group-label">{group.name}</span>
            {group.items.map((v, i) => (
              <NavItem key={v.id} view={v} index={i} active={activeFor(v.id)} onSelect={setView} />
            ))}
          </div>
        ))}

        <div className="nav-group nav-group-secondary" role="group" aria-label="Tools">
          <span className="nav-group-label">Tools</span>
          <NavItem
            view={{ id: 'spatial', label: '3D Studio' }}
            index={viewIndex('spatial')}
            active={activeFor('spatial')}
            onSelect={setView}
          />
          <NavItem
            view={{ id: 'advisor', label: 'AI Advisor' }}
            index={viewIndex('advisor')}
            active={activeFor('advisor')}
            onSelect={setView}
          />
        </div>
      </nav>

      <div className="sidebar-foot" role="group" aria-label="System">
        <NavItem
          view={{ id: 'settings', label: 'Settings' }}
          index={viewIndex('settings')}
          active={activeFor('settings')}
          onSelect={setView}
        />
      </div>
    </aside>
  );
}
