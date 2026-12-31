import {confirmedPlainSendFee} from '../../../../web3/plainSendFees';
import { ethers } from "ethers"
import { getWeb3ProviderForNetwork } from '../../../../web3/provider'
import { ERC20, ETH } from "../../../../constants/intervalConstants"
import { scientificToDecimal } from "../../../../math"
import { requestPrivKey } from "../../../../auth/authBox"
import { BRIDGE_APPROVAL_ZERO_OUT_TOKENS, ETHERS, ETH_CONTRACT_ADDRESS } from "../../../../constants/web3Constants"
import { cleanEthersErrorMessage } from "../../../../errors"
import { assertBalance, sendWithBalanceCheck, signAndBroadcast } from "../../../../web3/sendWithBalanceCheck"
import { APPROVAL_STEP, createApprovalTracker, TOKEN_APPROVAL } from "../../../../web3/tokenApproval"

// The key comes from the open profile. After a switch it is the key of another wallet, which must never
// pay for this review.
const assertSigner = (signer, fromAddress) => {
  if (signer.address.toLowerCase() !== String(fromAddress).toLowerCase()) {
    throw Object.assign(new Error('Account changed while the payment was being signed.'), {code: 'SESSION_CHANGED'});
  }
};

// Approves the bridge contract for an amount of the token and waits until it is in a block.
const approveToken = async (signer, contract, [spender, amount, options], {step, beforeSend, track, failed}) => {
  let txid;
  let approval;
  try {
    approval = await signAndBroadcast(signer, contract.approve.populateTransaction(spender, amount, options), {
      step,
      beforeSend,
      onBroadcast: id => {
        txid = id;
        track(step, txid, TOKEN_APPROVAL.UNCLEAR);
      },
    });
  } catch (e) {
    // The network refused it: it is not in a block and cost nothing.
    if (txid && (e.code === 'INSUFFICIENT_FUNDS' || e.code === 'ACTION_REJECTED')) track(step, txid, null);
    throw e;
  }
  track(step, txid, TOKEN_APPROVAL.SENT);

  let reply;
  try {
    reply = await approval.wait();
  } catch (e) {
    if (e.code !== 'CALL_EXCEPTION') throw e;
    reply = {status: 0};
  }
  if (reply.status === 0) {
    track(step, txid, TOKEN_APPROVAL.FAILED);
    throw new Error(failed);
  }
  track(step, txid, TOKEN_APPROVAL.CONFIRMED);
};

export const send = async (coinObj, activeUser, address, amount, passthrough) => {
  try {
    /** @type {BigInt} */
    const maxFeePerGas = passthrough.params.maxFeePerGas;

    /** @type {BigInt} */
    const gasLimit = passthrough.params.gasLimit;
    const confirmedFee = passthrough.params.networkFeeChoice
      ? confirmedPlainSendFee(passthrough.params) : null;

    const maxFeeAllowed = maxFeePerGas * gasLimit;

    const Web3Provider = getWeb3ProviderForNetwork(coinObj.network)
    
    const privKey = await requestPrivKey(coinObj.id, ERC20, passthrough.requestContext);
    const contract = Web3Provider.getContract(coinObj.currency_id);
    const currentMaxFeePerGas = confirmedFee ? maxFeePerGas : (await Web3Provider.InfuraProvider.getFeeData()).maxFeePerGas;

    if (currentMaxFeePerGas == null) throw new Error("Couldn't get current gas price");

    const amountBn = ethers.parseUnits(scientificToDecimal(amount.toString()), coinObj.decimals)
    const signer = new ethers.Wallet(ethers.hexlify(privKey), Web3Provider.InfuraProvider);
    assertSigner(signer, activeUser.keys[coinObj.id][ERC20].addresses[0]);
    const signableContract = contract.connect(signer);
    const gasEst = BigInt(await signableContract.transfer.estimateGas(address, amountBn))
    
    const estFee = gasEst * currentMaxFeePerGas;

    if (confirmedFee && gasEst > confirmedFee.gasLimit) {
      throw new Error('Gas estimate exceeds the confirmed gas limit. Review this transaction again.');
    }
    if (estFee > maxFeeAllowed) {
      throw new Error("Estimated fee exceeds maximum fee calculated in confirm step. Try sending again to recalculate fee.")
    }

    const response = await sendWithBalanceCheck(
      signer,
      signableContract.transfer.populateTransaction(
        address,
        amountBn,
        { gasLimit: gasLimit, maxFeePerGas: maxFeePerGas, ...(confirmedFee ? {maxPriorityFeePerGas: confirmedFee.maxPriorityFeePerGas} : {}) }
      ),
      () => signableContract.balanceOf.staticCall(
        signableContract.runner.address, { blockTag: 'pending' },
      ),
      passthrough.beforeSend,
    );
    
    return {
      err: false,
      result: {
        fee: Number(
          ethers.formatUnits(
            maxFeeAllowed,
            ETHERS
          )
        ),
        feeCurr: ETH.toUpperCase(),
        value: Number(ethers.formatUnits(amountBn, coinObj.decimals)),
        toAddress: address,
        fromAddress: response.from,
        txid: response.hash,
        amountSubmitted: amount.toString(),
        memo: null,
        params: {
          utxoVerified: true,
        },
      },
    };
  } catch(e) {
    // The profile was locked, closed or switched: nothing was signed or sent.
    if (e.ambiguousBroadcast === true || e.code === 'SESSION_CHANGED') throw e;

    return {
      err: true,
      result: cleanEthersErrorMessage(e.message, e.body)
    }
  }
}

