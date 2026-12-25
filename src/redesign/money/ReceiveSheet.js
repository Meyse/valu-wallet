// Receive sheet (Figma "Receive money": "Your address" and the requested amount; Verus Mobile
// redesign receive flow for what Figma does not show). One sheet with steps:
//   asset   (Money tab only) the coins that can receive, as Verus Mobile's "Receive assets" list
//   pick    "Choose an address": the coin's cards, or the addresses of its one card
//   address Figma 2: "Your address", the address, the QR tile, "Copy address", "Request amount"
//   amount  the amount to request (required; nothing else is asked)
//   request Figma 3: coin, amount, ticker, the address, the request QR, "Share"
// Addresses, keys and requests are sensitive: nothing here logs them.
import React, {useEffect, useMemo, useRef, useState} from 'react';
import {Pressable, Share, View, useWindowDimensions} from 'react-native';
import {STACK_SCALE, Text, TextInput} from '../components/Text';
import QRCode from 'react-native-qrcode-svg';
import RNFS from 'react-native-fs';
import {CameraRoll} from '@react-native-camera-roll/camera-roll';
import {SvgXml} from 'react-native-svg';
import {useSelector} from 'react-redux';
import {useObjectSelector} from '../../hooks/useObjectSelector';
import {API_GET_BALANCES} from '../../utils/constants/intervalConstants';
import {extractLedgerData} from '../../utils/ledger/extractLedgerData';
import {extractDisplaySubWallets} from '../../utils/subwallet/extractSubWallets';
import {isHiddenAsset} from '../../utils/CoinData/hiddenAssets';
import {SheetDragArea, SheetFrame, SheetScroll} from '../components/Sheet';
import ValuButton, {PairRow, pairButton} from '../components/ValuButton';
import Icon, {ICONS} from '../components/Icon';
import {ErrorText} from '../components/Layout';
import {assetPresentation} from '../logic/assetPresentation';
import {formatCrypto} from '../logic/balances';
import {fonts, type} from '../theme/tokens';
import {themedStyles, useColors} from '../theme/theme';
import {CoinAvatar, MoneyIcon} from './parts';
import {
  MAX_AMOUNT_LENGTH,
  addressChoice,
  addressRecords,
  addressRowText,
  amountError,
  buildPaymentRequest,
  cardRowText,
  cardsOnSeveralChains,
  chainName,
  defaultReceiveCard,
  normalizeAmount,
  qrTileSize,
  receiveCardsFor,
  requestErrorMessage,
  requestShareMessage,
  verusIdName,
} from './receiveLogic';
import {pressedStyle, rippleClip, useRipples} from '../components/press';
import {useCopy} from '../components/useCopy';

// Sheet content width: card 343 (or the screen less 32) less 2 x 24 padding.
const contentWidth = screenW => Math.min(343, screenW - 32) - 48;
// The Valu mark in the middle of the QR (Figma), drawn black on the white tile.
const MARK = ICONS.valuMark.replace(/fill="white"/g, 'fill="#000000"');

// The white QR tile with the Valu mark (Figma 240 x 240, radius 24, 16 inside).
export function ReceiveQr({value, size, qrRef, testID}) {
  const styles = useStyles();
  const qr = size - 32;
  const mark = Math.round(qr * 0.2);
  return (
    <View style={[styles.qrTile, {width: size, height: size}]} accessible accessibilityLabel="QR code" testID={testID}>
      {/* Error correction M, as Verus Mobile (its request QR carries a larger logo): the mark covers
          about 4 % of the code. */}
      <QRCode
        value={value}
        size={qr}
        ecl="M"
        color="#000000"
        backgroundColor="#FFFFFF"
        getRef={qrRef ? ref => (qrRef.current = ref) : undefined}
      />
      <View pointerEvents="none" style={[styles.qrMark, {width: mark, height: mark, borderRadius: mark / 4}]}>
        <SvgXml xml={MARK} width={mark * 0.72} height={mark * 0.62} />
      </View>
    </View>
  );
}

