import { expect, test } from 'bun:test';
import { diagnosticJSON, trace, operationalRecord } from './diagnostics';

test('redacts provider responses, workflow data and failures while retaining safe timings', () => {
  const marker = 'private-fixture';
  const record: Record<string, unknown> = {
    message: 'HTTP request', requestId: 'request', status: 502, duration: 43,
    headers: { authorization: marker }, outputData: { text: marker }, input: marker, payload: marker,
    nested: { error: new Error(marker), message: marker, body: marker, secret: marker, stack: marker },
    params: { x: marker }, result: [marker], credentialId: marker, value: marker,
    warning: 'https://service.test/' + marker, note: 'Bearer ' + marker,
  };
  record.self = record;
  const serialized = diagnosticJSON(record);
  expect(serialized).not.toContain(marker);
  expect(JSON.parse(serialized)).toMatchObject({ message: 'HTTP request', requestId: 'request', status: 502, duration: 43 });
});

test('overlapping requests retain separate identifiers and clear their context on return', async () => {
  const ids = await Promise.all(['one', 'two'].map(requestId => trace.run({ requestId }, async () => {
    await new Promise(resolve => setTimeout(resolve, 2));
    return trace.getStore()?.requestId;
  })));
  expect(ids).toEqual(['one', 'two']);
  expect(trace.getStore()).toBeUndefined();
});

test("production discards interpolated provider data, nested values and OAuth state", () => {
  const marker = "sensitive-marker";
  const record = operationalRecord({message: "Provider failed: " + marker, state: marker, availableStates:[marker],
    account: { title: marker }, anything: marker, trace: marker, event: { data: marker },
    executionId:"exec-123", duration: 123 });
  expect(JSON.stringify(record)).not.toContain(marker);
  expect(record).toMatchObject({executionId:"exec-123",duration:123});
});
