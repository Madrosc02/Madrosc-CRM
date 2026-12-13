import React, { createContext, useContext } from 'react';
import type { ExecutiveLeaderboardRow } from '../../lib/analyticsHubEngine';
import type { Customer } from '../../types';

export type IntelligenceDrilldownTarget =
  | {
      kind: 'kpi';
      kpiKey: 'total' | 'pending' | 'sales' | 'outstanding';
      title: string;
      customers: Customer[];
    }
  | {
      kind: 'state';
      stateName: string;
      customers: Customer[];
    }
  | {
      kind: 'executive';
      executive: ExecutiveLeaderboardRow;
    }
  | {
      kind: 'partner';
      customer: Customer;
    };

interface AnalyticsDrilldownContextValue {
  openDrilldown: (target: IntelligenceDrilldownTarget) => void;
}

const AnalyticsDrilldownContext = createContext<AnalyticsDrilldownContextValue | null>(null);

export const AnalyticsDrilldownProvider: React.FC<{
  onOpen: (target: IntelligenceDrilldownTarget) => void;
  children: React.ReactNode;
}> = ({ onOpen, children }) => (
  <AnalyticsDrilldownContext.Provider value={{ openDrilldown: onOpen }}>
    {children}
  </AnalyticsDrilldownContext.Provider>
);

export function useAnalyticsDrilldown() {
  return useContext(AnalyticsDrilldownContext);
}
