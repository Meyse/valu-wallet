import {
  ETH,
  ERC20,
  VRPC,
} from "../../constants/intervalConstants";
import * as erc20 from "../channels/erc20/callCreator";
import * as vrpc from "../channels/vrpc/callCreators";

const SEND_FUNCTION_MAP = {
  [ETH]: (coinObj, channelId, activeUser, { approvalparams, transferparams, gasprice, source, beforeSend, requestContext, onTokenApproval }) => {
    return erc20.sendBridgeTransfer(coinObj, transferparams, approvalparams, gasprice, { beforeSend, requestContext, fromAddress: source, onTokenApproval });
  },
  [ERC20]: (coinObj, channelId, activeUser, { approvalparams, transferparams, gasprice, source, beforeSend, requestContext, onTokenApproval }) => {
    return erc20.sendBridgeTransfer(coinObj, transferparams, approvalparams, gasprice, { beforeSend, requestContext, fromAddress: source, onTokenApproval });
  },
  [VRPC]: (coinObj, channelId, activeUser, { hex, inputs, beforeSend, requestContext }) => {
    return vrpc.sendCurrencyTransfer(coinObj, channelId, hex, inputs, { beforeSend, requestContext });
  }
};

export const sendConvertOrCrossChain = async (coinObj, activeUser, channelId, params) => {  
  const parentChannel = channelId.split('.')[0]

  if (SEND_FUNCTION_MAP[parentChannel] == null)
    throw new Error(`No send function available for channel ${channelId}`);
  else return await SEND_FUNCTION_MAP[parentChannel](coinObj, channelId, activeUser, params);
};