// A row of a choice list (Select account look): the selected row has the soft fill, the full
// gradient outline and the blue check.
function ChoiceRow({title, sub, leading, selected, chevron, ellipsize = 'tail', onPress, testID}) {
  const {RIPPLE} = useRipples();
  const styles = useStyles();
  const {fontScale} = useWindowDimensions();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={[title, sub].filter(Boolean).join(', ')}
      accessibilityState={{selected: !!selected}}
      testID={testID}
      android_ripple={RIPPLE}
      style={({pressed}) => [rippleClip, styles.row, pressedStyle(pressed, styles.pressed)]}>
      {leading}
      <View style={styles.rowTexts}>
        {/* a11y-reason: shrinks to fit at the default text size only; larger text wraps the name. */}
        <Text
          style={[type.label, styles.white]}
          numberOfLines={1}
          ellipsizeMode={ellipsize}
          adjustsFontSizeToFit={fontScale <= 1}
          minimumFontScale={0.75}>
          {title}
        </Text>
        {sub ? (
          <Text style={[type.caption, styles.secondary]} numberOfLines={1} ellipsizeMode="middle">
            {sub}
          </Text>
        ) : null}
      </View>
      {selected ? <Icon name="checkDisc" /> : chevron ? <MoneyIcon name="rowChevron" /> : null}
    </Pressable>
  );
}

function ListTitle({children}) {
  const styles = useStyles();
  return (
    <SheetDragArea>
      <Text style={[type.titleSmall, styles.white]} accessibilityRole="header">
        {children}
      </Text>
    </SheetDragArea>
  );
}

