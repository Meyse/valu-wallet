// App authorization reads the current content of an identity in a group of reads, and the node takes a
// block height only as text and its verbosity only as true or false.
import {GetBlockRequest, GetIdentityContentRequest} from 'verus-typescript-primitives';
import VrpcRequestBatcher from '../../vrpc/vrpcRequestBatcher';
import {compatibleGetBlockRequest} from '../../vrpc/getBlockRequest';

it('sends getidentitycontent in a group of reads', async () => {
  const send = jest.fn(async () => ({result: {identity: {}}}));
  const batcher = new VrpcRequestBatcher('https://node.example', send, 0);
  const request = new GetIdentityContentRequest('chain', 'iUser', 0, 10, false, 0, 'iKey');
  expect(batcher.supportsExplicit(request.cmd)).toBe(true);
  await expect(batcher.requestMany([request])).resolves.toEqual([{result: {identity: {}}}]);
  expect(send).toHaveBeenCalledWith(request);
});

it.each([[1, true], [0, false], [true, true]])('asks for a block with verbosity %s as the node takes it', (given, sent) => {
  expect(compatibleGetBlockRequest(new GetBlockRequest('chain', '12', given)).getParams()).toEqual(['12', sent]);
});
