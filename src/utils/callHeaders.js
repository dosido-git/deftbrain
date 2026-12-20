import { metricsOff } from './analytics';
import { partnerHeader } from '../hooks/usePartner';

// Headers for every page request that can reach a model. The server uses them
// only to label cost (backend/lib/requestClient.js): which partner the visit
// came through, whether this browser's metrics are switched off (its beacons
// are dropped, so its model calls must not read as visitor demand), and
// whether the page made the call by itself.
export function callHeaders({ background = false } = {}) {
  return {
    'Content-Type': 'application/json',
    ...partnerHeader(),
    ...(metricsOff() ? { 'X-DB-Test': '1' } : {}),
    ...(background ? { 'X-DB-Background': '1' } : {}),
  };
}
