import {
  ETH,
  ERC20,
  VRPC,
} from "../../constants/intervalConstants";
import * as erc20 from "../channels/erc20/callCreator";
import * as vrpc from "../channels/vrpc/callCreators";

const PREFLIGHT_FUNCTION_MAP = {
  // The bridge preflight has parameters of its own after `output`: it never gets `options`.
  [ETH]: (coinObj, channelId, activeUser, output) =>
    erc20.preflightBridgeTransfer(coinObj, channelId, activeUser, output),
  [ERC20]: (coinObj, channelId, activeUser, output) =>
    erc20.preflightBridgeTransfer(coinObj, channelId, activeUser, output),
  [VRPC]: vrpc.preflightCurrencyTransfer
};

// options: see preflightCurrencyTransfer (VRPC).
export const preflightConvertOrCrossChain = async (coinObj, activeUser, channelId, output, options) => {  
  const parentChannel = channelId.split('.')[0]

  if (PREFLIGHT_FUNCTION_MAP[parentChannel] == null)
    throw new Error(`No preflight function available for channel ${channelId}`);
  else return await PREFLIGHT_FUNCTION_MAP[parentChannel](coinObj, channelId, activeUser, output, options);
};