// visible, onClose; coinId: the coin (coin detail), or null (Money tab: the asset step first).
// assets: the Money overview rows (Money tab), in their order.
export default function ReceiveSheet({visible, onClose, coinId: fixedCoinId = null, assets = [], showBalance = true}) {
  const colors = useColors('sheet');
  const {RIPPLE} = useRipples();
  const styles = useStyles('sheet');
  const {width: screenW, height: screenH, fontScale} = useWindowDimensions();
  const coins = useObjectSelector(state => state.coins.activeCoinsForUser ?? []);
  const subWallets = useObjectSelector(state => extractDisplaySubWallets(state));
  const accountHash = useSelector(state => state.authentication.activeAccount?.accountHash);
  const [step, setStep] = useState(fixedCoinId ? 'address' : 'asset');
  const [coinId, setCoinId] = useState(fixedCoinId);
  const coinBalances = useObjectSelector(state =>
    coinId ? extractLedgerData(state, 'balances', API_GET_BALANCES, coinId) : {},
  );
  const activeSubWallet = useObjectSelector(state => (coinId ? state.coinMenus.activeSubWallets?.[coinId] ?? null : null));
  // Only the address lists of the coin's channels: no key material in this component.
  const coinAddresses = useObjectSelector(state => {
    const keys = coinId ? state.authentication.activeAccount?.keys?.[coinId] : null;
    if (!keys) return null;
    return Object.fromEntries(Object.entries(keys).map(([channel, entry]) => [channel, {addresses: entry?.addresses}]));
  });
  const activeAccount = useMemo(() => (coinAddresses ? {keys: {[coinId]: coinAddresses}} : null), [coinAddresses, coinId]);
  const [cardId, setCardId] = useState(null);
  const [addressIndex, setAddressIndex] = useState(0);
  const [amount, setAmount] = useState('');
  const [focused, setFocused] = useState(false);
  const [request, setRequest] = useState(null);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState(null);
  const qrRef = useRef(null);
  const saving = useRef(false);
  const requestRef = useRef(request);
  requestRef.current = request;
  const stepRef = useRef(step);
  stepRef.current = step;

  // Each opening starts again; so does another account.
  useEffect(() => {
    if (!visible) return;
    setStep(fixedCoinId ? 'address' : 'asset');
    setCoinId(fixedCoinId);
    setCardId(null);
    setAddressIndex(0);
    setAmount('');
    setRequest(null);
    setSaved(false);
    setError(null);
  }, [visible, fixedCoinId, accountHash]);

  const coin = useMemo(() => coins.find(c => c.id === coinId && !isHiddenAsset(c)) ?? null, [coins, coinId]);
  const cards = useMemo(() => receiveCardsFor(coinId, subWallets), [coinId, subWallets]);
  const fallbackCard = useMemo(
    () => defaultReceiveCard({cards, balances: coinBalances ?? {}, activeSubWallet}),
    [cards, coinBalances, activeSubWallet],
  );
  const card = cards.find(c => c.id === cardId) ?? (step === 'pick' ? null : fallbackCard);
  // The card stays as chosen while the sheet shows, also when balances change.
  useEffect(() => {
    if (visible && card && card.id !== cardId && step !== 'pick') setCardId(card.id);
  }, [visible, card, cardId, step]);

  const records = useMemo(() => addressRecords(activeAccount, coinId, card), [activeAccount, coinId, card]);
  const record = records[addressIndex] ?? records[0] ?? null;
  const address = record?.address ?? null;
  const name = verusIdName(card);
  const choice = addressChoice(cards, records);
  // A VerusID card copies and shows its name; the i-address stays out of sight.
  const {copied, copy} = useCopy(name ?? address);
  const look = coin ? assetPresentation(coin) : null;
  const ticker = look?.ticker ?? coin?.display_ticker ?? '';
  const decimals = Number.isInteger(coin?.decimals) ? Math.min(coin.decimals, 8) : 8;

  // A request belongs to one coin, card and address (Verus Mobile contextKey): when any of them
  // changes under the amount or the request (cards rebuilt, keys reloaded), it goes back to the
  // address so nothing is requested for, or shared from, another address.
  const context = `${coinId}|${card?.id}|${address}`;
  const lastContext = useRef(context);
  useEffect(() => {
    if (lastContext.current === context) return;
    lastContext.current = context;
    setRequest(null);
    setAmount('');
    setSaved(false);
    setError(null);
    if (stepRef.current === 'amount' || stepRef.current === 'request') setStep('address');
  }, [context]);

  const receivable = useMemo(
    () => assets.filter(a => !isHiddenAsset(a.coin) && receiveCardsFor(a.coin.id, subWallets).length > 0),
    [assets, subWallets],
  );

  const pickAsset = id => {
    setCoinId(id);
    setCardId(null);
    setAddressIndex(0);
    // Verus Mobile: a coin with more than one card asks which one first.
    setStep(receiveCardsFor(id, subWallets).length > 1 ? 'pick' : 'address');
  };
  const pickCard = id => {
    setCardId(id);
    setAddressIndex(0);
    setStep('address');
  };
  const pickAddress = i => {
    setAddressIndex(i);
    setStep('address');
  };
  // Leaving the amount keeps what was typed while the sheet stays open; it resets when the sheet
  // closes or the coin, card or address changes (context effect).
  const toAddress = () => {
    setRequest(null);
    setSaved(false);
    setError(null);
    setStep('address');
  };
  // Android Back steps back inside the sheet; on its first step it closes it. From a request it
  // goes back to the amount, which keeps its value (Verus Mobile).
  const back = () => {
    if (step === 'request') {
      setRequest(null);
      setSaved(false);
      setError(null);
      setStep('amount');
    } else if (step === 'amount') toAddress();
    else if (step === 'pick') setStep(cardId == null && !fixedCoinId ? 'asset' : 'address');
    else if (step === 'address' && !fixedCoinId) setStep('asset');
    else onClose();
  };

  const amountProblem = amountError(amount, decimals);
  // "Create request" is off while the amount cannot be requested, so the field says why: at once
  // for too many decimals (more typing cannot correct it), else when the field loses the focus.
  // An empty field says nothing.
  const tooFine = (normalizeAmount(amount).split('.')[1] ?? '').length > decimals;
  const shownError = error ?? (amount !== '' && (tooFine || !focused) ? amountProblem : null);
  const createRequest = () => {
    if (amountProblem) {
      setError(amountProblem);
      return;
    }
    try {
      const value = normalizeAmount(amount);
      const {qrString, invoice} = buildPaymentRequest({coin, card, address, amount: value});
      setRequest({qrString, invoice, amount: value, ticker, shown: name ?? address});
      setSaved(false);
      setError(null);
      setStep('request');
    } catch (e) {
      setError(requestErrorMessage(e));
    }
  };
  // A VerusPay v0 request is not a link: Verus Mobile saves its QR as an image instead of sharing
  // the text. The file is removed from the cache again (it holds the address and the amount).
  const saveQr = () => {
    if (!qrRef.current || saving.current || saved) return;
    saving.current = true;
    const forRequest = request;
    qrRef.current.toDataURL(async data => {
      const path = `${RNFS.CachesDirectoryPath}/ValuRequest_${Date.now()}.png`;
      try {
        await RNFS.writeFile(path, data, 'base64');
        await CameraRoll.save(path, {type: 'photo'});
        if (requestRef.current === forRequest) {
          setSaved(true);
          setError(null);
        }
      } catch (_) {
        if (requestRef.current === forRequest) setError('The QR image could not be saved. Try again.');
      } finally {
        saving.current = false;
        try {
          if (await RNFS.exists(path)) await RNFS.unlink(path);
        } catch (_) {}
      }
    });
  };
  const share = async () => {
    try {
      await Share.share({message: requestShareMessage({amount: request.amount, ticker: request.ticker, qrString: request.qrString})});
      setError(null);
    } catch (_) {
      setError('The share sheet could not be opened. Try again.');
    }
  };

  const width = contentWidth(screenW);
  const tile = qrTileSize(screenH, width);

  let title = null;
  let body = null;
  let buttons = null;

  if (step === 'asset') {
    title = <ListTitle>Receive</ListTitle>;
    body = receivable.length ? (
      receivable.map(a => (
        <ChoiceRow
          key={a.key}
          title={a.name}
          sub={showBalance ? `${a.known ? formatCrypto(a.crypto) : '—'} ${a.ticker}` : `*** ${a.ticker}`}
          leading={<CoinAvatar coin={a.coin} size={32} ringColor={colors.surface} />}
          chevron
          onPress={() => pickAsset(a.key)}
          testID={`receive-asset-${a.key}`}
        />
      ))
    ) : (
      <Text style={[type.body, styles.secondary]}>No address is available.</Text>
    );
  } else if (step === 'pick') {
    title = <ListTitle>Choose an address</ListTitle>;
    body =
      choice === 'address'
        ? records.map((r, i) => (
            <ChoiceRow
              key={`${r.address}-${i}`}
              title={addressRowText(r)}
              ellipsize="middle"
              selected={i === addressIndex}
              onPress={() => pickAddress(i)}
              testID={`receive-address-${i}`}
            />
          ))
        : cards.map(c => {
            const text = cardRowText(c, addressRecords(activeAccount, coinId, c)[0]?.address, contentWidth(screenW) - 60);
            const chain = cardsOnSeveralChains(cards) ? chainName(c) : null;
            return (
              <ChoiceRow
                key={c.id}
                title={chain ? `${text} · on ${chain}` : text}
                ellipsize="middle"
                selected={cardId != null && c.id === cardId}
                onPress={() => pickCard(c.id)}
                testID={`receive-card-${c.id}`}
              />
            );
          });
  } else if (step === 'address') {
    title = (
      <SheetDragArea>
        <Text style={[type.titleCard, styles.white, styles.title]} accessibilityRole="header">
          Your address
        </Text>
      </SheetDragArea>
    );
    const lines = address ? (
      <View style={styles.addressTexts}>
        {name ? (
          // a11y-reason: shrinks to fit at the default text size only; larger text wraps the name.
          <Text
            style={[type.label, styles.white]}
            numberOfLines={1}
            ellipsizeMode="middle"
            adjustsFontSizeToFit={fontScale <= 1}
            minimumFontScale={0.75}
            testID="receive-name">
            {name}
          </Text>
        ) : (
          <Text style={[type.labelSmall, styles.white]} testID="receive-address">
            {address}
          </Text>
        )}
      </View>
    ) : (
      <Text style={[type.body, styles.secondary]}>No address is available.</Text>
    );
    body = (
      <>
        {choice ? (
          <Pressable
            hitSlop={2}
            onPress={() => setStep('pick')}
            accessibilityRole="button"
            accessibilityLabel={`Change address. Current: ${name ?? address ?? 'none'}`}
            testID="receive-change"
            android_ripple={RIPPLE}
            style={({pressed}) => [rippleClip, styles.addressButton, pressedStyle(pressed, styles.pressed)]}>
            {lines}
            <MoneyIcon name="chevronDown" />
          </Pressable>
        ) : (
          lines
        )}
        {address ? (
          <View style={styles.qrWrap}>
            <ReceiveQr value={address} size={tile} testID="receive-qr" />
          </View>
        ) : null}
      </>
    );
    buttons = address ? (
      <>
        <ValuButton
          variant="accent" style={pairButton}
          label={copied ? 'Copied' : 'Copy address'}
          icon={<MoneyIcon name={copied ? 'copied' : 'copy'} onFill />}
          onPress={copy}
          testID="receive-copy"
        />
        <ValuButton variant="subtle" style={pairButton} label="Request amount" onPress={() => setStep('amount')} testID="receive-request" />
      </>
    ) : null;
  } else if (step === 'amount') {
    title = (
      <SheetDragArea>
        <Text style={[type.titleCard, styles.white, styles.title]} accessibilityRole="header">
          Request amount
        </Text>
      </SheetDragArea>
    );
    const border = shownError ? colors.error : focused ? colors.accent : colors.borderFieldStrong;
    body = (
      <View style={styles.amountGroup}>
        <Text style={[type.bodyStrong, styles.secondary]}>Amount</Text>
        <View style={[styles.field, {borderColor: border}]}>
          <TextInput
            value={amount}
            onChangeText={text => {
              setAmount(text);
              setError(null);
            }}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            autoFocus
            inputMode="decimal"
            keyboardType="decimal-pad"
            maxLength={MAX_AMOUNT_LENGTH}
            placeholder="0"
            placeholderTextColor={colors.textPlaceholder}
            returnKeyType="done"
            submitBehavior="blurAndSubmit"
            onSubmitEditing={() => !amountProblem && createRequest()}
            selectionColor={colors.accent}
            cursorColor={colors.accent}
            accessibilityLabel={`Amount in ${ticker}`}
            style={[type.bodyLarge, styles.input]}
            testID="receive-amount"
          />
          <Text style={[type.bodyStrong, styles.secondary]}>{ticker}</Text>
        </View>
        <ErrorText>{shownError}</ErrorText>
      </View>
    );
    buttons = (
      <>
        <ValuButton variant="accent" style={pairButton} label="Create request" onPress={createRequest} disabled={amountProblem != null} testID="receive-create" />
        <ValuButton variant="subtle" style={pairButton} label="Back" onPress={toAddress} testID="receive-amount-back" />
      </>
    );
  } else if (step === 'request' && request) {
    title = (
      <SheetDragArea>
        <View style={styles.requestHead} accessible accessibilityRole="header" accessibilityLabel={`${request.amount} ${request.ticker}`}>
          {coin ? (
            <View style={styles.requestLogo}>
              <CoinAvatar coin={coin} size={32} badge={false} />
            </View>
          ) : null}
          {/* a11y-reason: an amount is one number on one line: it shrinks to fit rather than wrap digits. */}
          <Text style={[styles.requestAmount, styles.shrink]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.4} testID="receive-request-amount">
            {request.amount}
          </Text>
          <Text style={[type.labelSmall, styles.white, styles.requestTicker]}>{request.ticker}</Text>
        </View>
      </SheetDragArea>
    );
    body = (
      <>
        <Text style={[type.labelSmall, styles.white, styles.center]} numberOfLines={2} ellipsizeMode="middle" testID="receive-request-address">
          {request.shown}
        </Text>
        <View style={styles.qrWrap}>
          <ReceiveQr value={request.qrString} size={tile} qrRef={qrRef} testID="receive-request-qr" />
        </View>
        <ErrorText style={styles.center}>{error}</ErrorText>
      </>
    );
    buttons = (
      <>
        {request.invoice ? (
          <ValuButton variant="accent" style={pairButton} label="Share" onPress={share} testID="receive-share" />
        ) : (
          <ValuButton
            variant="accent" style={pairButton}
            label={saved ? 'QR image saved' : 'Save QR image'}
            onPress={saveQr}
            disabled={saved}
            testID="receive-save"
          />
        )}
        <ValuButton variant="subtle" style={pairButton} label="Done" onPress={onClose} testID="receive-done" />
      </>
    );
  }

  const list = step === 'asset' || step === 'pick';
  // Large system text: the buttons scroll with the content, so a tall keyboard on a short phone
  // cannot leave the field no room between the title and the buttons (accessibility rule 6).
  const buttonsInScroll = fontScale >= STACK_SCALE;
  // The amount step at large text also scrolls its title: with the keyboard open on a small phone at
  // maximum display size the room above the keyboard is less than the title row, and a title outside
  // the scroll left no room for the field (accessibility rule 6).
  const titleInScroll = buttonsInScroll && step === 'amount';
  return (
    <SheetFrame
      visible={visible}
      onClose={onClose}
      onBack={back}
      grabber
      fit
      cardStyle={list ? styles.listCard : styles.card}
      testID="receive-sheet">
      {titleInScroll ? null : title}
      <SheetScroll style={styles.shrink} contentContainerStyle={list ? styles.list : styles.content} plain bounces={false} keyboardShouldPersistTaps="handled">
        {titleInScroll ? title : null}
        {body}
        {buttons && buttonsInScroll ? <PairRow key={step} style={[styles.buttons, step === 'amount' && styles.buttonsNear]}>{buttons}</PairRow> : null}
      </SheetScroll>
      {buttons && !buttonsInScroll ? <PairRow key={step} style={[styles.buttons, step === 'amount' && styles.buttonsNear]}>{buttons}</PairRow> : null}
    </SheetFrame>
  );
}

