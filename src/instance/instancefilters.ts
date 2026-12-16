import { IInstanceDetails } from "./instanceinterfaces.js";
import { IUserDetails } from "../user/userinterfaces.js";

// Helper functions to filter and/or sort instances

// Status emails count one entry per matching todo, even for the same instance.
export function filterUserInstances(instances: IInstanceDetails[] | null | undefined, user?: IUserDetails): IInstanceDetails[] {
  if (!user || !instances) return [];

  const filteredInstances: IInstanceDetails[] = [];

  instances.forEach((instance) => {
    if (instance.extras.todos && !instance.isSimulation) {
      instance.extras.todos.forEach((todo) => {
        if (todo.userId === user.userId) filteredInstances.push(instance);
      });
    }
  });

  return filteredInstances;
}

// All instance for a process
export function filterInstancesForProcess(instances: IInstanceDetails[] | null | undefined, processId: string): IInstanceDetails[] {
  if (!instances) return [];

  const filteredInstances: IInstanceDetails[] = instances.filter((instance) => instance.processId === processId && !instance.isSimulation);
  return filteredInstances;
}

// All instance for workspace
export function filterInstancesForWorkspace(instances: IInstanceDetails[] | null | undefined, workspaceId: string): IInstanceDetails[] {
  if (!instances) return [];

  const filteredInstances: IInstanceDetails[] = instances.filter((instance) => instance.workspaceId === workspaceId && !instance.isSimulation);
  return filteredInstances;
}
