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

export function getLanesForProcess(process: Bpmn.IProcess): Bpmn.ILane[] {
  return process.laneSets?.flatMap((set: Partial<Bpmn.ILaneSet>) => set.lanes ?? []) ?? [];
}

export function getLaneNodes(lane: Partial<Bpmn.ILane>): Bpmn.IFlowNode[] {
  return lane.flowNodeRef ?? [];
}