// onTokenApproval (optional): called when the approval of a token goes out or changes (web3/tokenApproval.js),
// also when the transfer does not follow. An approval costs a network fee of its own.
export const sendBridgeTransfer = async (coinObj, [reserveTransfer, transferOptions], approvalParams, maxGasPrice, {beforeSend, requestContext, fromAddress, onTokenApproval} = {}) => {
  try {
    const Web3Provider = getWeb3ProviderForNetwork(coinObj.network);

    const privKey = await requestPrivKey(coinObj.id, coinObj.proto, requestContext);
    const signer = new ethers.Wallet(ethers.hexlify(privKey), Web3Provider.InfuraProvider);
    if (fromAddress) assertSigner(signer, fromAddress);
    const maxFeePerGas = (await Web3Provider.InfuraProvider.getFeeData()).maxFeePerGas;

    if (maxFeePerGas == null) throw new Error("Couldn't get current gas price");

    const maxGasPriceBn = BigInt(maxGasPrice)

    const delegatorContract = Web3Provider.getVerusBridgeDelegatorContract(Web3Provider.InfuraProvider).connect(signer);
    const delegatorContractAddress = await delegatorContract.getAddress()

    if (maxFeePerGas > maxGasPriceBn) {
      throw new Error("Current gas price exceeds maximum confirmed value, try re-entering form data and sending again.")
    }

    // Use fresh pending balances, bypassing ethers' short getBalance cache.
    let getBalance = async () => BigInt(await Web3Provider.InfuraProvider.send(
      'eth_getBalance', [signer.address, 'pending'],
    ));

    let least = null;

    if (coinObj.currency_id !== ETH_CONTRACT_ADDRESS) {
      const [delegatorAddress, approvalAmount, approvalOptions] = approvalParams
      const contract = Web3Provider.getContract(coinObj.currency_id, null, Web3Provider.InfuraProvider).connect(signer);
      getBalance = () => contract.balanceOf.staticCall(
        signer.address, { blockTag: 'pending' },
      );

      // Each approval costs a fee: without the tokens it does not go out. The balance can be another one than at the
      // review, and again after the wait for the block of an approval.
      least = approvalAmount;
      const track = createApprovalTracker(onTokenApproval);
      assertBalance(await getBalance(), least);
      // Some tokens require approval amount to be zero before approval is allowed
      if (BRIDGE_APPROVAL_ZERO_OUT_TOKENS.some(x => (x.toLowerCase() === coinObj.currency_id.toLowerCase()))) {
        await approveToken(signer, contract, [delegatorContractAddress, "0", approvalOptions], {
          step: APPROVAL_STEP.RESET, beforeSend, track,
          failed: "Zeroing out approval amount failed, please check your ETH balance.",
        });
        assertBalance(await getBalance(), least);
      }

      await approveToken(signer, contract, [delegatorContractAddress, approvalAmount, approvalOptions], {
        step: APPROVAL_STEP.APPROVE, beforeSend, track,
        failed: "Authorising ERC20 token spend failed, please check your balance.",
      });
    }

    const response = await sendWithBalanceCheck(
      signer,
      delegatorContract.sendTransfer.populateTransaction(reserveTransfer, transferOptions),
      getBalance,
      beforeSend,
      least,
    );
    
    return {
      err: false,
      result: {
        txid: response.hash
      },
    };
  } catch(e) {
    // The profile was locked, closed or switched: nothing was signed or sent.
    if (e.ambiguousBroadcast === true || e.code === 'SESSION_CHANGED') throw e;

    return {
      err: true,
      result: cleanEthersErrorMessage(e.message)
    }
  }
}
