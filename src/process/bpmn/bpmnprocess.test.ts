/* eslint-disable @typescript-eslint/no-unnecessary-type-assertion */
/* oxlint-disable typescript/no-non-null-assertion */
import { BpmnModdle } from "bpmn-moddle";
import { assert, expect } from "chai";
import { Bpmn } from "modeler/bpmn/bpmn";
import { isId } from "../../tools/guid.js";
import { BpmnProcess } from "./bpmnprocess.js";
import { getProcessRoles } from "../processrights.js";
import { ILoadTemplateReply } from "../legacyapi.js";
import { createBpmnTemplate, bpmnModdleInstance } from "./bpmnmoddlehelper.js";
import { IRowDetails } from "../phclient.js";
import { getLastArrayEntry } from "../../tools/array.js";
import fs from "fs/promises";
import { IFieldConfigSchema } from "../../data/datainterfaces.js";
import { IDateRangeFieldConfigSchema } from "../../data/fields/daterange.js";
import { IFieldDefinition } from "../../data/ifielddefinition.js";

let TestRowDetails: IRowDetails[] = [];

function addTask(rowDetails: IRowDetails[], rowNumber: number, bpmnProcess: BpmnProcess): void {
  rowDetails.splice(rowNumber + 1, 0, {
    rowNumber: rowNumber + 1,
    selectedRole: rowDetails[rowNumber].selectedRole,
    task: "",
    taskId: "",
    laneId: rowDetails[rowNumber].laneId,
    taskType: "bpmn:UserTask",
    jumpsTo: rowDetails[rowNumber].jumpsTo,
  });

  bpmnProcess.addTaskBetween(rowDetails, rowNumber + 1);

  rowDetails[rowNumber].jumpsTo = [rowDetails[rowNumber + 1].taskId];

  // Update higher rownumbers
  let counter: number = rowNumber + 1;
  while (counter < rowDetails.length) {
    rowDetails[counter].rowNumber = counter;
    counter++;
  }
}

async function createTestBpmnProcess(): Promise<BpmnProcess> {
  const bpmnProcess: BpmnProcess = new BpmnProcess();
  const reply: ILoadTemplateReply = await createBpmnTemplate("de-DE");

  bpmnProcess.setBpmnDefinitions(reply.bpmnXml);

  const sortedTasks = bpmnProcess.getSortedTasks(bpmnProcess.processId());
  assert.isTrue(sortedTasks.length === 2, "wrong template process 1");
  const start = bpmnProcess.getStartEvents(bpmnProcess.processId());
  assert.isTrue(start.length === 1, "wrong template process 2");
  let rowDetails: IRowDetails[] = [];

  const startElem = getLastArrayEntry(start)!;
  const testLane = bpmnProcess.getLaneOfFlowNode(startElem.id);

  rowDetails.push({
    rowNumber: 0,
    selectedRole: testLane!.id,
    task: startElem.name!,
    taskId: startElem.id,
    laneId: testLane!.id,
    taskType: startElem.$type,
    jumpsTo: startElem.outgoing!.map((out) => out.targetRef.id),
  });

  let counter = 1;
  rowDetails = rowDetails.concat(
    sortedTasks.map((r): IRowDetails => {
      const testLane = bpmnProcess.getLaneOfFlowNode(r.id);
      const row = {
        rowNumber: counter,
        selectedRole: testLane!.id,
        task: r.name,
        taskId: r.id,
        laneId: testLane!.id,
        taskType: r.$type,
        jumpsTo: r.outgoing!.map((out) => out.targetRef.id),
      } as IRowDetails;
      counter++;
      return row;
    }),
  );

  assert.isTrue(rowDetails.length === 3, "wrong template 3");
  TestRowDetails = rowDetails;

  return bpmnProcess;
}

