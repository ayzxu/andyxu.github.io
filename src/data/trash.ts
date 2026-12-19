/* The Trash's contents: some of Andy's worst files. Shown as icons in the
   Trash window and listed by `ls trash` in MacTerminal. */

export type TrashItem = {
  id: string;
  label: string;
  note: string;
  kind: 'doc' | 'folder';
};

export const TRASH_ITEMS: TrashItem[] = [
  {
    id: 'node_modules',
    label: 'node_modules',
    note: 'the biggest file of all time',
    kind: 'folder',
  },
  {
    id: 'spoilers',
    label: 'spoilers.txt',
    note: 'Blocked by my extensions, my running hit list',
    kind: 'doc',
  },
  {
    id: 'ranked_loss',
    label: 'ranked.log',
    note: 'Brawl Stars losses. All of them',
    kind: 'doc',
  },
];
