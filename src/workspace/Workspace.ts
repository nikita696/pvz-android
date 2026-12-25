import { createContext, useContext } from 'react';
import type { Payroll } from '../domain/calculations';
import type { AppState, Employee, SalaryPayment } from '../domain/types';
import type { Mutate } from './useWorkspace';

export interface Workspace {
  state: AppState;
  payroll: Payroll;
  active: Employee[];
  today: string;
  date: string;
  selectDate: (date: string) => void;
  mutate: Mutate;
  remove: (item: Employee | SalaryPayment) => Promise<boolean>;
  busy: boolean;
  error: string;
  clearError: () => void;
  needsRefresh: boolean;
}

export const WorkspaceContext = createContext<Workspace | null>(null);

export function useWorkspaceData() {
  const workspace = useContext(WorkspaceContext);
  if (!workspace) throw new Error('Workspace not connected');
  return workspace;
}
