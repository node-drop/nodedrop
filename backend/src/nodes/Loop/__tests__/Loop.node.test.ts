import { describe, expect, it } from "bun:test";
import { LoopNode } from "../Loop.node";
import { resolvePath } from "@nodedrop/utils";

// v2 yields one batch per invocation. The engine carries state until "done".
function runner(parameters: Record<string, unknown>, input: unknown[] = []) {
  let state = {};
  const context = {
    getNodeParameter: async (name: string) => parameters[name],
    getNodeState: () => state,
    setNodeState: (next: object) => { state = next; },
    resolvePath,
  };
  return async () => {
    const [loop, done] = await LoopNode.execute!.call(
      context as ThisParameterType<NonNullable<typeof LoopNode.execute>>,
      { main: [input] } as Parameters<NonNullable<typeof LoopNode.execute>>[0]
    );
    return { loop: loop.main.map(item => item.json), done: done.main.map(item => item.json) };
  };
}

describe("Loop v2", () => {
  it("declares the two ordered branches and input controls", () => {
    expect(LoopNode.name).toBe("loop");
    expect(LoopNode.displayName).toBe("Loop");
    expect(LoopNode.group).toContain("transform");
    expect(LoopNode.version).toBe(2);
    expect(LoopNode.outputs).toEqual(["loop", "done"]);
    const props = LoopNode.properties;
    expect(props.find(p => p.name === "loopOver")?.options?.map(o => o.value).sort())
      .toEqual(["field", "items", "repeat"]);
    expect(props.map(p => p.name)).toEqual(expect.arrayContaining(["batchSize", "repeatTimes", "fieldName"]));
  });

  for (const [label, parameters, input, total] of [
    ["wrapped", { loopOver: "items" }, [{json:{n:1}}, {json:{n:2}}, {json:{n:3}}], 3],
    ["unwrapped", { loopOver: "items" }, [{n:1}, {n:2}], 2],
    ["single item", {loopOver:"items"}, [{json:{n:1}}], 1],
    ["empty", {loopOver:"items"}, [], 0],
    ["field", {loopOver:"field",fieldName:"list"}, [{json:{list:[{n:1},{n:2},{n:3}]}}], 3],
    ["nested", {loopOver:"field",fieldName:"v.list"}, [{json:{v:{list:[{n:1},{n:2}]}}}], 2],
    ["empty field", {loopOver:"field",fieldName:"list"}, [{list:[]}], 0],
    ["repeat", {loopOver:"repeat",repeatTimes:100}, [], 100],
    ["repeat ignores input", {loopOver:"repeat",repeatTimes:3}, [{n:8}], 3],
  ] as const) {
    for (const size of [1, 2, 4, 100]) {
      it(label + " with batch size " + size, async () => {
        const next = runner({...parameters,batchSize:size}, [...input]);
        for (let offset = 0; offset < total; offset += size) {
          const {loop,done} = await next();
          expect(done).toEqual([]);
          expect(loop).toHaveLength(Math.min(size, total - offset));
          loop.forEach((item, index) => {
            const i = index + offset;
            expect(item).toMatchObject({
              ...(parameters.loopOver === "repeat" ? {iteration:i+1,index:i,total} : {n:i+1}),
              $iteration:i+1, $index:i, $total:total, $isFirst:i===0, $isLast:i===total-1,
              $batchIndex:index, $batchSize:loop.length,
            });
          });
        }
        expect(await next()).toEqual({loop:[],done:[{completed:true,totalIterations:total}]});
        if (total) expect((await next()).loop[0].$index).toBe(0);
      });
    }
  }

  it("retains nested data, null fields and primitive values", async () => {
    const data = {a:{b:[1,2]}, nullable:null};
    const next = runner({loopOver:"items",batchSize:4}, [{json:data}, 7, "hello", null]);
    const {loop} = await next();
    expect(loop[0]).toMatchObject(data);
    expect(loop.slice(1).map(item => item.value)).toEqual([7,"hello",null]);
  });

  for (const bad of [0, -1, 1.5, NaN, Infinity]) {
    it("rejects a non-progressing batch " + bad, async () => {
      await expect(runner({loopOver:"items",batchSize:bad}, [{n:1}])()).rejects.toThrow("Batch size");
    });
    it("rejects invalid repeat counts " + bad, async () => {
      await expect(runner({loopOver:"repeat",repeatTimes:bad})()).rejects.toThrow("iterations");
    });
  }
  it("bounds generated items", async () => {
    await expect(runner({loopOver:"repeat",repeatTimes:100001})()).rejects.toThrow("100,000");
  });
  it("rejects missing and malformed fields", async () => {
    await expect(runner({loopOver:"field",fieldName:""})()).rejects.toThrow("Field name");
    await expect(runner({loopOver:"field",fieldName:"a"})()).rejects.toThrow("No input");
    await expect(runner({loopOver:"field",fieldName:"a"}, [{a:2}])()).rejects.toThrow("not an array");
    await expect(runner({loopOver:"unknown"})()).rejects.toThrow("Unsupported");
  });
});
