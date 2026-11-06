/**
 * Demo workspace tree: workspaces at the root, arbitrarily nested folders, and
 * assembly / part documents that must always live inside a folder.
 *
 * Edits (create/rename/delete) are stored in versioned localStorage. This is
 * demo navigation state only: no uploads, no persistence of CAD data, and no
 * customer content.
 */

export type DocKind = 'assembly' | 'part';

export interface FolderNode {
  id: string;
  kind: 'folder';
  name: string;
  children: WorkspaceEntry[];
}

export interface DocumentNode {
  id: string;
  kind: DocKind;
  name: string;
  /** Only assembly documents are selectable in this demo viewer. */
  partIds: string[];
}

export type WorkspaceEntry = FolderNode | DocumentNode;

export interface WorkspaceNode {
  id: string;
  kind: 'workspace';
  name: string;
  children: WorkspaceEntry[];
}

export const WORKSPACE_STORAGE_KEY = 'vulund.workspaces.v1';
export const WORKSPACE_SCHEMA_VERSION = 1;

export interface StoredWorkspaces {
  schemaVersion: typeof WORKSPACE_SCHEMA_VERSION;
  workspaces: WorkspaceNode[];
}

/** Fixed demo content; the assembly document points at the bundled mesh. */
export function defaultWorkspaces(): WorkspaceNode[] {
  return [
    {
      id: 'ws-demo',
      kind: 'workspace',
      name: 'DEMO workspace',
      children: [
        {
          id: 'folder-projects',
          kind: 'folder',
          name: 'Gearbox project',
          children: [
            {
              id: 'folder-drivetrain',
              kind: 'folder',
              name: 'Drivetrain',
              children: [
                {
                  id: 'doc-assembly',
                  kind: 'assembly',
                  name: 'Planetary gearbox',
                  partIds: [
                    'carrier-plate',
                    'ring-gear',
                    'sun-gear',
                    'planet-gear-1',
                    'planet-pin-1',
                    'planet-gear-2',
                    'planet-pin-2',
                    'planet-gear-3',
                    'planet-pin-3',
                  ],
                },
                {id: 'doc-ring-part', kind: 'part', name: 'Ring gear (part)', partIds: []},
                {id: 'doc-sun-part', kind: 'part', name: 'Sun gear (part)', partIds: []},
              ],
            },
          ],
        },
      ],
    },
  ];
}

export function isWorkspacesDocument(value: unknown): value is StoredWorkspaces {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as Partial<StoredWorkspaces>;
  if (candidate.schemaVersion !== WORKSPACE_SCHEMA_VERSION || !Array.isArray(candidate.workspaces)) return false;
  return candidate.workspaces.every(isWorkspaceNode);
}

function isWorkspaceNode(value: unknown): value is WorkspaceNode {
  if (!isRecord(value) || value.kind !== 'workspace' || typeof value.name !== 'string') return false;
  return Array.isArray(value.children) && value.children.every(isEntry);
}

