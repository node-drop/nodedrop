import { persistWorkflow } from "./persistWorkflow";
import { useAuthStore, useWorkflowStore } from "@/stores";
import { useCallback, useMemo } from "react";
import { toast } from "sonner";

/**
 * Custom hook for workflow operations (save, import/export, validation)
 * Encapsulates workflow CRUD operations and file handling
 */
export function useWorkflowOperations() {
  // Optimize store subscriptions - only get what we need
  const workflow = useWorkflowStore((state) => state.workflow);
  const isTitleDirty = useWorkflowStore((state) => state.isTitleDirty);
  const isDirty = useWorkflowStore((state) => state.isDirty);
  const validateWorkflow = useWorkflowStore((state) => state.validateWorkflow);
  const exportWorkflow = useWorkflowStore((state) => state.exportWorkflow);
  const importWorkflow = useWorkflowStore((state) => state.importWorkflow);
  const isExporting = useWorkflowStore((state) => state.isExporting);
  const isImporting = useWorkflowStore((state) => state.isImporting);

  const { user } = useAuthStore();

  // Memoize derived values
  const canSave = useMemo(() => Boolean(workflow && user), [workflow, user]);
  const hasUnsavedChanges = useMemo(
    () => isDirty || isTitleDirty,
    [isDirty, isTitleDirty]
  );

  const saveWorkflow = useCallback(async () => {
    if (!workflow || !user) return false;
    try {
      const isNewWorkflow = workflow.id === "new" || !workflow.id;
      if (!(await persistWorkflow())) return false;
      toast.success(
        isNewWorkflow
          ? "Workflow created successfully"
          : "Workflow saved successfully"
      );
      return true;
    } catch (error: any) {
      console.error("Failed to save workflow:", error);

      // Extract error message from API response and format it
      let errorMessage = "Failed to save workflow. Please try again.";

      if (error?.message) {
        // Check if the message already starts with "Failed to save"
        if (error.message.toLowerCase().includes("failed to save")) {
          errorMessage = error.message;
        } else {
          // Prefix with "Failed to save: " and add the specific reason
          errorMessage = `Failed to save: ${error.message}`;
        }
      } else if (error instanceof Error) {
        errorMessage = `Failed to save: ${error.message}`;
      }

      // Show the error message to the user
      toast.error(errorMessage);
      return false;
    }
  }, [workflow, user]);

  // Validate workflow function
  const validateAndShowResult = useCallback(() => {
    const result = validateWorkflow();
    if (result.isValid) {
      toast.success("Workflow is valid!");
    } else {
      toast.error(`Workflow has errors: ${result.errors.join(", ")}`);
    }
    return result;
  }, [validateWorkflow]);

  // Export workflow function
  const handleExport = useCallback(async () => {
    try {
      await exportWorkflow();
      toast.success("Workflow exported successfully");
    } catch (error) {
      const errorMessage =
        error instanceof Error ? error.message : "Export failed";
      toast.error(errorMessage);
    }
  }, [exportWorkflow]);

  // Import workflow function
  const handleImport = useCallback(
    async (file: File) => {
      try {
        await importWorkflow(file);
        toast.success("Workflow imported successfully");
      } catch (error) {
        const errorMessage =
          error instanceof Error ? error.message : "Import failed";
        toast.error(errorMessage);
      }
    },
    [importWorkflow]
  );

  return {
    // Core operations
    saveWorkflow,
    validateAndShowResult,
    handleExport,
    handleImport,

    // State
    isExporting,
    isImporting,

    // Derived state (memoized)
    canSave,
    hasUnsavedChanges,
  };
}
