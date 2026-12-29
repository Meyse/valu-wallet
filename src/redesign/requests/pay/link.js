// Every check of the old screen on an older invoice link (containers/DeepLink/DeepLink.js,
// processVerusPayInvoice), and who signed it. The page is the one of a GenericRequest.
import store from '../../../store';
import {extractVerusPayInvoiceSig, getBlock, verifyVerusPayInvoice} from '../../../utils/api/channels/vrpc/callCreators';
import {getCurrency, getIdentity} from '../../../utils/api/channels/verusid/callCreators';
import {getSystemNameFromSystemId} from '../../../utils/CoinData/CoinData';
import {CoinDirectory} from '../../../utils/CoinData/CoinDirectory';
import {validateVerusPayBurnChangePrice} from '../../../utils/deeplink/verusPayBurnChangePrice';
import {assertRequestNetworkMatchesAccount} from '../../../utils/deeplink/requestAccounts';
import {convertFqnToDisplayFormat} from '../../../utils/fullyqualifiedname';
import VrpcProvider from '../../../utils/vrpc/vrpcInterface';
import {PROBLEM, problemError} from '../problems';
import {assertInvoiceOpen, chainHeight, resultOf, viewOf} from './invoice';

export async function checkInvoiceLink(invoice) {
  const {details} = invoice;
  if (!invoice.isValidVersion()) throw problemError(PROBLEM.unsupported);
  assertRequestNetworkMatchesAccount(store.getState().authentication.activeAccount, details.isTestnet());
  if (!details.acceptsNonVerusSystems() && details.excludesVerusBlockchain()) throw problemError(PROBLEM.invalid);
  if (!details.isValid() || (!details.acceptsAnyDestination() && details.destination == null)) throw problemError(PROBLEM.invalid);
  const coin = CoinDirectory.getBasicCoinObj(details.isTestnet() ? 'VRSCTEST' : 'VRSC');
  VrpcProvider.initEndpoint(coin.system_id, coin.vrpc_endpoints[0]);
  const height = await chainHeight(coin.system_id);
  const currency = resultOf(await getCurrency(coin.system_id, details.requestedcurrencyid));
  validateVerusPayBurnChangePrice(details, currency, coin.system_id);
  if (!invoice.isSigned()) {
    assertInvoiceOpen(viewOf(details), height);
    return {name: 'Unknown requester', signature: 'unsigned', signer: {}};
  }
  if (!(await verifyVerusPayInvoice(coin, invoice))) throw problemError(PROBLEM.untrusted);
  const signature = await extractVerusPayInvoiceSig(coin, invoice);
  const block = resultOf(await getBlock(coin.system_id, signature.height));
  const signer = resultOf(await getIdentity(coin.system_id, invoice.signing_id));
  assertInvoiceOpen(viewOf(details), height);
  return {
    name: convertFqnToDisplayFormat(signer.fullyqualifiedname),
    signature: 'valid',
    signer: {identityID: invoice.signing_id, systemID: invoice.system_id, systemName: getSystemNameFromSystemId(invoice.system_id), sigtime: block.time},
  };
}