function isEntry(value: unknown): value is WorkspaceEntry {
  if (!isRecord(value) || typeof value.name !== 'string') return false;
  if (value.kind === 'folder') return Array.isArray(value.children) && value.children.every(isEntry);
  if (value.kind === 'assembly' || value.kind === 'part') {
    return Array.isArray(value.partIds) && value.partIds.every((id) => typeof id === 'string');
  }
  return false;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

export function loadWorkspaces(): WorkspaceNode[] {
  try {
    const raw = window.localStorage.getItem(WORKSPACE_STORAGE_KEY);
    if (!raw) return defaultWorkspaces();
    const parsed: unknown = JSON.parse(raw);
    if (!isWorkspacesDocument(parsed)) return defaultWorkspaces();
    return parsed.workspaces;
  } catch {
    return defaultWorkspaces();
  }
}

export function saveWorkspaces(workspaces: WorkspaceNode[]): void {
  const payload: StoredWorkspaces = {schemaVersion: WORKSPACE_SCHEMA_VERSION, workspaces};
  try {
    window.localStorage.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    /* storage may be unavailable (private mode); the demo keeps working in memory */
  }
}

/** Immutable helpers used by the tree; each returns a fresh tree. */
export function mapTree(
  workspaces: WorkspaceNode[],
  transform: (entry: FolderNode, ancestors: FolderNode[]) => FolderNode,
): WorkspaceNode[] {
  const walk = (folders: WorkspaceEntry[], ancestors: FolderNode[]): WorkspaceEntry[] =>
    folders.map((entry) => {
      if (entry.kind !== 'folder') return entry;
      const mapped = transform(entry, ancestors);
      return {...mapped, children: walk(mapped.children, [...ancestors, entry])};
    });
  return workspaces.map((workspace) => ({...workspace, children: walk(workspace.children, [])}));
}

export function findFolder(workspaces: WorkspaceNode[], folderId: string): FolderNode | null {
  let found: FolderNode | null = null;
  mapTree(workspaces, (folder) => {
    if (folder.id === folderId) found = folder;
    return folder;
  });
  return found;
}

export function collectFolderIds(workspaces: WorkspaceNode[]): string[] {
  const ids: string[] = [];
  mapTree(workspaces, (folder) => {
    ids.push(folder.id);
    return folder;
  });
  return ids;
}

/** Ancestor folder ids plus the workspace id for an entry, for auto-expansion. */
export function ancestorsOf(workspaces: WorkspaceNode[], entryId: string): string[] {
  const path: string[] = [];
  const walk = (workspace: WorkspaceNode, folders: FolderNode[], entries: WorkspaceEntry[]): boolean => {
    for (const entry of entries) {
      const trail = [...folders.map((folder) => folder.id), workspace.id];
      if (entry.id === entryId) {
        path.push(...trail);
        return true;
      }
      if (entry.kind === 'folder' && walk(workspace, [...folders, entry], entry.children)) {
        return true;
      }
    }
    return false;
  };
  for (const workspace of workspaces) {
    if (workspace.id === entryId) return [workspace.id];
    if (walk(workspace, [], workspace.children)) return path;
  }
  return [];
}

/** Rows for rendering, honouring expanded folders and a filter query. */
export interface TreeRow {
  id: string;
  kind: 'workspace' | 'folder' | DocKind | 'component';
  /** For component rows: the part instance id used by the shared selection. */
  partId?: string;
  name: string;
  depth: number;
  hasChildren: boolean;
  expanded: boolean;
  parentId: string | null;
  /** Documents carry their part membership for shared selection. */
  partIds: string[];
}

export interface ComponentNode {
  id: string;
  name: string;
}

/**
 * Rows for the workspace tree. Components of an expanded assembly document are
 * appended directly beneath it so the tree shares the one selection state with
 * the viewport, BOM and inspector.
 */
export function buildRows(
  workspaces: WorkspaceNode[],
  expanded: Set<string>,
  filter = '',
  components: Record<string, ComponentNode[]> = {},
): TreeRow[] {
  const rows: TreeRow[] = [];
  const needle = filter.trim().toLowerCase();
  const matchesFilter = (name: string) => !needle || name.toLowerCase().includes(needle);

  const walk = (entries: WorkspaceEntry[], depth: number, parentId: string) => {
    for (const entry of entries) {
      const hasComponents = entry.kind === 'assembly' && (components[entry.id]?.length ?? 0) > 0;
      const hasChildren = (entry.kind === 'folder' && entry.children.length > 0) || hasComponents;
      const isExpanded = expanded.has(entry.id) || Boolean(needle);
      const row: TreeRow = {
        id: entry.id,
        kind: entry.kind,
        name: entry.name,
        depth,
        hasChildren,
        expanded: isExpanded,
        parentId,
        partIds: entry.kind === 'folder' ? [] : entry.partIds,
      };
      // A document matches on its own name OR on any of its component names,
      // so filtering by "Carrier plate" still keeps the owning assembly (and
      // its ancestors) reachable.
      const subtreeMatches =
        entry.kind === 'folder'
          ? subtreeHasMatch(entry, matchesFilter, components)
          : matchesFilter(entry.name) ||
            (entry.kind === 'assembly' && (components[entry.id] ?? []).some((part) => matchesFilter(part.name)));
      if (!subtreeMatches) continue;
      rows.push(row);
      if (entry.kind === 'folder' && isExpanded) walk(entry.children, depth + 1, entry.id);
      if (entry.kind === 'assembly' && isExpanded) {
        const parts = components[entry.id] ?? [];
        for (const component of parts) {
          if (!matchesFilter(component.name)) continue;
          rows.push({
            id: component.id,
            kind: 'component',
            name: component.name,
            depth: depth + 1,
            hasChildren: false,
            expanded: false,
            parentId: entry.id,
            partIds: [component.id],
            partId: component.id,
          });
        }
      }
    }
  };

  for (const workspace of workspaces) {
    const expandedState = expanded.has(workspace.id) || Boolean(needle);
    if (!subtreeHasMatch(workspace, matchesFilter, components)) continue;
    rows.push({
      id: workspace.id,
      kind: 'workspace',
      name: workspace.name,
      depth: 0,
      hasChildren: workspace.children.length > 0,
      expanded: expandedState,
      parentId: null,
      partIds: [],
    });
    if (expandedState) walk(workspace.children, 1, workspace.id);
  }
  return rows;
}

function subtreeHasMatch(
  node: WorkspaceNode | FolderNode,
  matchesName: (name: string) => boolean,
  components: Record<string, ComponentNode[]>,
): boolean {
  if (matchesName(node.name)) return true;
  return node.children.some((child) => {
    if (child.kind === 'folder') return subtreeHasMatch(child, matchesName, components);
    if (matchesName(child.name)) return true;
    // Assembly documents also match through their component names.
    return child.kind === 'assembly' && (components[child.id] ?? []).some((part) => matchesName(part.name));
  });
}