describe("sdk", function () {
  describe("process", function () {
    describe("bpmnprocess", function () {
      let freigabe2Xml: string;

      before(async function () {
        freigabe2Xml = await fs.readFile("./src/test/testfiles/freigabe2.bpmn", "utf-8");
      });

      describe("incomplete BPMN models", () => {
        async function loadProcess(content: string, diagram = "") {
          const model = new BpmnProcess();
          await model.loadXml(`<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:di="http://www.omg.org/spec/BPMN/20100524/DI" targetNamespace="test">
            <process id="Process">${content}</process>${diagram}
          </definitions>`);
          return model;
        }

        it("retains lane assignments across multiple lane sets, including empty sets and lanes", async () => {
          const model = await loadProcess(`
            <laneSet id="First"><lane id="One"><flowNodeRef>Start</flowNodeRef></lane></laneSet>
            <laneSet id="EmptySet"/>
            <laneSet id="Second"><lane id="Empty"/><lane id="Two"><flowNodeRef>Task</flowNodeRef></lane></laneSet>
            <startEvent id="Start"/><userTask id="Task"/>`);
          expect(model.getLanes(false).map((lane) => lane.id)).to.deep.equal(["One", "Empty", "Two"]);
          expect(model.getLanes(true).map((lane) => lane.id)).to.deep.equal(["One", "Two"]);
          expect(model.getLane("One")?.flowNodeRef[0].id).to.equal("Start");
          expect(model.getLaneOfFlowNode("Task")?.id).to.equal("Two");
          expect(model.getLaneOfFlowNode("Missing")).to.equal(undefined);
          expect(model.getProcessLane("Process", "Two")?.id).to.equal("Two");
          expect(model.getTaskToLaneMap()).to.deep.equal([{ taskId: "Task", laneId: "Two" }]);
          model.removeTaskObjectFromLanes("Process", model.getExistingTask("Process", "Task"));
          expect(model.getTaskToLaneMap()).to.deep.equal([]);
          expect(model.getLanes(false)).to.have.lengthOf(3);
        });

        it("does not grant start permissions from an earlier lane set when the last one has no matching start", async () => {
          const model = await loadProcess(`
            <laneSet id="First"><lane id="Purchasing"><flowNodeRef>Start</flowNodeRef><flowNodeRef>Review</flowNodeRef></lane></laneSet>
            <laneSet id="Last"><lane id="Management"><flowNodeRef>Approve</flowNodeRef></lane></laneSet>
            <startEvent id="Start"/><userTask id="Review"/><userTask id="Approve"/>`);

          const roles = getProcessRoles({ Purchasing: { potentialRoleOwners: [{ memberId: "alice" }], isStartingRole: true } }, model, "bob");
          expect(roles.Purchasing.isStartingRole).to.equal(undefined);
          expect(model.getStartButtonMap()).to.deep.equal({});
          expect(model.getStartLaneIds()).to.deep.equal([]);
          expect(model.getLaneOfFlowNode("Start")).to.equal(undefined);
          expect(model.getLaneOfFlowNode("Review")?.id).to.equal("Purchasing");
        });

        it("ignores an empty trailing lane set when resolving the start role", async () => {
          const model = await loadProcess(`
            <laneSet id="First"><lane id="Owner"><flowNodeRef>Start</flowNodeRef></lane></laneSet>
            <laneSet id="Empty"/><startEvent id="Start"/>`);
          expect(model.getStartButtonMap().Start.laneId).to.equal("Owner");
          expect(getProcessRoles(undefined, model, "owner").Owner.isStartingRole).to.equal(true);
        });

        it("exposes only the winning lane for a gateway role name while keeping ID and task lookups intact", async () => {
          const model = await loadProcess(`
            <laneSet id="First"><lane id="Old" name="Owner"><flowNodeRef>Task</flowNodeRef></lane><lane id="Reader" name="Reviewer"/></laneSet>
            <laneSet id="Last"><lane id="Current" name="Owner"><flowNodeRef>Start</flowNodeRef></lane></laneSet>
            <startEvent id="Start"/><userTask id="Task"/>`);
          const lanes = model.getLanes(false);
          expect(lanes.map((lane) => lane.id)).to.deep.equal(["Reader", "Current"]);
          expect(model.getLane("Old")?.name).to.equal("Owner");
          expect(model.getLaneOfFlowNode("Task")?.id).to.equal("Old");
          expect(model.getTaskToLaneMap()).to.deep.equal([{ taskId: "Task", laneId: "Old" }]);
          const roles = getProcessRoles(undefined, model, "owner");
          expect(roles.Current.isStartingRole).to.equal(true);
          expect(roles).not.to.have.property("Old");
        });

        it("keeps the original start role when lane sets reference the same start event", async () => {
          const model = await loadProcess(`
            <laneSet id="First"><lane id="Purchasing"><flowNodeRef>Start</flowNodeRef></lane></laneSet>
            <laneSet id="Second">
              <lane id="Management"><flowNodeRef>Start</flowNodeRef></lane>
              <lane id="Other"><flowNodeRef>Start</flowNodeRef></lane>
            </laneSet>
            <startEvent id="Start"/>`);

          expect(model.getStartButtonMap().Start.laneId).to.equal("Management");
          expect(model.getStartLaneIds()).to.deep.equal(["Management"]);
          const roles = getProcessRoles(undefined, model, "owner");
          expect(roles.Management.isStartingRole).to.equal(true);
          expect(roles.Purchasing.isStartingRole).to.equal(undefined);
          expect(roles.Other.isStartingRole).to.equal(undefined);
        });

        it("keeps the original task assignment and includes tasks unique to later lane sets", async () => {
          const model = await loadProcess(`
            <laneSet id="First"><lane id="One"><flowNodeRef>Shared</flowNodeRef></lane></laneSet>
            <laneSet id="Second"><lane id="Two"><flowNodeRef>Shared</flowNodeRef><flowNodeRef>Additional</flowNodeRef></lane></laneSet>
            <userTask id="Shared"/><sendTask id="Additional"/>`);

          expect(model.getTaskToLaneMap()).to.deep.equal([
            { taskId: "Shared", laneId: "One" },
            { taskId: "Additional", laneId: "Two" },
          ]);
          expect(model.getLaneOfFlowNode("Shared")?.id).to.equal("Two");
        });

        it("creates and reuses a lane set on a process without lanes or diagram", async () => {
          const model = await loadProcess("");
          expect(model.getSequenceFlowElements()).to.deep.equal([]);
          model.addLane("Process", "One", "First");
          model.addLane("Process", "Two", "Second");
          expect(model.getProcess("Process").laneSets).to.have.lengthOf(1);
          const reloaded = new BpmnProcess();
          await reloaded.loadXml(await model.toXmlString());
          expect(reloaded.getLanes(false).map((lane) => lane.name)).to.deep.equal(["First", "Second"]);
        });

        it("uses an existing empty lane set", async () => {
          const model = await loadProcess('<laneSet id="Set"/>');
          model.addLane("Process", "Lane", "Role");
          expect(model.getProcess("Process").laneSets?.map((set) => set.id)).to.deep.equal(["Set"]);
          expect(model.getLane("Lane")?.name).to.equal("Role");
        });

        it("skips unresolved gateway targets and keeps valid decisions and sequence names", async () => {
          const model = await loadProcess(`
            <startEvent id="Start"><outgoing>Initial</outgoing></startEvent>
            <exclusiveGateway id="Gate"/><exclusiveGateway id="Next"/><userTask id="Task" name="Approve"/>
            <sequenceFlow id="Initial" sourceRef="Start" targetRef="Gate" name="Review"/>
            <sequenceFlow id="Broken" sourceRef="Gate" targetRef="Missing"/>
            <sequenceFlow id="Valid" sourceRef="Gate" targetRef="Task"/>
            <sequenceFlow id="Branch" sourceRef="Gate" targetRef="Next"/>
            <sequenceFlow id="Unresolved" sourceRef="Next" targetRef="Missing"/>
            <sequenceFlow id="NoSource" sourceRef="Unknown" targetRef="Task"/>`);
          const gateway = model.getAllExclusiveGateways()[0] as Bpmn.IExclusiveGateway;
          expect(model.getDecisionTasksAfterGateway(gateway, "de-DE").map((task) => task.bpmnTaskId)).to.deep.equal(["Task", "Next"]);
          expect(model.getNextActivities("Gate").map((activity) => activity.id)).to.deep.equal(["Task", "Next"]);
          expect(model.getNextActivities("Start")).to.have.lengthOf(1);
          expect(model.getPreviousSequenceFlowName("Task", "Start")).to.equal("Review");
          expect(model.getPreviousSequenceFlowName("Missing", "Gate")).to.equal(undefined);
          expect(model.getSortedTasks("Process").map((task) => task.id)).to.deep.equal(["Task"]);
        });

        it("visits branches in order, skips cycles and appends disconnected tasks last", async () => {
          const model = await loadProcess(`
            <startEvent id="Start"/>
            <userTask id="Disconnected"/><userTask id="A"/><userTask id="B"/><userTask id="C"/>
            <sequenceFlow id="First" sourceRef="Start" targetRef="A"/>
            <sequenceFlow id="Second" sourceRef="Start" targetRef="B"/>
            <sequenceFlow id="Next" sourceRef="A" targetRef="C"/>
            <sequenceFlow id="Back" sourceRef="C" targetRef="A"/>`);
          expect(model.getSortedTasks("Process").map((task) => task.id)).to.deep.equal(["A", "B", "C", "Disconnected"]);
        });

        it("ignores shapes with unresolved references when looking up and exporting lanes", async () => {
          const model = await loadProcess(
            '<laneSet id="Set"><lane id="Lane"/></laneSet><startEvent id="Start"/>',
            `<di:BPMNDiagram id="Diagram"><di:BPMNPlane id="Plane" bpmnElement="Process">
              <di:BPMNShape id="Broken" bpmnElement="Missing"/><di:BPMNShape id="Shape" bpmnElement="Lane"/>
            </di:BPMNPlane></di:BPMNDiagram>`,
          );
          expect(model.getProcessDiagram().getShapeFromDiagram("Lane")?.id).to.equal("Shape");
          expect(await model.toXmlString()).to.include('id="Lane"');
        });
      });

      describe("getRoxFileFields", function () {
        it("returns start and process file fields once without changing the model on repeated reads", async function () {
          const model = new BpmnProcess();
          await model.loadXml(`<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL" targetNamespace="test">
            <process id="Process_1"><startEvent id="Start_1" /></process>
          </definitions>`);
          const process = model.getProcess("Process_1");
          const start = model.getStartEvents(process.id)[0];
          const originalElements = [...process.flowElements];
          const fileField = (name: string) => ({ name, type: "ProcessHubRoxFile", isRequired: false, config: {} });
          BpmnProcess.addOrUpdateExtension(
            start,
            "processhub-userform",
            [fileField("Start file"), { name: "Text", type: "ProcessHubTextInput", isRequired: false, config: {} }],
            "List",
          );
          BpmnProcess.addOrUpdateExtension(process, "processhub-userform", [fileField("Process file")], "List");

          const first = model.getRoxFileFields();
          const second = model.getRoxFileFields();
          expect(first.map(({ bpmnTaskId, isStartEvent, fieldDefinition }) => [bpmnTaskId, isStartEvent, fieldDefinition.name])).to.deep.equal([
            ["Start_1", true, "Start file"],
            ["Process_1", false, "Process file"],
          ]);
          expect(second).to.deep.equal(first);
          expect(process.flowElements).to.deep.equal(originalElements);
        });
      });

      describe("getNextActivities", function () {
        let bpmnProcess: BpmnProcess;

        before(async function () {
          const xml = await fs.readFile("./src/test/testfiles/getNextActivities.bpmn", "utf-8");
          bpmnProcess = new BpmnProcess();
          await bpmnProcess.loadXml(xml);
        });

        it("should not return undefined values", function () {
          const flowElements = bpmnProcess.getProcess(bpmnProcess.processId()).flowElements;
          for (const flowElement of flowElements) {
            const nextActivities = bpmnProcess.getNextActivities(flowElement.id);
            nextActivities.forEach((nextActivity) => expect(nextActivity).not.to.equal(undefined));
          }
        });
      });

      describe("getDecisionTasksForTask", function () {
        it("returns the possible decision tasks", async function () {
          const bpmnProcess: BpmnProcess = new BpmnProcess();
          await bpmnProcess.loadXml(freigabe2Xml);
          const decisionTasks = bpmnProcess.getDecisionTasksForTask("ExclusiveGateway_7C5D3E25718AB6BB", "de-DE");
          const expectedBpmnTaskIds = ["SubProcess_51C13A1CF5228786", "ExclusiveGateway_4E9D96C025622364"];
          for (const expectedBpmnTaskId of expectedBpmnTaskIds) {
            const decisionTask = decisionTasks.find((d) => d.bpmnTaskId === expectedBpmnTaskId);
            expect(decisionTask).not.to.equal(undefined);
            expect(decisionTask!.name).not.to.eq(null);
            expect(decisionTask!.name.length).to.be.greaterThan(0);
          }
        });
      });

      describe("getPreviousSequenceFlowName", function () {
        it("returns the name of the sequence flow that reaches the target element", async function () {
          const bpmnProcess: BpmnProcess = new BpmnProcess();
          await bpmnProcess.loadXml(freigabe2Xml);
          let name = bpmnProcess.getPreviousSequenceFlowName("ExclusiveGateway_2B69BC9F8A518A72", "ExclusiveGateway_7C5D3E25718AB6BB");
          assert.equal(name, "nein");
          name = bpmnProcess.getPreviousSequenceFlowName("SubProcess_51C13A1CF5228786", "ExclusiveGateway_7C5D3E25718AB6BB");
          assert.equal(name, "Ja");
        });
      });

      describe("toXmlString", function () {
        it("loads and exports a bpmn file with an empty lane", async function () {
          const processXml: string = await fs.readFile("./src/test/testfiles/emptylane.bpmn", "utf-8");
          const bpmnProcess: BpmnProcess = new BpmnProcess();
          await bpmnProcess.loadXml(processXml);
          const exportedXmlString = await bpmnProcess.toXmlString();

          // Load exported xml with moddle
          const moddle: BpmnModdle = new BpmnModdle();
          const fromXmlRes = await moddle.fromXML(exportedXmlString);
          const definitions = (fromXmlRes as BpmnModdle.IParseResult).rootElement as Bpmn.IDefinitions;

          // Check if empty lane is still there
          const process: Bpmn.IProcess = definitions.rootElements.find((e) => e.$type === "bpmn:Process") as Bpmn.IProcess;
          const [laneSet] = process.laneSets!;
          expect(laneSet.lanes).not.to.equal(undefined);
          expect(laneSet.lanes.length).to.equal(1);
        });
      });

      describe("getBpmnId", function () {
        it("soll nur eine ID zurückgeben", function () {
          const id: string = BpmnProcess.getBpmnId();
          assert(isId(id));
        });

        it("soll eine ID mit einem Prefix zurückgeben", function () {
          const id: string = BpmnProcess.getBpmnId("bpmn:UserTask");
          assert(id.length > 16);
        });
      });

      describe("BpmnProcessClass", function () {
        it("instanziiert BpmnProcess Objekt und ruft loadFromTemplate auf", async function () {
          const process: BpmnProcess = new BpmnProcess();
          await process.loadFromTemplate("de-DE");
        });

        it("erstellt mit dem BpmnModdleHelper ein Template", async function () {
          const bpmnProcess = await createTestBpmnProcess();

          assert(bpmnProcess.processId() !== "");
          assert.exists(bpmnProcess.processId());
          assert(bpmnProcess.definitionId() !== "");
          assert.exists(bpmnProcess.definitionId());
          assert.exists(bpmnProcess);
        });

        it("soll alle Prozesse aus dem BPMN Prozess zurückgeben", async function () {
          const bpmnProcess = await createTestBpmnProcess();

          const processes = bpmnProcess.getProcesses();
          assert(processes.length > 0);
          assert(processes.length === 1);
        });

        it("soll id von BPMN zurückgeben", async function () {
          const bpmnProcess = await createTestBpmnProcess();
          assert(bpmnProcess.processId() !== "");
          assert.exists(bpmnProcess.processId());
          assert(bpmnProcess.definitionId() !== "");
          assert.exists(bpmnProcess.definitionId());
          assert(bpmnProcess.processId().includes("_"));
          assert(bpmnProcess.definitionId().includes("_"));
        });

        it("soll ausgewählten Prozesse aus dem BPMN Prozess zurückgeben", async function () {
          const bpmnProcess = await createTestBpmnProcess();

          const processes = bpmnProcess.getProcesses();
          assert(processes.length > 0);
          assert(processes.length === 1);

          const process: Bpmn.IProcess = bpmnProcess.getProcess(processes[0].id);

          assert.exists(process.id);
          assert(process.id === processes[0].id);
        });

        it("soll Start oder EndEvent von ausgewähltem Prozess zurückgeben", async function () {
          const bpmnProcess = await createTestBpmnProcess();

          const processes = bpmnProcess.getProcesses();
          assert(processes.length > 0);
          assert(processes.length === 1);

          const process: Bpmn.IProcess = bpmnProcess.getProcess(processes[0].id);

          assert.exists(process.id);
          assert(process.id === processes[0].id);

          // Wie test zuvor bis hier her

          const startEvents: Bpmn.IStartEvent[] = bpmnProcess.getStartEvents(process.id);
          assert(startEvents[0].outgoing![0].targetRef.$type === "bpmn:UserTask");
          assert(startEvents[0].outgoing![0].sourceRef.$type === "bpmn:StartEvent");

          const endEvent: Bpmn.IEndEvent = bpmnProcess.getEndEvents(process.id)[0];
          assert(endEvent.incoming![0].sourceRef.$type === "bpmn:UserTask");
          assert(endEvent.incoming![0].targetRef.$type === "bpmn:EndEvent");
        });

        it("soll Lane anlegen", async function () {
          const bpmnProcess = await createTestBpmnProcess();
          const processes = bpmnProcess.getProcesses();
          const process: Bpmn.IProcess = bpmnProcess.getProcess(processes[0].id);

          const testId: string = BpmnProcess.getBpmnId("bpmn:Lane");
          const testLaneId: string = bpmnProcess.addLane(process.id, testId, "Test Lane");

          const lanes: Bpmn.ILane[] = bpmnProcess.getLanes(false);

          assert(lanes.length === 3);
          assert(lanes[lanes.length - 1].id === testLaneId);
        });

        it("soll Task aus Lane entfernen", async function () {
          const bpmnProcess = await createTestBpmnProcess();
          const processes = bpmnProcess.getProcesses();
          const process: Bpmn.IProcess = bpmnProcess.getProcess(processes[0].id);

          const rowDetails: IRowDetails[] = JSON.parse(JSON.stringify(TestRowDetails));

          // Wie test zuvor bis hier her
          const testLane = bpmnProcess.getProcessLane(process.id, rowDetails[1].laneId);

          assert(testLane!.flowNodeRef.length === 2);

          const testTaskName = "Test Aufgabe";

          addTask(rowDetails, 1, bpmnProcess);
          assert.isTrue(rowDetails[2].taskId.startsWith("UserTask_"));
          bpmnProcess.changeTaskName(rowDetails[2].taskId, testTaskName);
          assert.isTrue(bpmnProcess.getExistingTask(bpmnProcess.processId(), rowDetails[2].taskId).name === testTaskName);
          const testTaskId: string = rowDetails[2].taskId;

          // +2 hier wegen dem Start und End Event!!!!

          expect(testLane!.flowNodeRef.length).to.equal(3);

          const testTaskObject: Bpmn.IUserTask = bpmnProcess.getExistingTask(process.id, testTaskId) as Bpmn.IUserTask;

          bpmnProcess.removeTaskObjectFromLanes(process.id, testTaskObject);

          expect(testLane!.flowNodeRef).to.have.lengthOf(2);
          bpmnProcess.removeTaskObjectFromLanes(process.id, bpmnProcess.getStartEvents(process.id)[0]);
          expect(testLane!.flowNodeRef.length).to.equal(1);
        });

        describe("Extension Values", function () {
          let bpmnProcess: BpmnProcess;
          let testTaskObject: Bpmn.IUserTask;

          before(async () => {
            bpmnProcess = await createTestBpmnProcess();

            const processes = bpmnProcess.getProcesses();
            const process: Bpmn.IProcess = bpmnProcess.getProcess(processes[0].id);

            // Wie test zuvor bis hier her
            const testLaneName = "Test Lane";

            const testId: string = BpmnProcess.getBpmnId("bpmn:Lane");
            bpmnProcess.addLane(process.id, testId, testLaneName);
            const rowDetails: IRowDetails[] = JSON.parse(JSON.stringify(TestRowDetails));

            const testTaskId: string = rowDetails[1].taskId;

            testTaskObject = bpmnProcess.getExistingTask(process.id, testTaskId) as Bpmn.IUserTask;
            assert(testTaskObject.name === rowDetails[1].task);
            assert(testTaskObject.id === testTaskId);
            assert.strictEqual(testTaskObject.$type, "bpmn:UserTask");
          });

          it("soll Text einfügen und lesen - Description", function () {
            const testValue = "tritra test 123!";
            BpmnProcess.addOrUpdateExtension(testTaskObject, "description", testValue, "Text");

            const extensionValues = BpmnProcess.getExtensionValues(testTaskObject);

            assert(extensionValues.description === testValue, extensionValues.description! + " == " + testValue);
          });

          it("soll Text einfügen und lesen - SequenzFlowExpression", function () {
            const testValue = "((field['Feld_1'] == 1) && (role['Bearbeiter'] == 'Administrator, Admin'))";
            const expectedValue = "((field['Feld_1'] == 1) && (role['Bearbeiter'] == 'Administrator, Admin'))";
            BpmnProcess.addOrUpdateExtension(testTaskObject, "sequenceflow-expression", testValue, "Text");

            const extensionValues = BpmnProcess.getExtensionValues(testTaskObject);

            expect(extensionValues.sequenceFlowExpression).to.be.equal(expectedValue, extensionValues.sequenceFlowExpression! + " == " + expectedValue);
          });

          it("soll Boolean einfügen und lesen", function () {
            const testValue = true;
            BpmnProcess.addOrUpdateExtension(testTaskObject, "isBuilder-expression", testValue, "Boolean");

            const extensionValues = BpmnProcess.getExtensionValues(testTaskObject);

            assert(extensionValues.isBuilderExpression === testValue, String(extensionValues.isBuilderExpression) + " == " + String(testValue));
          });

          it("soll List einfügen und lesen", function () {
            const testValue: string[] = ["Receiver1", "Receiver2"];
            BpmnProcess.addOrUpdateExtension(testTaskObject, "send-task-receiver", testValue, "List");

            const extensionValues = BpmnProcess.getExtensionValues(testTaskObject);

            expect(extensionValues.sendTaskReceiver).to.eql(testValue, String(extensionValues.sendTaskReceiver) + " == " + String(testValue));
          });

          it("soll alte Syntax korrekt aus XML laden und austauschen", function () {
            const testValue = "(({{ field.Feld_1 }} == 1) && ({{ role.Bearbeiter }} == 'Administrator, Admin')) || role['Pruefer'].displayName && role['Ersteller'].firstname";
            const sollValue = "((field['Feld_1'] == 1) && (role['Bearbeiter'] == 'Administrator, Admin')) || role['Pruefer'].displayName && role['Ersteller'].firstname";
            BpmnProcess.addOrUpdateExtension(testTaskObject, "sequenceflow-expression", testValue, "Text");

            const extensionValues = BpmnProcess.getExtensionValues(testTaskObject);

            expect(extensionValues.sequenceFlowExpression).to.be.equal(sollValue, extensionValues.sequenceFlowExpression! + " == " + sollValue);
          });
        });

        describe("convertFieldConfig", () => {
          const bpmnProcess = new BpmnProcess();

          before(async () => {
            const xml = await fs.readFile("./src/test/testfiles/alle-feldtypen.bpmn", "utf-8");
            await bpmnProcess.loadXml(xml);
          });

          function validateFieldConfigs(fieldDefinitions: IFieldDefinition[]): void {
            for (const fieldDefinition of fieldDefinitions!) {
              IFieldConfigSchema.required().validate(fieldDefinition.config);
              if (fieldDefinition.type === "ProcessHubDateRange") {
                IDateRangeFieldConfigSchema.required().validate(fieldDefinition.config);
              }
            }
          }

          it("should update field config if task extension is read", () => {
            const startEvent = bpmnProcess.getExistingActivityObject("StartEvent_4A99CF678C6B929B");
            const extensions = BpmnProcess.getExtensionValues(startEvent);
            validateFieldConfigs(extensions.fieldDefinitions!);
          });

          it("should update field config if field definitions are read", () => {
            const definitions = bpmnProcess.getFieldDefinitions();
            validateFieldConfigs(definitions);
          });
        });

        describe("deleteTask", function () {
          it("soll Task löschen und Reihenfolge überprüfen", async function () {
            const bpmnProcess = await createTestBpmnProcess();
            const processes = bpmnProcess.getProcesses();
            const process: Bpmn.IProcess = bpmnProcess.getProcess(processes[0].id);

            // Wie test zuvor bis hier her
            const testLaneName = "Test Lane";
            const testId: string = BpmnProcess.getBpmnId("bpmn:Lane");
            bpmnProcess.addLane(process.id, testId, testLaneName);

            const testLaneName2 = "Test Lane2";
            const testId2: string = BpmnProcess.getBpmnId("bpmn:Lane");
            bpmnProcess.addLane(process.id, testId2, testLaneName2);

            const testTaskName1 = "Test Aufgabe A";

            const rowDetails: IRowDetails[] = JSON.parse(JSON.stringify(TestRowDetails));

            const testTaskId1: string = rowDetails[1].taskId;

            const testTaskObject1: Bpmn.IUserTask = bpmnProcess.getExistingTask(process.id, testTaskId1) as Bpmn.IUserTask;
            bpmnProcess.changeTaskName(rowDetails[1].taskId, testTaskName1);

            assert(testTaskObject1.name === testTaskName1);
            assert(testTaskObject1.id === testTaskId1);
            assert.strictEqual(testTaskObject1.$type, "bpmn:UserTask");

            const testTaskName2 = "Test Aufgabe B";
            const testTaskId2: string = rowDetails[2].taskId;

            const testTaskObject2: Bpmn.IUserTask = bpmnProcess.getExistingTask(process.id, testTaskId2) as Bpmn.IUserTask;
            bpmnProcess.changeTaskName(rowDetails[2].taskId, testTaskName2);

            assert(testTaskObject2.name === testTaskName2);
            assert(testTaskObject2.id === testTaskId2);
            assert.strictEqual(testTaskObject2.$type, "bpmn:UserTask");

            const testTaskName3 = "Test Aufgabe C";
            const testTaskId3: string = rowDetails[2].taskId;

            const testTaskObject3: Bpmn.IUserTask = bpmnProcess.getExistingTask(process.id, testTaskId3) as Bpmn.IUserTask;
            bpmnProcess.changeTaskName(rowDetails[2].taskId, testTaskName3);

            assert(testTaskObject3.name === testTaskName3, testTaskObject3.name! + " === " + testTaskName3);
            assert(testTaskObject3.id === testTaskId3, testTaskObject3.id + " === " + testTaskId3);
            assert.strictEqual(testTaskObject3.$type, "bpmn:UserTask");

            const tasks = bpmnProcess.getSortedTasks(bpmnProcess.processId());
            assert(tasks.length === 2);

            let lanes = bpmnProcess.getLanes(false);
            assert(lanes.length === 4);

            bpmnProcess.deleteTask(bpmnProcess.processId(), rowDetails, 2);

            const tasksEnd = bpmnProcess.getSortedTasks(bpmnProcess.processId());
            assert(tasksEnd.length === 1);

            lanes = bpmnProcess.getLanes(true);
            assert(lanes.length === 1);
          });
        });
      });

      describe("getSetSenderAsRoleOwner", function () {
        it("sets and gets SetSenderAsRoleOwner", function () {
          const startEvent: Bpmn.IStartEvent = bpmnModdleInstance.create("bpmn:StartEvent", {});
          BpmnProcess.setSetSenderAsRoleOwner(startEvent, false);
          expect(BpmnProcess.getSetSenderAsRoleOwner(startEvent)).to.equal(false);
          BpmnProcess.setSetSenderAsRoleOwner(startEvent, true);
          expect(BpmnProcess.getSetSenderAsRoleOwner(startEvent)).to.equal(true);
        });
      });

      describe("getFollowingSequenceFlowName", function () {
        it("soll Following Sequence Flow Name zurückgeben", async function () {
          const bpmnProcess = await createTestBpmnProcess();
          const processes = bpmnProcess.getProcesses();
          const process: Bpmn.IProcess = bpmnProcess.getProcess(processes[0].id);

          const testLaneName = "Test Lane";
          const testId: string = BpmnProcess.getBpmnId("bpmn:Lane");
          bpmnProcess.addLane(process.id, testId, testLaneName);

          const rowDetails: IRowDetails[] = JSON.parse(JSON.stringify(TestRowDetails));

          const testTaskId1: string = rowDetails[1].taskId;

          const taskObj = bpmnProcess.getExistingTask(bpmnProcess.processId(), testTaskId1);
          assert.isTrue(taskObj.outgoing!.length === 1, "wrong outgoing");

          const checkName = "Test Sequence Name 123";
          taskObj.outgoing![taskObj.outgoing!.length - 1].name = checkName;

          assert.equal(bpmnProcess.getFollowingSequenceFlowName(testTaskId1), checkName, "Sequence Flow Name wrong");
        });

        it("soll Null zurückgeben", async function () {
          const bpmnProcess = await createTestBpmnProcess();
          const processes = bpmnProcess.getProcesses();
          const process: Bpmn.IProcess = bpmnProcess.getProcess(processes[0].id);

          const testLaneName = "Test Lane";
          const testId: string = BpmnProcess.getBpmnId("bpmn:Lane");
          bpmnProcess.addLane(process.id, testId, testLaneName);

          const rowDetails: IRowDetails[] = JSON.parse(JSON.stringify(TestRowDetails));

          const testTaskId1: string = rowDetails[1].taskId;

          assert.equal(bpmnProcess.getFollowingSequenceFlowName(testTaskId1), null, "Sequence Flow Name wrong");
        });

        it("soll Null zurückgeben too much outgoings", async function () {
          const bpmnProcess = await createTestBpmnProcess();
          const processes = bpmnProcess.getProcesses();
          const process: Bpmn.IProcess = bpmnProcess.getProcess(processes[0].id);

          const testLaneName = "Test Lane";
          const testId: string = BpmnProcess.getBpmnId("bpmn:Lane");
          bpmnProcess.addLane(process.id, testId, testLaneName);

          const rowDetails: IRowDetails[] = JSON.parse(JSON.stringify(TestRowDetails));

          const testTaskId1: string = rowDetails[1].taskId;

          const testTaskId2: string = rowDetails[2].taskId;

          const taskObj = bpmnProcess.getExistingTask(bpmnProcess.processId(), testTaskId1);
          assert.isTrue(taskObj.outgoing!.length === 1, "wrong outgoing");

          const taskObj2 = bpmnProcess.getExistingTask(bpmnProcess.processId(), testTaskId2);
          assert.isTrue(taskObj2.outgoing!.length === 1, "wrong outgoing");

          taskObj.outgoing!.push(taskObj2.outgoing![taskObj2.outgoing!.length - 1]);
          taskObj2.outgoing![taskObj2.outgoing!.length - 1].sourceRef = taskObj;
          taskObj2.outgoing!.pop();

          const checkName = "Test Sequence Name 123";
          taskObj.outgoing![taskObj.outgoing!.length - 1].name = checkName;

          assert.equal(bpmnProcess.getFollowingSequenceFlowName(testTaskId1), null, "Sequence Flow Name wrong");
        });

        it("should check addtaskbetween method", async function () {
          const bpmnProcess = await createTestBpmnProcess();

          const sortedTasks = bpmnProcess.getSortedTasks(bpmnProcess.processId());
          assert.isTrue(sortedTasks.length === 2, "wrong template process 1");
          const start = bpmnProcess.getStartEvents(bpmnProcess.processId());
          assert.isTrue(start.length === 1, "wrong template process 2");
          let rowDetails: IRowDetails[] = [];

          const startElem = getLastArrayEntry(start)!;
          const testLane = bpmnProcess.getLaneOfFlowNode(startElem.id);

          rowDetails.push({
            rowNumber: 0,
            selectedRole: testLane!.id,
            task: startElem.name!,
            taskId: startElem.id,
            laneId: testLane!.id,
            taskType: startElem.$type,
            jumpsTo: startElem.outgoing!.map((out) => out.targetRef.id),
          });

          let counter = 1;
          rowDetails = rowDetails.concat(
            sortedTasks.map((r): IRowDetails => {
              const testLane = bpmnProcess.getLaneOfFlowNode(r.id);
              const row = {
                rowNumber: counter,
                selectedRole: testLane?.id,
                task: r.name,
                taskId: r.id,
                laneId: testLane?.id,
                taskType: r.$type,
                jumpsTo: r.outgoing?.map((out) => out.targetRef.id),
              } as IRowDetails;
              counter++;
              return row;
            }),
          );

          assert.isTrue(rowDetails.length === 3, "wrong template 3");

          const rowNumber = 1;
          const testTaskName = "Test Task Name 1337";
          rowDetails.splice(2, 0, {
            rowNumber: rowNumber + 1,
            selectedRole: rowDetails[rowNumber].selectedRole,
            task: testTaskName,
            taskId: "",
            laneId: rowDetails[rowNumber].laneId,
            taskType: "bpmn:UserTask",
            jumpsTo: rowDetails[rowNumber].jumpsTo,
          });

          bpmnProcess.addTaskBetween(rowDetails, 2);

          rowDetails[1].jumpsTo = [rowDetails[2].taskId];

          // Update higher rownumbers
          let counter2: number = 1 + 1;
          while (counter2 < rowDetails.length) {
            rowDetails[counter2].rowNumber = counter2;
            counter2++;
          }

          assert.isTrue(rowDetails.length === 4, "error in addTaskBetween method");
          assert.isTrue(rowDetails[2].task === testTaskName, "wrong testtaskname");
          assert.exists(rowDetails[2].taskId, "taskId is not set after method");

          const newLane = bpmnProcess.getLaneOfFlowNode(rowDetails[rowNumber].taskId);
          assert.isTrue(newLane?.id === rowDetails[2].laneId);
          assert.isTrue(newLane?.id === rowDetails[2 - 1].laneId);

          const taskObj = bpmnProcess.getExistingTask(bpmnProcess.processId(), rowDetails[2].taskId);
          assert.exists(taskObj);
          bpmnProcess.changeTaskName(rowDetails[2].taskId, "TEST 123 a");
          assert.isTrue(taskObj.name === "TEST 123 a", "wrong testtaskname");
        });
      });

      describe("getFieldDefinitions", function () {
        it("should return the fields in the same order as the tasks and events appear", async () => {
          const processXml: string = await fs.readFile("./src/test/testfiles/field-order.bpmn", "utf-8");
          const bpmnProcess: BpmnProcess = new BpmnProcess();
          await bpmnProcess.loadXml(processXml);

          const fieldDefinitions = bpmnProcess.getFieldDefinitions();
          expect(fieldDefinitions.length).to.equal(5);
          expect(fieldDefinitions[0].name).to.equal("Titel");
          expect(fieldDefinitions[1].name).to.equal("A");
          expect(fieldDefinitions[2].name).to.equal("B");
          expect(fieldDefinitions[3].name).to.equal("C");
          expect(fieldDefinitions[4].name).to.equal("D");
        });
      });
    });
  });
});
