import type { Bpmn } from "./index.js";

// bpmn-moddle omits empty collections and can leave XML references unresolved.
// Keep those cases explicit at the lookup boundary, including for older models.
export function getFlowElements(process: Partial<Bpmn.IProcess>): Bpmn.IFlowElement[] {
  return process.flowElements ?? [];
}

export function findTask(process: Bpmn.IProcess, taskId: string): Bpmn.IFlowNode | undefined {
  return getFlowElements(process).find(
    (element) =>
      element.id === taskId &&
      (element.$type === "bpmn:StartEvent" ||
        element.$type === "bpmn:EndEvent" ||
        element.$type === "bpmn:UserTask" ||
        element.$type === "bpmn:SendTask" ||
        element.$type === "bpmn:ServiceTask" ||
        element.$type === "bpmn:ScriptTask"),
  );
}

export function getFlowTarget(flow: Partial<Bpmn.ISequenceFlow> | undefined): Bpmn.IFlowNode | undefined {
  return flow?.targetRef;
}

export function getLaneSetsForProcess(process: Bpmn.IProcess): Bpmn.ILane[][] {
  return process.laneSets?.map((set: Partial<Bpmn.ILaneSet>) => set.lanes ?? []) ?? [];
}

export function getLanesForProcess(process: Bpmn.IProcess): Bpmn.ILane[] {
  return getLaneSetsForProcess(process).flat();
}

// Gateways build a role map by name. Expose a name only from its last lane set
// so that the order of role owners cannot make an earlier set win.
export function getLanesInLookupOrder(sets: Bpmn.ILane[][]): Bpmn.ILane[] {
  if (sets.length < 2) return sets.flat();

  const lastSetByName = new Map<string, Bpmn.ILane[]>();
  for (const lanes of sets) {
    for (const lane of lanes) {
      if (lane.name) lastSetByName.set(lane.name, lanes);
    }
  }

  const result: Bpmn.ILane[] = [];
  for (const lanes of sets) {
    for (const lane of lanes) {
      if (!lane.name || lastSetByName.get(lane.name) === lanes) result.push(lane);
    }
  }
  return result;
}

export function getLaneNodes(lane: Partial<Bpmn.ILane>): Bpmn.IFlowNode[] {
  return lane.flowNodeRef ?? [];
}
