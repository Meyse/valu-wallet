// Back up this profile to an NFC card (mock-up nfc). A stub: the old screens answer it.
// The contract is at the top of ../registry.js; ./signIn.js is a finished type.
import {CREATE_WALLET_BACKUP_DETAILS_VDXF_KEY} from 'verus-typescript-primitives';

export default {
  id: 'backup',
  status: 'stub',
  detailKeys: [CREATE_WALLET_BACKUP_DETAILS_VDXF_KEY.vdxfid],
};
