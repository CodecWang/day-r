import type { AppSlice } from '../store';

export type SelectionSlice = {
  viewerActive: boolean;
  setViewerActive: (active: boolean) => void;
  selected: string[];
  selectionScope: string;
  explicitSelection: boolean;
  enterSelection: (scope: string) => void;
  selectPhotos: (ids: string[], scope: string) => void;
  clearSelection: () => void;
};

export const createSelectionSlice: AppSlice<SelectionSlice> = (set) => ({
  viewerActive: false,
  setViewerActive: (viewerActive) => set({ viewerActive }),
  selected: [],
  selectionScope: '',
  explicitSelection: false,
  enterSelection: (scope) => set({ selected: [], selectionScope: scope, explicitSelection: true }),
  selectPhotos: (ids, scope) => set({ selected: ids, selectionScope: scope }),
  clearSelection: () => set({ selected: [], selectionScope: '', explicitSelection: false }),
});
