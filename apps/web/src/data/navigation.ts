export type NodeKind = 'workspace' | 'project' | 'assembly' | 'part';

export interface TreeNode {
  id: string;
  kind: NodeKind;
  name: string;
  summary: string;
  detail: string;
  children?: TreeNode[];
}

/** Explicitly labelled demo content. No customer files or CAD payloads. */
export const demoTree: TreeNode = {
  id: 'ws-demo',
  kind: 'workspace',
  name: 'DEMO workspace',
  summary: 'Sample data for exploring the Vulund shell. Nothing here is processed.',
  detail:
    'This workspace is fixed demo content that ships with the shell. No files are stored, uploaded or analysed, and no real customer data is present.',
  children: [
    {
      id: 'prj-bracket',
      kind: 'project',
      name: 'DEMO · Bracket project',
      summary: 'Made-up project used to demonstrate hierarchy navigation.',
      detail:
        'A placeholder project. Upload, import and CAD processing are not implemented, so this project cannot receive drawings yet.',
      children: [
        {
          id: 'asm-mount',
          kind: 'assembly',
          name: 'DEMO · Mount assembly',
          summary: 'Illustrative assembly with one sample part.',
          detail:
            'Assemblies, mates and bill-of-materials rollups are planned. The nesting and assembly logic do not exist in this build.',
          children: [
            {
              id: 'part-plate',
              kind: 'part',
              name: 'DEMO · Mount plate',
              summary: 'Sample part row for navigation only.',
              detail:
                'STEP and DXF analysis are planned capabilities. This part has no geometry, no dimensions and no price; the 60 × 40 mm note is illustrative sample copy only.',
            },
          ],
        },
      ],
    },
  ],
};

export function flattenTree(node: TreeNode, depth = 0): Array<{node: TreeNode; depth: number}> {
  const rows = [{node, depth}];
  for (const child of node.children ?? []) rows.push(...flattenTree(child, depth + 1));
  return rows;
}

export function findNode(root: TreeNode, id: string): TreeNode | undefined {
  return flattenTree(root).find((row) => row.node.id === id)?.node;
}

/** Stable keyboard order: depth-first, exactly the visual reading order. */
export const navigationRows = flattenTree(demoTree);
