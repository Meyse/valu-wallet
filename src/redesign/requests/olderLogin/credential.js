// A credential that comes inside an older login (challenge.attestations): the bytes of an MMRDescriptor and
// its SignatureData, in base64, as containers/DeepLink/LoginReceiveAttestation reads them. It passes the
// checks of the Receive Credential sheet (credentials/credentialOffer.js verifyOffer) that fit it, before
// the page shows it, and goes to the same encrypted store.
import {parseStoredAttestationBuffer} from '../../../utils/attestations/serializedAttestation';
import {validateMMRfromMmrDatadescriptor} from '../../../utils/attestations/validateMmr';
import {ATTESTATIONS_PROVISIONED} from '../../../utils/constants/attestations';
import {VERUSID_SERVICE_ID} from '../../../utils/constants/services';
import {describeCredential, isExpired} from '../../credentials/credentialFormat';
import {readKeptCopy} from '../../credentials/credentialRequests';
import {buildStoreEntry, saveCredentialOnce, storeKeyOf} from '../../credentials/credentialStore';
import {flattenLinkedIds} from '../../credentials/useLinkedIdentities';
import {problemError} from '../problems';

const I_ADDRESS = /^i[1-9A-HJ-NP-Za-km-z]{33}$/;
const refuse = text => problemError({title: 'Credential not accepted', text: `${text} Valu Wallet saved nothing and sent nothing.`});

// The i-address of the ID that the credential names as its owner, or null when it names none.
async function ownerOf(card, systemID) {
  if (!card.recipient) return null;
  if (I_ADDRESS.test(card.recipient)) return card.recipient;
  const {getIdentity} = require('../../../utils/api/channels/verusid/callCreators');
  const res = await getIdentity(systemID, card.recipient);
  if (!res?.result?.identity) throw refuse('Valu Wallet cannot tell which ID this credential is for.');
  return res.result.identity.identityaddress;
}

// In the wallet already. A file that does not read: false, and then the save itself says it.
async function isHeld(mmrDescriptor) {
  const {default: store} = require('../../../store');
  const {captureSessionScope} = require('../../../actions/actions/updates/sessionRequests');
  try {
    return storeKeyOf(mmrDescriptor) in (await readKeptCopy(captureSessionScope(store.getState()), ATTESTATIONS_PROVISIONED));
  } catch (e) {
    return false;
  }
}

// {card, mmrDescriptor, signatureData, recipientId, held}. systemID: the network of the request. Throws problemError.
export async function checkCredential(base64, systemID) {
  let mmrDescriptor;
  let signatureData;
  let card;
  try {
    const bytes = Buffer.from(base64, 'base64');
    const parsed = parseStoredAttestationBuffer(bytes);
    ({mmrDescriptor, signatureData} = parsed);
    if (parsed.offset !== bytes.length || !validateMMRfromMmrDatadescriptor(mmrDescriptor)) throw new Error('Not valid');
    card = describeCredential(mmrDescriptor);
  } catch (e) {
    throw refuse('The data of this credential is not valid.');
  }
  if (signatureData.systemID !== systemID) throw refuse('This credential is for another network.');
  if (!Buffer.from(signatureData.signatureHash || []).equals(Buffer.from(mmrDescriptor.mmrRoot.objectdata))) throw refuse('The issuer signature is not valid.');
  const {verifyIssuerSignature} = require('../../credentials/issuerSignature');
  const {signed, issuer} = await verifyIssuerSignature(signatureData);
  if (!signed) throw refuse('The issuer signature is not valid.');
  if (isExpired(card)) throw refuse('This credential has expired.');
  const recipientId = await ownerOf(card, systemID);
  if (recipientId) {
    const {requestServiceStoredData} = require('../../../utils/auth/authBox');
    const mine = flattenLinkedIds((await requestServiceStoredData(VERUSID_SERVICE_ID))?.linked_ids);
    if (!mine.some(i => i.iAddress === recipientId)) throw refuse('This credential is for an ID that is not in this profile.');
  }
  return {card: {...card, issuer}, mmrDescriptor, signatureData, recipientId, held: await isHeld(mmrDescriptor)};
}

const plain = message => Object.assign(new Error(message), {plain: true});

// Saves it once: one that is in the wallet already stays as it is.
export async function keepCredential(checked, {accountHash, assertActive}) {
  if (isExpired(checked.card)) throw refuse('This credential has expired.');
  const current = () => {
    try {
      assertActive();
      return true;
    } catch (e) {
      return false;
    }
  };
  let outcome;
  try {
    outcome = await saveCredentialOnce(buildStoreEntry(checked), accountHash, {held: () => false, current});
  } catch (e) {
    throw plain('Valu Wallet could not save the credential, so it sent nothing. Try again.');
  }
  assertActive();
  if (outcome === 'stale') throw Object.assign(new Error('The profile changed.'), {code: 'SESSION_CHANGED'});
}