const useStyles = themedStyles(colors => ({
  white: {color: colors.text},
  secondary: {color: colors.textSecondary},
  center: {textAlign: 'center'},
  shrink: {flexShrink: 1},
  pressed: {opacity: 0.8},
  // Figma sheet: padding 24 (the handle row sits in the top padding), title 28 / 34.
  card: {paddingTop: 8, paddingHorizontal: 24, paddingBottom: 24},
  listCard: {padding: 24, gap: 20},
  title: {marginTop: 8},
  // Figma: the address 12 under the title, the QR tile 32 under the address, buttons 48 under it.
  content: {paddingTop: 12},
  list: {gap: 8},
  addressTexts: {flexShrink: 1, gap: 2},
  addressButton: {flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44, alignSelf: 'flex-start', maxWidth: '100%'},
  qrWrap: {alignItems: 'center', marginTop: 32},
  qrTile: {backgroundColor: '#FFFFFF', borderRadius: 24, alignItems: 'center', justifyContent: 'center'},
  qrMark: {position: 'absolute', backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center'},
  buttons: {gap: 8, marginTop: 48},
  // The amount sheet rides the keyboard: closer buttons keep it under the status bar at 360 x 640.
  buttonsNear: {marginTop: 24},
  // Select account row look.
  row: {
    minHeight: 56,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 8,
    paddingLeft: 12,
    paddingRight: 12,
    borderRadius: 24,
    backgroundColor: colors.surfaceCard,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  rowTexts: {flex: 1, minWidth: 0, gap: 2},
  amountGroup: {gap: 8, paddingTop: 12},
  // The redesign text field (Name profile, Password): pill, 1 px border, white / blue / red.
  field: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 53,
    paddingLeft: 20,
    paddingRight: 20,
    borderRadius: 30,
    borderWidth: 1,
    backgroundColor: colors.fillFieldSoft,
  },
  // The input fills the field (53 high, grows with the system text size), so a tap anywhere on the
  // pill focuses it and large text is not cut (accessibility rules 4 and 6).
  input: {flex: 1, alignSelf: 'stretch', minHeight: 51, color: colors.text, padding: 0, lineHeight: 19},
  // Figma 3: the logo, "615" (about 40 SemiBold) and the small ticker on its baseline.
  requestHead: {flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'center', gap: 8, marginTop: 8, marginBottom: 16},
  requestAmount: {fontFamily: fonts.semibold, fontSize: 40, lineHeight: 48, color: colors.text},
  requestTicker: {marginBottom: 8},
  requestLogo: {alignSelf: 'center'},
}));
