// The checks of an older login before it shows: the ones of the old screen (containers/DeepLink/DeepLink.js
// processLoginConsentRequest), then the network of the profile (LoginRequestInfo.js) and a safe address.
import {CoinDirectory} from '../../../utils/CoinData/CoinDirectory';
import VrpcProvider from '../../../utils/vrpc/vrpcInterface';
import {extractLoginConsentSig, getBlock, verifyLoginConsentRequest} from '../../../utils/api/channels/vrpc/callCreators';
import {getIdentity} from '../../../utils/api/channels/verusid/callCreators';
import {assertSecurePostResponseUri} from '../../../utils/deeplink/genericResponse/responseDeliverySecurity';
import {assertRequestNetworkMatchesAccount} from '../../../utils/deeplink/requestAccounts';
import {convertFqnToDisplayFormat} from '../../../utils/fullyqualifiedname';
import {PROBLEM, problemError} from '../problems';
import {addressOfLogin, hasContext, KNOWN_ACCESS} from './read';

// After the signature held: an error here is the server's, so the user can try again.
const resultOf = res => {
  if (res.error) throw problemError(PROBLEM.offline);
  return res.result;
};

export async function checkLogin(request) {
  // Refused, as on the old screen.
  if (hasContext(request)) throw problemError(PROBLEM.unsupported);
  const {default: store} = require('../../../store');
  const coin = CoinDirectory.findCoinObj(request.system_id, null, true);
  assertRequestNetworkMatchesAccount(store.getState().authentication.activeAccount, !!coin.testnet);
  VrpcProvider.initEndpoint(coin.system_id, coin.vrpc_endpoints[0]);
  if (!(await verifyLoginConsentRequest(coin, request))) throw problemError(PROBLEM.untrusted);
  const access = request.challenge.requested_access || [];
  if (!access.length || access.some(a => !KNOWN_ACCESS.includes(a.vdxfkey))) throw problemError(PROBLEM.unsupported);
  const address = addressOfLogin(request);
  if (address.kind === 'post') assertSecurePostResponseUri(address.uri);
  const signature = await extractLoginConsentSig(coin, request);
  const block = resultOf(await getBlock(coin.system_id, signature.height));
  const signer = resultOf(await getIdentity(coin.system_id, request.signing_id));
  return {
    name: convertFqnToDisplayFormat(signer.fullyqualifiedname),
    signature: 'valid',
    signer: {identityID: request.signing_id, systemID: coin.system_id, systemName: coin.id, sigtime: block.time},
  };
}
