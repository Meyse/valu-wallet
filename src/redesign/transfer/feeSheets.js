/* global BigInt */
// The fees of Review: what they are made of, and for Ethereum and Bitcoin the speed, or an own fee.
import React, {useEffect, useState} from 'react';
import {View} from 'react-native';
import {amountText, checkCustomFee, FEE_TIERS, feeArrival, feeCost, feeOfChoice, feeWarning, gweiText} from './engine';
import PartSheet from './PartSheet';
import {Card, LabelField, Line, ListRow, Message, Paragraph, RadioMark} from './ui';
import {feeText} from './words';

const gap = {marginTop: 14};
const TITLES = {conversion: 'Conversion fee', bridge: 'Bridge fee', network: 'Network fee'};
export const feeTitle = fee => TITLES[fee.kind];
// Where the fees stand under the amount: the one that is taken from it is no extra cost.
export const feeLabel = fee => (fee.takenFromAmount ? `${feeTitle(fee)}, part of the amount` : feeTitle(fee));

// fees: the ones of the review that this sheet explains.
export function FeeSheet({visible, onClose, fees, title, lowered}) {
  const upTo = fees.some(f => f.upTo || f.maximum !== f.amount);
  return (
    <PartSheet visible={visible} onClose={onClose} title={title} buttons={[{label: 'Done', onPress: onClose}]} testID="transfer-fee-sheet">
      <Card>
        {fees.map((f, i) => (
          <Line key={`${f.kind}-${f.currencyId}`} first={i === 0} label={fees.length === 1 && upTo ? 'Most it can cost' : feeLabel(f)} value={feeText({...f, amount: f.maximum, fiatText: f.maximumFiatText, upTo: false})} />
        ))}
      </Card>
      {upTo ? (
        <View style={gap}>
          <Paragraph>Ethereum charges only for the gas the transfer uses. The rest stays in your wallet.</Paragraph>
        </View>
      ) : null}
      {lowered ? (
        <View style={gap}>
          <Paragraph>The amount is lower than you entered, so that the fee fits in your balance.</Paragraph>
        </View>
      ) : null}
    </PartSheet>
  );
}

// fee: useNetworkFee. size: of the review. coin: what is paid. feeCoin: {id, ticker} that pays the fee.
export function SpeedSheet({visible, onClose, fee, size, coin, feeCoin, money}) {
  const {kind, quote, choice} = fee;
  const [step, setStep] = useState('speed');
  const [entry, setEntry] = useState({rate: '', base: '', priority: ''});
  useEffect(() => {
    if (!visible) return;
    setStep('speed');
    const own = choice.id === 'custom' ? choice.fee : null;
    setEntry(
      own
        ? {rate: String(own.feePerByte ?? ''), base: own.maxFeePerGas ? gweiText(String(BigInt(own.maxFeePerGas) - BigInt(own.maxPriorityFeePerGas))) : '', priority: gweiText(own.maxPriorityFeePerGas) ?? ''}
        : {rate: '', base: '', priority: ''},
    );
  }, [visible]); // eslint-disable-line react-hooks/exhaustive-deps -- each opening starts from the chosen fee
  const isBtc = kind === 'btc';
  const coinsOf = value => `${amountText(value)} ${feeCoin.ticker}`;
  const normal = quote?.tiers?.[1];
  const checked = checkCustomFee({quote, kind, coin, entry});
  const cost = checked.fee ? feeCost(kind, checked.fee, size, quote) : null;
  const custom = step === 'custom';
  const choose = next => {
    fee.choose(next);
    onClose();
  };
  const number = {keyboardType: isBtc ? 'number-pad' : 'decimal-pad', maxLength: 20};
  return (
    <PartSheet
      visible={visible}
      onClose={onClose}
      onBack={custom ? () => setStep('speed') : undefined}
      title={custom ? 'Custom fee' : 'Network fee'}
      step={step}
      buttons={custom ? [{label: 'Use this fee', disabled: !checked.fee, onPress: () => choose({id: 'custom', fee: checked.fee}), testID: 'transfer-fee-use'}] : []}
      testID="transfer-speed-sheet">
      {custom ? (
        <>
          {isBtc ? (
            <LabelField label="Fee rate" unit="sat/vB" value={entry.rate} onChangeText={rate => setEntry(e => ({...e, rate}))} error={checked.message} hint={normal ? `Normal: ${normal.feePerByte} sat/vB` : null} hintKind="plain" inputProps={number} testID="transfer-fee-rate" />
          ) : (
            <>
              <LabelField label="Max base fee" unit="Gwei" value={entry.base} onChangeText={base => setEntry(e => ({...e, base}))} error={checked.baseMessage} hint={quote?.baseFeePerGas ? `Now: ${gweiText(quote.baseFeePerGas)} Gwei` : null} hintKind="plain" inputProps={number} testID="transfer-fee-base" />
              <LabelField label="Priority fee" unit="Gwei" value={entry.priority} onChangeText={priority => setEntry(e => ({...e, priority}))} error={checked.priorityMessage ?? checked.message} hint={normal ? `Normal: ${gweiText(normal.maxPriorityFeePerGas)} Gwei` : null} hintKind="plain" inputProps={number} testID="transfer-fee-priority" />
            </>
          )}
          {checked.fee ? <Message kind="warning">{feeWarning(quote, {id: 'custom', fee: checked.fee}, kind)}</Message> : null}
          {cost ? (
            <Card style={gap}>
              <Line first label="Network fee" value={[`≈ ${coinsOf(cost.likely)}`, isBtc ? money.textOf(cost.likely, feeCoin.id) : null].filter(Boolean).join(', ')} />
              {isBtc ? null : <Line label="Most it can cost" value={[coinsOf(cost.maximum), money.textOf(cost.maximum, feeCoin.id)].filter(Boolean).join(', ')} />}
            </Card>
          ) : null}
        </>
      ) : (
        <Card>
          {FEE_TIERS.map((tier, i) => {
            const own = feeCost(kind, feeOfChoice(quote, {id: tier.id}), size, quote);
            const ready = Boolean(quote?.tiers);
            const fiat = own ? money.textOf(own.likely, feeCoin.id) : null;
            return (
              <ListRow
                key={tier.id}
                first={i === 0}
                leading={<RadioMark on={choice.id === tier.id} />}
                checked={choice.id === tier.id}
                title={tier.title}
                sub={feeArrival({kind, tiers: quote?.tiers ?? []}, {id: tier.id}, kind)}
                value={fee.loading ? 'Loading' : !ready ? 'Unavailable' : fiat ?? (own ? coinsOf(own.likely) : null)}
                valueSub={ready && fiat ? coinsOf(own.likely) : null}
                disabled={!ready}
                onPress={() => choose({id: tier.id})}
                testID={`transfer-fee-${tier.id}`}
              />
            );
          })}
          <ListRow
            leading={<RadioMark on={choice.id === 'custom'} />}
            checked={choice.id === 'custom'}
            title="Custom"
            sub={choice.id === 'custom' && size && choice.fee ? coinsOf(feeCost(kind, choice.fee, size, quote)?.likely ?? 0) : 'Set your own'}
            chevron
            onPress={() => setStep('custom')}
            testID="transfer-fee-custom"
          />
        </Card>
      )}
    </PartSheet>
  );
}
