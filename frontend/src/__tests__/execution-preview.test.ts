import { afterEach, describe, expect, it, vi } from "vitest";
import { ExecutionService } from "@/services/execution";
import { apiClient } from "@/services/api";

vi.mock("@/services/api", () => ({ apiClient: { post: vi.fn(), get: vi.fn() } }));

const service = new ExecutionService();
const request = { workflowId: "wf", nodeId: "node" };

afterEach(() => {
  vi.useRealTimers();
  vi.resetAllMocks();
});

describe("single node preview", () => {
  it.each(["completed", "failed", "cancelled"])("waits for the worker result (%s)", async status => {
    vi.useFakeTimers();
    const executionId = "accepted";
    const result = { executionId, status, hasFailures: status === "failed" };
    vi.mocked(apiClient.post).mockResolvedValue({ success: true, data: { status: "queued", executionId } });
    vi.mocked(apiClient.get)
      .mockResolvedValueOnce({ success: true, data: { status: "queued", executionId } })
      .mockResolvedValueOnce({ success: true, data: { status: "running", executionId } })
      .mockResolvedValueOnce({ success: true, data: { status: status === "completed" ? "success" :
        status === "failed" ? "error" : "cancelled", executionId, singleNodeResult: result } });
    const pending = service.executeSingleNode(request);
    await vi.advanceTimersByTimeAsync(1500);
    expect(await pending).toEqual(result);
    expect(apiClient.get).toHaveBeenCalledTimes(3);
    expect(apiClient.post).toHaveBeenCalledTimes(1);
  });

  it("rejects a missing acceptance ID before polling", async () => {
    vi.mocked(apiClient.post).mockResolvedValue({ success: true, data: { status: "queued" } });
    await expect(service.executeSingleNode(request)).rejects.toThrow();
    expect(apiClient.get).not.toHaveBeenCalled();
  });

  it("recognizes terminal database status on reconnect", async () => {
    vi.mocked(apiClient.get).mockResolvedValue({ success: true, data: { status: "SUCCESS", executionId: "saved" } });
    expect((await service.pollExecutionProgress("saved")).status).toBe("success");
    expect(apiClient.get).toHaveBeenCalledTimes(1);
  });
});
