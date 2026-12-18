import { expect } from "chai";
import { IRoxFileFieldConfig, IRoxFileFieldConfigSchema } from "./fields/roxfilefield.js";
import { IRoxFileLinkValue, IRoxFileLinkValueSchema } from "./fields/roxfilelink.js";
import { ITreeViewFieldValue, TreeViewFieldValueSchema } from "./fields/treeview.js";

describe("sdk", function () {
  describe("data", function () {
    describe("datainterfaces", function () {
      describe("joi schema", function () {
        it("accepts file field configurations with a MIME type icon or a legacy icon URL", function () {
          const field = {
            conditionExpression: "",
            conditionBuilderMode: true,
            validationExpression: "",
            validationBuilderMode: true,
            roxFileId: 42,
            roxFileName: "report.pdf",
            roxWorkflowField: false,
          };
          const config: IRoxFileFieldConfig = { ...field, mimeTypeIcon: "pdf.svg" };
          const legacy = { ...field, roxFileIconUrl: "https://old.example/icons/pdf.svg" };

          expect(IRoxFileFieldConfigSchema.validate(config).error).to.equal(undefined);
          expect(IRoxFileFieldConfigSchema.validate(legacy).error).to.equal(undefined);
          expect(IRoxFileFieldConfigSchema.validate({ ...legacy, mimeTypeIcon: "pdf.svg" }).error).to.equal(undefined);
          expect(IRoxFileFieldConfigSchema.validate({ ...legacy, roxFileIconUrl: 42 }).error).to.have.property("name", "ValidationError");
          expect(IRoxFileFieldConfigSchema.validate({ ...config, conditionExpression: undefined }).error).to.have.property("name", "ValidationError");
        });

        it("accepts file links with a MIME type icon or a legacy icon URL", function () {
          const file = { roxFileId: 42, roxFileName: "report.pdf" };
          const links: IRoxFileLinkValue = [{ ...file, mimeTypeIcon: "pdf.svg" }];
          const legacy = [{ ...file, roxFileIconUrl: "https://old.example/icons/pdf.svg" }];

          expect(IRoxFileLinkValueSchema.validate(links).error).to.equal(undefined);
          expect(IRoxFileLinkValueSchema.validate(legacy).error).to.equal(undefined);
        });

        it("accepts TreeView FieldValues", function () {
          // Field with undefined value
          expect(TreeViewFieldValueSchema.required().validate(undefined).error).not.to.equal(undefined);

          const treeViewEntry: ITreeViewFieldValue = {
            entries: [
              {
                id: "123",
                name: "Test",
                checked: false,
                subItems: [],
              },
            ],
          };

          expect(TreeViewFieldValueSchema.required().validate(treeViewEntry).error).to.equal(undefined);

          // Test empty tree
          const treeViewEntryEmpty: ITreeViewFieldValue = {
            entries: [],
          };

          expect(TreeViewFieldValueSchema.required().validate(treeViewEntryEmpty).error).to.equal(undefined);

          // Test nested tree
          const treeViewEntryNested: ITreeViewFieldValue = {
            entries: [
              {
                id: "123",
                name: "Test",
                checked: false,
                subItems: [
                  {
                    id: "456",
                    name: "Test2",
                    checked: true,
                    subItems: [],
                  },
                ],
              },
            ],
          };

          expect(TreeViewFieldValueSchema.required().validate(treeViewEntryNested).error, "Error when validating nested TreeViewFieldValue").to.equal(undefined);
        });
      });
    });
  });
});
